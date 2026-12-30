import { describe, expect, test } from "bun:test"
import {
  getCommitFileList,
  getCommitFilePatch,
  getWorkingFilePatch,
  PATCH_LIMIT_BYTES,
  truncatePatch,
  diffHunks,
} from "./patch"
import type { GitExecResult } from "./executor"

function fake(stdout: string, code = 0) {
  const calls: string[][] = []
  const exec = async (args: string[]): Promise<GitExecResult> => {
    calls.push(args)
    return { stdout, stderr: "", code }
  }
  return { exec, calls }
}

describe("truncatePatch", () => {
  test("an ordinary patch is left exactly as it is", () => {
    const patch = "diff --git a/a b/a\n@@ -1 +1 @@\n-x\n+y\n"
    expect(truncatePatch(patch)).toBe(patch)
  })

  test("a patch too big to render is cut at a line boundary, never mid-line", () => {
    const line = "+" + "x".repeat(99) + "\n"
    const huge = "diff --git a/a b/a\n" + line.repeat(Math.ceil(PATCH_LIMIT_BYTES / line.length) + 10)
    const cut = truncatePatch(huge)

    expect(cut.length).toBeLessThan(huge.length)
    expect(cut.endsWith("\n")).toBe(true)
  })

  test("a cut patch says it was cut, so no one reads it as the whole change", () => {
    const line = "+" + "x".repeat(99) + "\n"
    const huge = "diff --git a/a b/a\n" + line.repeat(Math.ceil(PATCH_LIMIT_BYTES / line.length) + 10)
    expect(truncatePatch(huge)).toContain("truncated")
  })

  test("an empty patch stays empty", () => {
    expect(truncatePatch("")).toBe("")
  })
})

describe("getCommitFileList", () => {
  test("asks for statuses and counts, never the lines, so opening a commit stays cheap", async () => {
    const { exec, calls } = fake("")
    await getCommitFileList(exec, "/repo", "abc")
    expect(calls[0]).toEqual(["show", "--raw", "--numstat", "--format=", "--no-color", "-M", "abc"])
  })

  test("each file comes back with its status and its counts", async () => {
    const { exec } = fake(
      [":100644 100644 a b M\ta.ts", ":000000 100644 0 c A\tb.ts", "3\t1\ta.ts", "9\t0\tb.ts"].join("\n"),
    )
    expect(await getCommitFileList(exec, "/repo", "abc")).toEqual([
      { path: "a.ts", status: "M", added: 3, removed: 1, binary: false },
      { path: "b.ts", status: "A", added: 9, removed: 0, binary: false },
    ])
  })

  test("a commit that cannot be read lists nothing rather than throwing", async () => {
    const { exec } = fake("", 128)
    expect(await getCommitFileList(exec, "/repo", "nope")).toEqual([])
  })
})

describe("getCommitFilePatch", () => {
  test("asks for one file's lines, which is all an opened row needs", async () => {
    const { exec, calls } = fake("diff --git a/a.ts b/a.ts\n")
    await getCommitFilePatch(exec, "/repo", "abc", "gui/a.ts")

    expect(calls[0]).toEqual(["show", "--patch", "--format=", "--no-color", "-M", "abc", "--", "gui/a.ts"])
  })

  test("the path is passed after --, so a file named like a flag is still a path", async () => {
    const { exec, calls } = fake("")
    await getCommitFilePatch(exec, "/repo", "abc", "--help")
    expect(calls[0][calls[0].length - 2]).toBe("--")
    expect(calls[0][calls[0].length - 1]).toBe("--help")
  })
})

describe("getWorkingFilePatch", () => {
  test("uncommitted work asks the same way, against HEAD", async () => {
    const { exec, calls } = fake("")
    await getWorkingFilePatch(exec, "/repo", "a.ts")
    expect(calls[0]).toEqual(["diff", "--no-color", "-M", "HEAD", "--", "a.ts"])
  })
})

describe("diffHunks", () => {
  const PATCH = [
    "diff --git a/a.rs b/a.rs",
    "index 8b6a164..1db346f 100644",
    "--- a/a.rs",
    "+++ b/a.rs",
    "@@ -43,7 +43,7 @@ pub fn thing(",
    "-    old line",
    "+    new line",
  ].join("\n")

  test("the lines start at the first hunk: the file is already named by its row", () => {
    expect(diffHunks(PATCH)).toBe(["@@ -43,7 +43,7 @@ pub fn thing(", "-    old line", "+    new line"].join("\n"))
  })

  test("a patch of several hunks keeps them all", () => {
    const two = `${PATCH}\n@@ -57,8 +57,9 @@\n+another`
    expect(diffHunks(two)).toContain("@@ -57,8 +57,9 @@")
  })

  test("a patch with no hunk at all — a pure rename or a mode change — says so", () => {
    const rename = ["diff --git a/a b/b", "similarity index 100%", "rename from a", "rename to b"].join("\n")
    expect(diffHunks(rename)).toBe("rename from a\nrename to b")
  })

  test("a binary file reports that, rather than an empty body", () => {
    const binary = ["diff --git a/x.png b/x.png", "Binary files a/x.png and b/x.png differ"].join("\n")
    expect(diffHunks(binary)).toBe("Binary files a/x.png and b/x.png differ")
  })

  test("an empty patch is empty", () => {
    expect(diffHunks("")).toBe("")
  })
})
