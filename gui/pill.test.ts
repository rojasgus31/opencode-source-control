import { describe, expect, test } from "bun:test"
import {
  pillLabel,
  pillTone,
  syncSummary,
  changeSummary,
  countChanges,
  diffSummary,
  fileLabel,
  commitButtonLabel,
  commitButtonHelp,
  groupChanges,
} from "./pill"
import type { GitStatus } from "./types"

function status(over: Partial<GitStatus> = {}): GitStatus {
  return { branch: "main", detached: false, ahead: 0, behind: 0, entries: [], ...over }
}

const STAGED = { path: "a.ts", indexStatus: "M", worktreeStatus: "." }
const UNSTAGED = { path: "b.ts", indexStatus: ".", worktreeStatus: "M" }
const UNTRACKED = { path: "c.ts", indexStatus: "?", worktreeStatus: "?" }

describe("pillLabel", () => {
  test("a clean branch is just its name, with nothing to decode", () => {
    expect(pillLabel(status())).toBe("main")
  })

  test("a dirty branch says how many files changed, in words", () => {
    expect(pillLabel(status({ entries: [UNSTAGED, UNTRACKED] }))).toBe("main · 2 changes")
  })

  test("one change is singular", () => {
    expect(pillLabel(status({ entries: [UNSTAGED] }))).toBe("main · 1 change")
  })

  test("a detached HEAD says so rather than showing an empty name", () => {
    expect(pillLabel(status({ branch: null, detached: true }))).toBe("Detached HEAD")
  })

  test("no branch at all still reads as something", () => {
    expect(pillLabel(status({ branch: null }))).toBe("No branch")
  })
})

describe("pillTone", () => {
  test("clean and in sync needs no colour", () => {
    expect(pillTone(status())).toBeUndefined()
  })

  test("uncommitted changes want attention", () => {
    expect(pillTone(status({ entries: [UNSTAGED] }))).toBe("warning")
  })

  test("clean but out of sync is under way, not a problem", () => {
    expect(pillTone(status({ ahead: 2 }))).toBe("accent")
    expect(pillTone(status({ behind: 1 }))).toBe("accent")
  })

  test("dirty beats out of sync: the local work matters more", () => {
    expect(pillTone(status({ ahead: 2, entries: [UNSTAGED] }))).toBe("warning")
  })
})

describe("syncSummary", () => {
  test("in sync says so plainly", () => {
    expect(syncSummary(status())).toBe("Up to date")
  })

  test("ahead only", () => {
    expect(syncSummary(status({ ahead: 3 }))).toBe("3 commits to push")
  })

  test("one ahead is singular", () => {
    expect(syncSummary(status({ ahead: 1 }))).toBe("1 commit to push")
  })

  test("behind only", () => {
    expect(syncSummary(status({ behind: 2 }))).toBe("2 commits to pull")
  })

  test("both ways are spelled out together", () => {
    expect(syncSummary(status({ ahead: 3, behind: 2 }))).toBe("3 commits to push, 2 commits to pull")
  })
})

describe("countChanges", () => {
  test("splits staged, unstaged and untracked", () => {
    const counts = countChanges(status({ entries: [STAGED, UNSTAGED, UNTRACKED] }))
    expect(counts).toEqual({ staged: 1, unstaged: 1, untracked: 1, total: 3 })
  })

  test("a file both staged and changed again counts once on each side", () => {
    const both = { path: "d.ts", indexStatus: "M", worktreeStatus: "M" }
    const counts = countChanges(status({ entries: [both] }))
    expect(counts).toEqual({ staged: 1, unstaged: 1, untracked: 0, total: 1 })
  })

  test("a clean tree is all zeroes", () => {
    expect(countChanges(status())).toEqual({ staged: 0, unstaged: 0, untracked: 0, total: 0 })
  })
})

describe("changeSummary", () => {
  test("a clean tree says there is nothing to commit", () => {
    expect(changeSummary(status())).toBe("No changes")
  })

  test("names each kind it has, and leaves out the ones it does not", () => {
    expect(changeSummary(status({ entries: [STAGED, UNTRACKED] }))).toBe("1 staged, 1 untracked")
  })

  test("all three kinds read in order", () => {
    expect(changeSummary(status({ entries: [STAGED, UNSTAGED, UNTRACKED] }))).toBe(
      "1 staged, 1 unstaged, 1 untracked",
    )
  })
})

describe("diffSummary", () => {
  test("files and both line counts", () => {
    expect(
      diffSummary([
        { path: "a", added: 3, removed: 1, binary: false },
        { path: "b", added: 0, removed: 12, binary: false },
      ]),
    ).toBe("2 files · +3 −13")
  })

  test("one file is singular", () => {
    expect(diffSummary([{ path: "a", added: 1, removed: 0, binary: false }])).toBe("1 file · +1 −0")
  })

  test("nothing changed says so instead of printing zeroes", () => {
    expect(diffSummary([])).toBe("No changes")
  })

  test("untracked files still count as files even with no lines to count", () => {
    expect(diffSummary([{ path: "new.ts", added: 0, removed: 0, binary: false, untracked: true }])).toBe(
      "1 file · +0 −0",
    )
  })
})

describe("fileLabel", () => {
  test("a short path is left alone", () => {
    expect(fileLabel("gui/panel.ts")).toBe("gui/panel.ts")
  })

  test("a deep path keeps its file name and the folder above it", () => {
    expect(fileLabel("a/b/c/d/panel.ts")).toBe("…/d/panel.ts")
  })

  test("a bare file name has no folder to keep", () => {
    expect(fileLabel("README.md")).toBe("README.md")
  })

  test("a rename is shown as the new path, since that is where the file is now", () => {
    expect(fileLabel("{old => new}/a.ts")).toBe("new/a.ts")
  })

  test("a renamed file deep in the tree is both resolved and shortened", () => {
    expect(fileLabel("gui/{old => new}/a.ts")).toBe("…/new/a.ts")
  })
})

describe("commitButtonLabel", () => {
  test("says where the commit will land, since the count is already above it", () => {
    expect(commitButtonLabel(status({ entries: [UNSTAGED] }))).toBe("Commit to main…")
  })

  test("a detached HEAD names no branch, because there is none to name", () => {
    expect(commitButtonLabel(status({ branch: null, detached: true, entries: [UNSTAGED] }))).toBe(
      "Commit to detached HEAD…",
    )
  })

  test("with nothing to commit it is a plain label, not a promise", () => {
    expect(commitButtonLabel(status())).toBe("Commit")
  })
})

describe("commitButtonHelp", () => {
  test("staged work commits only what is staged", () => {
    expect(commitButtonHelp(status({ entries: [STAGED, UNSTAGED] }))).toBe("Commits 1 staged file")
  })

  test("with nothing staged it warns that everything goes in", () => {
    expect(commitButtonHelp(status({ entries: [UNSTAGED, UNTRACKED] }))).toBe("Stages and commits all 2 changes")
  })

  test("nothing to commit says so", () => {
    expect(commitButtonHelp(status())).toBe("Nothing to commit")
  })
})

describe("groupChanges", () => {
  const staged = { path: "s.ts", added: 1, removed: 0, binary: false, status: "M" }
  const modified = { path: "m.ts", added: 2, removed: 1, binary: false, status: "M" }
  const untracked = { path: "u.ts", added: 0, removed: 0, binary: false, untracked: true }

  test("untracked files come last: they are the ones not yet part of the work", () => {
    const groups = groupChanges([untracked, modified], new Set(["m.ts"]))
    expect(groups.map((g) => g.id)).toEqual(["staged", "untracked"])
  })

  test("staged work leads, since it is what the next commit will contain", () => {
    const groups = groupChanges([modified, staged, untracked], new Set(["s.ts"]))
    expect(groups.map((g) => g.id)).toEqual(["staged", "changed", "untracked"])
    expect(groups[0].files.map((f) => f.path)).toEqual(["s.ts"])
  })

  test("a group with nothing in it is not shown at all", () => {
    expect(groupChanges([modified], new Set()).map((g) => g.id)).toEqual(["changed"])
  })

  test("each group counts what it holds, for its own heading", () => {
    const groups = groupChanges([modified, untracked], new Set())
    expect(groups.map((g) => g.files.length)).toEqual([1, 1])
  })

  test("nothing changed is no groups, rather than three empty ones", () => {
    expect(groupChanges([], new Set())).toEqual([])
  })

  test("files keep the order git listed them in, within their group", () => {
    const a = { ...modified, path: "a.ts" }
    const b = { ...modified, path: "b.ts" }
    expect(groupChanges([b, a], new Set()).map((g) => g.files.map((f) => f.path))).toEqual([["b.ts", "a.ts"]])
  })
})
