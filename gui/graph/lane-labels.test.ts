import { describe, expect, test } from "bun:test"
import { labelLanes } from "./lane-labels"
import type { Lane } from "./lanes"
import type { GitCommit } from "../types"

function commit(hash: string, refs: string[]): GitCommit {
  return { hash, parentHashes: [], refs, author: "a", date: "2026-12-14T10:00:00Z", message: hash }
}

function lane(hash: string, column: number, colorIndex: number): Lane {
  return { hash, column, colorIndex, parentConnections: [] }
}

describe("labelLanes", () => {
  test("no refs anywhere means no lane is named", () => {
    const rows = [commit("a", []), commit("b", [])]
    const lanes = [lane("a", 0, 0), lane("b", 0, 0)]
    expect(labelLanes(rows, lanes)).toEqual([])
  })

  test("a lane takes its name from the branch at its tip", () => {
    const rows = [commit("a", ["HEAD -> main"]), commit("b", [])]
    const lanes = [lane("a", 0, 0), lane("b", 0, 0)]
    expect(labelLanes(rows, lanes)).toEqual([{ column: 0, colorIndex: 0, name: "main", current: true }])
  })

  test("two columns are named separately", () => {
    const rows = [commit("a", ["HEAD -> main"]), commit("b", ["feature/x"])]
    const lanes = [lane("a", 0, 0), lane("b", 1, 1)]
    expect(labelLanes(rows, lanes)).toEqual([
      { column: 0, colorIndex: 0, name: "main", current: true },
      { column: 1, colorIndex: 1, name: "feature/x", current: false },
    ])
  })

  test("the topmost ref on a column wins, since the log runs newest first", () => {
    const rows = [commit("a", ["main"]), commit("b", ["old-branch"])]
    const lanes = [lane("a", 0, 0), lane("b", 0, 0)]
    expect(labelLanes(rows, lanes)).toEqual([{ column: 0, colorIndex: 0, name: "main", current: false }])
  })

  test("a local branch is preferred over a remote one on the same commit", () => {
    const rows = [commit("a", ["origin/main", "main"])]
    const lanes = [lane("a", 0, 0)]
    expect(labelLanes(rows, lanes)[0].name).toBe("main")
  })

  test("a remote branch names the lane when no local branch is there", () => {
    const rows = [commit("a", ["origin/release"])]
    const lanes = [lane("a", 0, 0)]
    expect(labelLanes(rows, lanes)[0].name).toBe("origin/release")
  })

  test("a tag never names a lane: a tag is not a branch", () => {
    const rows = [commit("a", ["tag: v1.0.0"])]
    const lanes = [lane("a", 0, 0)]
    expect(labelLanes(rows, lanes)).toEqual([])
  })

  test("a tag is skipped in favour of the branch beside it", () => {
    const rows = [commit("a", ["tag: v1.0.0", "release"])]
    const lanes = [lane("a", 0, 0)]
    expect(labelLanes(rows, lanes)[0].name).toBe("release")
  })

  test("the checked-out branch is flagged, so the UI can mark where HEAD is", () => {
    const rows = [commit("a", ["main"]), commit("b", ["HEAD -> dev"])]
    const lanes = [lane("a", 0, 0), lane("b", 1, 1)]
    const labels = labelLanes(rows, lanes)
    expect(labels.find((l) => l.name === "dev")!.current).toBe(true)
    expect(labels.find((l) => l.name === "main")!.current).toBe(false)
  })

  test("labels come back in column order, so the legend reads left to right", () => {
    const rows = [commit("a", ["z-branch"]), commit("b", ["a-branch"])]
    const lanes = [lane("a", 2, 2), lane("b", 0, 0)]
    expect(labelLanes(rows, lanes).map((l) => l.column)).toEqual([0, 2])
  })
})
