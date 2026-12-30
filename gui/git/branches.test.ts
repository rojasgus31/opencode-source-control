import { describe, expect, test } from "bun:test"
import { parseBranches, getBranches } from "./read"
import type { GitExecutor } from "./executor"

describe("parseBranches", () => {
  test("a local branch is not remote and loses its refs/heads/ prefix", () => {
    expect(parseBranches("refs/heads/main|*\n")).toEqual([{ name: "main", current: true, remote: false }])
  })

  test("a remote branch is marked remote and keeps remote and branch in its name", () => {
    expect(parseBranches("refs/remotes/origin/main|\n")).toEqual([
      { name: "origin/main", current: false, remote: true },
    ])
  })

  test("a local branch whose own name has a slash is still local", () => {
    expect(parseBranches("refs/heads/feature/login|\n")).toEqual([
      { name: "feature/login", current: false, remote: false },
    ])
  })

  test("local and remote branches come back together, in order", () => {
    const out = "refs/heads/main|*\nrefs/heads/dev|\nrefs/remotes/origin/main|\nrefs/remotes/origin/dev|\n"
    expect(parseBranches(out)).toEqual([
      { name: "main", current: true, remote: false },
      { name: "dev", current: false, remote: false },
      { name: "origin/main", current: false, remote: true },
      { name: "origin/dev", current: false, remote: true },
    ])
  })

  test("origin/HEAD is dropped: a symbolic ref, not a branch anyone checks out", () => {
    expect(parseBranches("refs/heads/main|*\nrefs/remotes/origin/HEAD|\n")).toEqual([
      { name: "main", current: true, remote: false },
    ])
  })

  test("the trailing empty line real git output ends with is dropped", () => {
    expect(parseBranches("refs/heads/main|*\n\n")).toEqual([{ name: "main", current: true, remote: false }])
  })

  test("no branches at all gives an empty list", () => {
    expect(parseBranches("")).toEqual([])
  })
})

describe("getBranches", () => {
  test("asks git for remote branches too, so every branch is offered", async () => {
    const calls: string[][] = []
    const exec: GitExecutor = async (args) => {
      calls.push(args)
      return { stdout: "refs/heads/main|*\n", stderr: "", code: 0 }
    }
    const branches = await getBranches(exec, "/repo")

    expect(calls[0]).toContain("-a")
    expect(branches).toEqual([{ name: "main", current: true, remote: false }])
  })
})
