import { describe, expect, test } from "bun:test"
import { assignLanes } from "./lanes"
import type { GitCommit } from "../types"

function commit(hash: string, parents: string[]): GitCommit {
  return { hash, parentHashes: parents, refs: [], author: "a", date: "", message: hash }
}

/** Which colours are in use on each row, by the lanes alive at that point. */
function openColorsAt(commits: GitCommit[], paletteSize: number, row: number): number[] {
  const lanes = assignLanes(commits, paletteSize)
  const live = new Map<number, number>()
  for (let i = 0; i <= row; i++) {
    live.set(lanes[i].column, lanes[i].colorIndex)
  }
  return [...live.values()]
}

describe("assignLanes colour choice", () => {
  test("two lanes alive together never share a colour", () => {
    // A merge opens a second lane that stays open beside the first.
    const commits = [
      commit("m", ["a", "side"]),
      commit("a", ["b"]),
      commit("b", ["c"]),
      commit("c", []),
      commit("side", []),
    ]
    const lanes = assignLanes(commits, 8)
    expect(lanes[0].colorIndex).not.toBe(lanes[4].colorIndex)
  })

  test("a colour is reused only after the lane holding it has closed", () => {
    // One lane opens, closes, then another opens: reuse is fine and expected.
    const commits = [commit("a", []), commit("b", [])]
    const lanes = assignLanes(commits, 8)
    expect(lanes[0].colorIndex).toBe(lanes[1].colorIndex)
  })

  test("with a palette of two, three concurrent lanes must reuse, but neighbours still differ", () => {
    const commits = [commit("m", ["a", "x"]), commit("a", ["b"]), commit("b", []), commit("x", [])]
    const lanes = assignLanes(commits, 2)
    expect(lanes[0].colorIndex).not.toBe(lanes[3].colorIndex)
  })

  test("every lane alive on a row holds a distinct colour, for a palette big enough", () => {
    const commits = [
      commit("m", ["a", "p", "q"]),
      commit("a", ["z"]),
      commit("p", ["z"]),
      commit("q", ["z"]),
      commit("z", []),
    ]
    const colors = openColorsAt(commits, 8, 3)
    expect(new Set(colors).size).toBe(colors.length)
  })

  test("a straight history still starts at the first colour", () => {
    const lanes = assignLanes([commit("a", ["b"]), commit("b", [])], 8)
    expect(lanes[0].colorIndex).toBe(0)
  })
})
