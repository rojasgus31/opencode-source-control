import { describe, expect, test } from "bun:test"
import { mergeInfo } from "./merge"
import type { GitCommit } from "./types"

function commit(message: string, parents = ["a", "b"]): GitCommit {
  return { hash: "h", parentHashes: parents, refs: [], author: "A", email: "", date: "", message, body: "" }
}

describe("mergeInfo", () => {
  test("an ordinary commit is not a merge, whatever its wording", () => {
    expect(mergeInfo(commit("merge the two config files", ["a"]))).toBeUndefined()
  })

  test("a commit with two parents is a merge even when its subject says nothing", () => {
    expect(mergeInfo(commit("sync everything"))).toEqual({ from: undefined, into: undefined })
  })

  test("git's own wording names the branch that was merged", () => {
    expect(mergeInfo(commit("Merge branch 'feature/x'"))).toEqual({ from: "feature/x", into: undefined })
  })

  test("and the branch it was merged into, when git recorded one", () => {
    expect(mergeInfo(commit("Merge branch 'feature/x' into develop"))).toEqual({
      from: "feature/x",
      into: "develop",
    })
  })

  test("a remote-tracking merge keeps the remote in the name, since that is what was merged", () => {
    expect(mergeInfo(commit("Merge remote-tracking branch 'origin/main'"))).toEqual({
      from: "origin/main",
      into: undefined,
    })
  })

  test("a pull request merge names the branch it came from", () => {
    expect(mergeInfo(commit("Merge pull request #42 from octocat/feature/x"))).toEqual({
      from: "octocat/feature/x",
      into: undefined,
      pullRequest: 42,
    })
  })

  test("a squashed pull request, which has one parent, is not a merge commit", () => {
    expect(mergeInfo(commit("Add the thing (#42)", ["a"]))).toBeUndefined()
  })

  test("a merge of a tag or a bare ref still reads as a merge with no source named", () => {
    expect(mergeInfo(commit("Merge tag 'v1.2.0'"))).toEqual({ from: undefined, into: undefined })
  })

  test("an octopus merge is still one merge", () => {
    expect(mergeInfo(commit("Merge branches 'a' and 'b'", ["p", "q", "r"]))).toBeDefined()
  })
})
