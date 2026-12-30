import { describe, expect, test } from "bun:test"
import { formatCommitDate, commitTooltipParts, TOOLTIP_BODY_LINES } from "./format"
import type { GitCommit } from "./types"

const COMMIT: GitCommit = {
  hash: "6f1c2d3e4a5b6c7d8e9f0a1b2c3d4e5f60718293",
  parentHashes: ["b10f2e3d4c5b6a79889a0b1c2d3e4f5061728394"],
  refs: ["HEAD -> main", "origin/main"],
  author: "Ada Lovelace",
  date: "2026-12-14T18:45:03+01:00",
  message: "fix: explain OpenRouter rate limits with the upstream reason",
  body: "",
}

describe("formatCommitDate", () => {
  test("keeps the day and the time, dropping the seconds and the zone", () => {
    expect(formatCommitDate("2026-12-14T18:45:03+01:00")).toBe("14 Dec 18:45")
  })

  test("a date with no time still reads as a day", () => {
    expect(formatCommitDate("2026-12-14")).toBe("14 Dec")
  })

  test("an unparseable date is passed through rather than crashing the row", () => {
    expect(formatCommitDate("not a date")).toBe("not a date")
  })

  test("an empty date, as the uncommitted row carries, stays empty", () => {
    expect(formatCommitDate("")).toBe("")
  })
})

describe("commitTooltipParts", () => {
  test("the subject is its own part, so it can be drawn as a heading", () => {
    expect(commitTooltipParts(COMMIT).subject).toBe(COMMIT.message)
  })

  test("the author, the full date and the short hash are each their own field", () => {
    const parts = commitTooltipParts(COMMIT)
    expect(parts.author).toBe("Ada Lovelace")
    expect(parts.date).toBe("2026-12-14 18:45")
    expect(parts.hash).toBe("6f1c2d3")
  })

  test("the refs come back parsed, so each can be drawn as what it is", () => {
    const names = commitTooltipParts(COMMIT).refs.map((ref) => ref.name)
    expect(names).toContain("main")
    expect(names).toContain("origin/main")
  })

  test("a commit with no refs has none, rather than an empty one", () => {
    expect(commitTooltipParts({ ...COMMIT, refs: [] }).refs).toEqual([])
  })

  test("a commit with no description has no body to draw", () => {
    expect(commitTooltipParts(COMMIT).body).toBe("")
  })

  test("a description keeps its own paragraph breaks", () => {
    const body = "The 429 came from upstream, not from us.\n\nSo say whose limit it was."
    expect(commitTooltipParts({ ...COMMIT, body }).body).toBe(body)
  })

  test("a very long description is cut short, so the tooltip stays a tooltip", () => {
    const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n")
    const parts = commitTooltipParts({ ...COMMIT, body: long })
    expect(parts.body.split("\n")).toHaveLength(TOOLTIP_BODY_LINES + 1)
    expect(parts.body).toContain("line 11")
    expect(parts.body).not.toContain("line 20")
    expect(parts.body.endsWith("…")).toBe(true)
  })

  test("a merge says how many parents it has; an ordinary commit says nothing", () => {
    expect(commitTooltipParts({ ...COMMIT, parentHashes: ["aaa", "bbb"] }).merge).toBe("Merge of 2 parents")
    expect(commitTooltipParts(COMMIT).merge).toBeUndefined()
  })
})
