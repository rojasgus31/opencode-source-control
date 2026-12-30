import { describe, expect, test } from "bun:test"
import { parseLog, parseStatus, parseBranches, getLog, getStatus, getBranches } from "./read"
import type { GitExecutor } from "./executor"

const FS = "\x1f"
const RS = "\x1e"

describe("parseLog", () => {
  test("parses a linear 3-commit history", () => {
    const stdout = [
      `cc3${FS}cc2${FS}HEAD -> main${FS}Ada${FS}2026-01-03T00:00:00+00:00${FS}third${FS}ada@example.com${FS}${RS}`,
      `cc2${FS}cc1${FS}${FS}Ada${FS}2026-01-02T00:00:00+00:00${FS}second${FS}ada@example.com${FS}${RS}`,
      `cc1${FS}${FS}${FS}Ada${FS}2026-01-01T00:00:00+00:00${FS}first${FS}ada@example.com${FS}${RS}`,
    ].join("\n")

    const commits = parseLog(stdout)

    expect(commits).toEqual([
      { hash: "cc3", parentHashes: ["cc2"], refs: ["HEAD -> main"], author: "Ada", email: "ada@example.com", date: "2026-01-03T00:00:00+00:00", message: "third", body: "" },
      { hash: "cc2", parentHashes: ["cc1"], refs: [], author: "Ada", email: "ada@example.com", date: "2026-01-02T00:00:00+00:00", message: "second", body: "" },
      { hash: "cc1", parentHashes: [], refs: [], author: "Ada", email: "ada@example.com", date: "2026-01-01T00:00:00+00:00", message: "first", body: "" },
    ])
  })

  test("parses a merge commit with two parents", () => {
    const stdout = `mm1${FS}pp1 pp2${FS}HEAD -> main${FS}Ada${FS}2026-01-04T00:00:00+00:00${FS}merge feature${FS}ada@example.com${FS}${RS}`
    const commits = parseLog(stdout)
    expect(commits[0].parentHashes).toEqual(["pp1", "pp2"])
  })

  test("empty stdout returns an empty array", () => {
    expect(parseLog("")).toEqual([])
  })

  test("a trailing newline (as real git output has) does not produce a bogus trailing entry", () => {
    const stdout = `cc1${FS}${FS}${FS}Ada${FS}2026-01-01T00:00:00+00:00${FS}first${FS}ada@example.com${FS}${RS}\n`
    expect(parseLog(stdout)).toEqual([
      { hash: "cc1", parentHashes: [], refs: [], author: "Ada", email: "ada@example.com", date: "2026-01-01T00:00:00+00:00", message: "first", body: "" },
    ])
  })
})

describe("parseStatus", () => {
  test("clean branch with ahead/behind numbers", () => {
    const stdout = [
      "# branch.oid abc123",
      "# branch.head main",
      "# branch.upstream origin/main",
      "# branch.ab +2 -1",
    ].join("\n")

    expect(parseStatus(stdout)).toEqual({
      branch: "main",
      detached: false,
      ahead: 2,
      behind: 1,
      entries: [],
    })
  })

  test("staged and unstaged entries", () => {
    const stdout = [
      "# branch.oid abc123",
      "# branch.head main",
      "# branch.ab +0 -0",
      "1 M. N... 100644 100644 100644 aaaa bbbb src/a.ts",
      "1 .M N... 100644 100644 100644 cccc cccc src/b.ts",
      "? src/new.ts",
    ].join("\n")

    expect(parseStatus(stdout)).toEqual({
      branch: "main",
      detached: false,
      ahead: 0,
      behind: 0,
      entries: [
        { path: "src/a.ts", indexStatus: "M", worktreeStatus: "." },
        { path: "src/b.ts", indexStatus: ".", worktreeStatus: "M" },
        { path: "src/new.ts", indexStatus: "?", worktreeStatus: "?" },
      ],
    })
  })

  test("detached HEAD", () => {
    const stdout = ["# branch.oid abc123", "# branch.head (detached)", "# branch.ab +0 -0"].join("\n")

    expect(parseStatus(stdout)).toEqual({
      branch: null,
      detached: true,
      ahead: 0,
      behind: 0,
      entries: [],
    })
  })
})

describe("parseBranches", () => {
  test("marks only the HEAD-starred line as current", () => {
    const stdout = ["refs/heads/main|*", "refs/heads/feature|"].join("\n")
    expect(parseBranches(stdout)).toEqual([
      { name: "main", current: true, remote: false },
      { name: "feature", current: false, remote: false },
    ])
  })

  test("a trailing newline does not produce a bogus trailing entry", () => {
    expect(parseBranches("refs/heads/main|*\n")).toEqual([{ name: "main", current: true, remote: false }])
  })
})

describe("getLog / getStatus / getBranches", () => {
  test("getLog calls git log with the expected format and pipes stdout through parseLog", async () => {
    const calls: Array<{ args: string[]; cwd: string }> = []
    const exec: GitExecutor = async (args, cwd) => {
      calls.push({ args, cwd })
      return { stdout: `cc1${FS}${FS}${FS}Ada${FS}2026-01-01T00:00:00+00:00${FS}first${FS}ada@example.com${FS}${RS}`, stderr: "", code: 0 }
    }

    const commits = await getLog(exec, "/repo", 10)

    expect(calls[0].cwd).toBe("/repo")
    expect(calls[0].args).toEqual([
      "log",
      "--format=%H\x1f%P\x1f%D\x1f%an\x1f%ad\x1f%s\x1f%ae\x1f%b\x1e",
      "--date=iso-strict",
      "-n",
      "10",
    ])
    expect(commits).toEqual([
      { hash: "cc1", parentHashes: [], refs: [], author: "Ada", email: "ada@example.com", date: "2026-01-01T00:00:00+00:00", message: "first", body: "" },
    ])
  })

  test("getStatus calls git status --porcelain=v2 --branch", async () => {
    const calls: Array<{ args: string[]; cwd: string }> = []
    const exec: GitExecutor = async (args, cwd) => {
      calls.push({ args, cwd })
      return { stdout: "# branch.oid abc\n# branch.head main\n# branch.ab +0 -0", stderr: "", code: 0 }
    }

    const status = await getStatus(exec, "/repo")

    expect(calls[0].args).toEqual(["status", "--porcelain=v2", "--branch"])
    expect(status.branch).toBe("main")
  })

  test("getBranches calls git branch with the expected format", async () => {
    const calls: Array<{ args: string[]; cwd: string }> = []
    const exec: GitExecutor = async (args, cwd) => {
      calls.push({ args, cwd })
      return { stdout: "refs/heads/main|*", stderr: "", code: 0 }
    }

    const branches = await getBranches(exec, "/repo")

    expect(calls[0].args).toEqual(["branch", "-a", "--format=%(refname)|%(HEAD)"])
    expect(branches).toEqual([{ name: "main", current: true, remote: false }])
  })
})
