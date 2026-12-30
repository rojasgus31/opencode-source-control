import { describe, expect, test } from "bun:test"
import {
  parsePullList,
  parsePullDetail,
  checksSummary,
  reviewArgs,
  filePatchOf,
  LIST_FIELDS,
  DETAIL_FIELDS,
} from "./gh-pr"

const ROW = {
  number: 15471,
  title: "fix(pr create): buffer partial lines in RegexpWriter",
  author: { login: "lnuxe" },
  headRefName: "fix/15451-regexp-writer-partial-lines",
  baseRefName: "trunk",
  isDraft: false,
  reviewDecision: "REVIEW_REQUIRED",
  createdAt: "2026-12-28T02:51:17Z",
  additions: 95,
  deletions: 6,
  changedFiles: 2,
  url: "https://github.com/cli/cli/pull/15471",
  statusCheckRollup: [],
}

describe("parsePullList", () => {
  test("reads the fields a row draws with", () => {
    const [pr] = parsePullList(JSON.stringify([ROW]))
    expect(pr).toMatchObject({
      number: 15471,
      title: ROW.title,
      author: "lnuxe",
      head: ROW.headRefName,
      base: "trunk",
      draft: false,
      additions: 95,
      deletions: 6,
      files: 2,
    })
  })

  test("the review decision comes through as it is, for the row to colour", () => {
    expect(parsePullList(JSON.stringify([ROW]))[0].decision).toBe("REVIEW_REQUIRED")
  })

  test("a repo with no open pull requests gives none, not an error", () => {
    expect(parsePullList("[]")).toEqual([])
  })

  test("output that is not JSON gives none: gh writes hints, not only data", () => {
    expect(parsePullList("hint: use gh event listen\n")).toEqual([])
  })

  test("a missing author does not become the string undefined", () => {
    const [pr] = parsePullList(JSON.stringify([{ ...ROW, author: null }]))
    expect(pr.author).toBe("")
  })

  test("a draft says so", () => {
    expect(parsePullList(JSON.stringify([{ ...ROW, isDraft: true }]))[0].draft).toBe(true)
  })

  test("every field it asks gh for is one gh returns", () => {
    for (const field of LIST_FIELDS.split(",")) expect(field).toMatch(/^[a-zA-Z]+$/)
  })
})

describe("parsePullDetail", () => {
  const DETAIL = {
    ...ROW,
    body: "Fixes #15451\n\n### Description\n\nThe branch is dead code.",
    state: "OPEN",
    mergeable: "MERGEABLE",
    mergeStateStatus: "BLOCKED",
    files: [
      { path: "pkg/a.go", additions: 11, deletions: 6, changeType: "MODIFIED" },
      { path: "pkg/a_test.go", additions: 84, deletions: 0, changeType: "ADDED" },
    ],
    reviews: [{ author: { login: "octocat" }, state: "CHANGES_REQUESTED", body: "Needs a test.", submittedAt: "x" }],
    comments: [{ author: { login: "github-actions" }, body: "Thanks!", createdAt: "y" }],
  }

  test("the body is kept as written, so it can be read as prose", () => {
    expect(parsePullDetail(JSON.stringify(DETAIL))?.body).toContain("### Description")
  })

  test("the changed files come back with their status and counts", () => {
    const files = parsePullDetail(JSON.stringify(DETAIL))!.files
    expect(files[0]).toMatchObject({ path: "pkg/a.go", added: 11, removed: 6, status: "M" })
    expect(files[1].status).toBe("A")
  })

  test("reviews and comments are one stream, each saying which it is", () => {
    const events = parsePullDetail(JSON.stringify(DETAIL))!.events
    expect(events).toHaveLength(2)
    expect(events.find((e) => e.kind === "review")).toMatchObject({ author: "octocat", state: "CHANGES_REQUESTED" })
    expect(events.find((e) => e.kind === "comment")).toMatchObject({ author: "github-actions" })
  })

  test("a review with no body is still shown: approving says something", () => {
    const approved = { ...DETAIL, reviews: [{ author: { login: "a" }, state: "APPROVED", body: "" }] }
    expect(parsePullDetail(JSON.stringify(approved))!.events).toHaveLength(2)
  })

  test("output that is not JSON gives nothing rather than throwing", () => {
    expect(parsePullDetail("hint: something")).toBeUndefined()
  })

  test("the fields it asks for are well formed", () => {
    for (const field of DETAIL_FIELDS.split(",")) expect(field).toMatch(/^[a-zA-Z]+$/)
  })
})

describe("checksSummary", () => {
  test("no checks at all is not a failure", () => {
    expect(checksSummary([])).toMatchObject({ state: "none", label: "No checks" })
  })

  test("all passing says so", () => {
    const rollup = [
      { __typename: "CheckRun", conclusion: "SUCCESS", status: "COMPLETED" },
      { __typename: "CheckRun", conclusion: "SUCCESS", status: "COMPLETED" },
    ]
    expect(checksSummary(rollup)).toMatchObject({ state: "pass", label: "2 checks passed" })
  })

  test("one failure outranks every pass: it is the thing to know", () => {
    const rollup = [
      { conclusion: "SUCCESS", status: "COMPLETED" },
      { conclusion: "FAILURE", status: "COMPLETED" },
      { conclusion: "SUCCESS", status: "COMPLETED" },
    ]
    expect(checksSummary(rollup)).toMatchObject({ state: "fail", label: "1 of 3 checks failed" })
  })

  test("a run still going outranks a pass but not a failure", () => {
    expect(checksSummary([{ conclusion: "", status: "IN_PROGRESS" }])).toMatchObject({ state: "running" })
    expect(checksSummary([{ conclusion: "FAILURE", status: "COMPLETED" }, { status: "IN_PROGRESS" }])).toMatchObject({
      state: "fail",
    })
  })

  test("a commit status uses its own state field", () => {
    expect(checksSummary([{ __typename: "StatusContext", state: "SUCCESS" }])).toMatchObject({ state: "pass" })
    expect(checksSummary([{ __typename: "StatusContext", state: "FAILURE" }])).toMatchObject({ state: "fail" })
  })

  test("a skipped or neutral run is not counted as failed", () => {
    expect(checksSummary([{ conclusion: "SKIPPED", status: "COMPLETED" }])).toMatchObject({ state: "pass" })
  })
})

describe("reviewArgs", () => {
  test("approving carries the flag gh wants", () => {
    expect(reviewArgs(7, "approve", "")).toEqual(["pr", "review", "7", "--approve"])
  })

  test("requesting changes needs a body, and carries it", () => {
    expect(reviewArgs(7, "request-changes", "Needs tests")).toEqual([
      "pr",
      "review",
      "7",
      "--request-changes",
      "--body",
      "Needs tests",
    ])
  })

  test("a plain comment review is its own kind", () => {
    expect(reviewArgs(7, "comment", "a note")).toEqual(["pr", "review", "7", "--comment", "--body", "a note"])
  })

  test("an approval may carry a body too, when there is one", () => {
    expect(reviewArgs(7, "approve", "Looks right")).toContain("--body")
  })

  test("the body stays one argument however many lines it has", () => {
    const args = reviewArgs(7, "comment", "one\ntwo three")
    expect(args[args.length - 1]).toBe("one\ntwo three")
  })
})

describe("filePatchOf", () => {
  const PATCH = [
    "diff --git a/a.go b/a.go",
    "index 1..2 100644",
    "@@ -1 +1 @@",
    "-one",
    "+ONE",
    "diff --git a/b.go b/b.go",
    "index 3..4 100644",
    "@@ -1 +1 @@",
    "-two",
    "+TWO",
  ].join("\n")

  test("cuts out the file asked for and stops at the next one", () => {
    const a = filePatchOf(PATCH, "a.go")
    expect(a).toContain("+ONE")
    expect(a).not.toContain("+TWO")
  })

  test("the last file in the patch runs to the end", () => {
    expect(filePatchOf(PATCH, "b.go")).toContain("+TWO")
  })

  test("a file the patch does not hold gives nothing, not the whole patch", () => {
    expect(filePatchOf(PATCH, "c.go")).toBe("")
  })

  test("a path that is a prefix of another is not mistaken for it", () => {
    const both = "diff --git a/a.go b/a.go\n+x\ndiff --git a/a.go.orig b/a.go.orig\n+y"
    expect(filePatchOf(both, "a.go")).not.toContain("+y")
  })

  test("an empty patch gives nothing", () => {
    expect(filePatchOf("", "a.go")).toBe("")
  })
})
