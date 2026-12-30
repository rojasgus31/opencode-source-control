import { describe, expect, test } from "bun:test"
import { assignLanes } from "./lanes"
import type { GitCommit } from "../types"

function c(hash: string, parentHashes: string[]): GitCommit {
  return { hash, parentHashes, refs: [], author: "Ada", date: "2026-01-01T00:00:00+00:00", message: hash }
}

describe("assignLanes", () => {
  test("linear history stays on column 0", () => {
    const commits = [c("c3", ["c2"]), c("c2", ["c1"]), c("c1", [])]
    const lanes = assignLanes(commits, 4)
    expect(lanes.map((l) => l.column)).toEqual([0, 0, 0])
  })

  test("a branch and its merge: feature gets its own column, merge has two parent connections", () => {
    // g = merge(parents: mainline-continue "m", feature "f"), m and f both branch from base "b"
    const commits = [c("g", ["m", "f"]), c("m", ["b"]), c("f", ["b"]), c("b", [])]
    const lanes = assignLanes(commits, 4)
    const byHash = Object.fromEntries(lanes.map((l) => [l.hash, l]))

    expect(byHash.g.parentConnections).toHaveLength(2)
    expect(byHash.g.parentConnections.map((p) => p.parentHash).sort()).toEqual(["f", "m"])
    expect(byHash.f.column).toBe(1)
  })

  test("two diverged branches with no merge use two distinct, simultaneously-open columns", () => {
    const commits = [c("t1", ["b"]), c("t2", ["b"]), c("b", [])]
    const lanes = assignLanes(commits, 4)
    const byHash = Object.fromEntries(lanes.map((l) => [l.hash, l]))

    expect(byHash.t1.column).not.toBe(byHash.t2.column)
  })

  test("empty commit list returns an empty array", () => {
    expect(assignLanes([], 4)).toEqual([])
  })
})
