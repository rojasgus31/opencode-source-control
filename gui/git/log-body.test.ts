import { describe, expect, test } from "bun:test"
import { parseLog, getLog } from "./read"
import type { GitExecutor } from "./executor"

const FS = "\x1f"
const RS = "\x1e"

function record(hash: string, subject: string, body: string): string {
  return `${hash}${FS}${FS}${FS}Ada${FS}2026-01-01T00:00:00+00:00${FS}${subject}${FS}ada@example.com${FS}${body}${RS}`
}

describe("parseLog reads a commit's description", () => {
  test("a commit with no body has an empty one, not an undefined one", () => {
    expect(parseLog(record("c1", "subject", ""))[0].body).toBe("")
  })

  test("a one-line body comes back whole", () => {
    expect(parseLog(record("c1", "subject", "why I did it"))[0].body).toBe("why I did it")
  })

  test("a body of several paragraphs keeps its line breaks", () => {
    const body = "First paragraph.\n\nSecond paragraph.\n- a bullet\n- another"
    expect(parseLog(record("c1", "subject", body))[0].body).toBe(body)
  })

  test("git's trailing blank lines after a body are dropped", () => {
    expect(parseLog(record("c1", "subject", "why\n\n"))[0].body).toBe("why")
  })

  test("the subject is still only the subject, with no body folded into it", () => {
    const commit = parseLog(record("c1", "subject", "the description"))[0]
    expect(commit.message).toBe("subject")
  })

  test("a body containing a newline does not split one commit into two", () => {
    const stdout = record("c1", "one", "line A\nline B") + record("c2", "two", "")
    const commits = parseLog(stdout)
    expect(commits).toHaveLength(2)
    expect(commits.map((c) => c.hash)).toEqual(["c1", "c2"])
  })

  test("the newline git puts between records is not read as part of the next hash", () => {
    const stdout = record("c1", "one", "body") + "\n" + record("c2", "two", "")
    expect(parseLog(stdout).map((c) => c.hash)).toEqual(["c1", "c2"])
  })

  test("output from a repo with no commits is no commits", () => {
    expect(parseLog("")).toEqual([])
    expect(parseLog("\n")).toEqual([])
  })
})

describe("getLog", () => {
  test("asks git for the body too, and separates records so bodies cannot break parsing", async () => {
    let seen: string[] = []
    const exec: GitExecutor = async (args) => {
      seen = args
      return { stdout: "", stderr: "", code: 0 }
    }
    await getLog(exec, "/repo", 10)
    expect(seen).toContain("--format=%H\x1f%P\x1f%D\x1f%an\x1f%ad\x1f%s\x1f%ae\x1f%b\x1e")
  })
})
