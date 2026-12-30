import { describe, expect, test } from "bun:test"
import { parseNumstat, mergeUntracked, totalDiffstat, getWorkingDiffstat } from "./diffstat"
import type { GitExecResult } from "./executor"

describe("parseNumstat", () => {
  test("reads additions, deletions and the path", () => {
    expect(parseNumstat("3\t1\tgui/panel.ts\n")).toEqual([
      { path: "gui/panel.ts", added: 3, removed: 1, binary: false },
    ])
  })

  test("several files keep git's order", () => {
    const out = "3\t1\ta.ts\n0\t12\tb.ts\n"
    expect(parseNumstat(out).map((f) => f.path)).toEqual(["a.ts", "b.ts"])
  })

  test("a binary file reports dashes, which are not counts", () => {
    expect(parseNumstat("-\t-\tlogo.png\n")).toEqual([
      { path: "logo.png", added: 0, removed: 0, binary: true },
    ])
  })

  test("a rename keeps the whole path git printed, braces and all", () => {
    const out = "2\t2\tgui/{old => new}/a.ts\n"
    expect(parseNumstat(out)[0].path).toBe("gui/{old => new}/a.ts")
  })

  test("a path containing a tab is not split in two", () => {
    expect(parseNumstat("1\t0\tweird\tname.ts\n")[0].path).toBe("weird\tname.ts")
  })

  test("empty output is no files, not one blank one", () => {
    expect(parseNumstat("")).toEqual([])
    expect(parseNumstat("\n")).toEqual([])
  })
})

describe("mergeUntracked", () => {
  test("untracked files are appended, with no counts to show", () => {
    const merged = mergeUntracked([{ path: "a.ts", added: 1, removed: 0, binary: false }], ["new.ts"])
    expect(merged).toEqual([
      { path: "a.ts", added: 1, removed: 0, binary: false },
      { path: "new.ts", added: 0, removed: 0, binary: false, untracked: true },
    ])
  })

  test("a file already in the diff is not listed twice", () => {
    const merged = mergeUntracked([{ path: "a.ts", added: 1, removed: 0, binary: false }], ["a.ts"])
    expect(merged).toHaveLength(1)
    expect(merged[0].untracked).toBeUndefined()
  })

  test("nothing untracked leaves the diff alone", () => {
    const diff = [{ path: "a.ts", added: 1, removed: 0, binary: false }]
    expect(mergeUntracked(diff, [])).toEqual(diff)
  })
})

describe("totalDiffstat", () => {
  test("sums both sides across files", () => {
    const total = totalDiffstat([
      { path: "a", added: 3, removed: 1, binary: false },
      { path: "b", added: 0, removed: 12, binary: false },
    ])
    expect(total).toEqual({ files: 2, added: 3, removed: 13 })
  })

  test("a binary file counts as a file but adds no lines", () => {
    expect(totalDiffstat([{ path: "p.png", added: 0, removed: 0, binary: true }])).toEqual({
      files: 1,
      added: 0,
      removed: 0,
    })
  })

  test("no files is all zeroes", () => {
    expect(totalDiffstat([])).toEqual({ files: 0, added: 0, removed: 0 })
  })
})

describe("getWorkingDiffstat", () => {
  function fake(results: Record<string, GitExecResult>) {
    const calls: string[][] = []
    const exec = async (args: string[]) => {
      calls.push(args)
      return results[args.join(" ")] ?? { stdout: "", stderr: "", code: 0 }
    }
    return { exec, calls }
  }

  test("diffs the working tree against HEAD, so staged and unstaged both count", async () => {
    const { exec, calls } = fake({
      "diff --numstat HEAD": { stdout: "3\t1\ta.ts\n", stderr: "", code: 0 },
    })
    const files = await getWorkingDiffstat(exec, "/repo", [])
    expect(calls[0]).toEqual(["diff", "--numstat", "HEAD"])
    expect(files).toEqual([{ path: "a.ts", added: 3, removed: 1, binary: false }])
  })

  test("a repo with no commits yet has no HEAD, and reports its untracked files anyway", async () => {
    const { exec } = fake({
      "diff --numstat HEAD": { stdout: "", stderr: "fatal: bad revision 'HEAD'", code: 128 },
    })
    expect(await getWorkingDiffstat(exec, "/repo", ["first.ts"])).toEqual([
      { path: "first.ts", added: 0, removed: 0, binary: false, untracked: true },
    ])
  })

  test("untracked paths are folded in alongside the tracked changes", async () => {
    const { exec } = fake({
      "diff --numstat HEAD": { stdout: "1\t0\ta.ts\n", stderr: "", code: 0 },
    })
    const files = await getWorkingDiffstat(exec, "/repo", ["b.ts"])
    expect(files.map((f) => f.path)).toEqual(["a.ts", "b.ts"])
  })
})
