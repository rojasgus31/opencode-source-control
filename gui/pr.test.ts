import { describe, expect, test } from "bun:test"
import { decisionBadge, checksTone, mergeNote, reviewVerdict, canApprove } from "./pr"

describe("decisionBadge", () => {
  test("an approved pull request says so, in the colour of a pass", () => {
    expect(decisionBadge("APPROVED")).toEqual({ label: "Approved", tone: "status-success", icon: "check" })
  })

  test("changes requested reads as the block it is", () => {
    expect(decisionBadge("CHANGES_REQUESTED")).toMatchObject({ label: "Changes requested", tone: "status-danger" })
  })

  test("a review still owed asks for one rather than reporting a state", () => {
    expect(decisionBadge("REVIEW_REQUIRED")).toMatchObject({ label: "Review required" })
  })

  test("a repo that requires no review has nothing to say about it", () => {
    expect(decisionBadge("")).toBeUndefined()
  })

  test("a decision GitHub adds later is shown as it is, not swallowed", () => {
    expect(decisionBadge("SOMETHING_NEW")?.label).toBe("SOMETHING_NEW")
  })
})

describe("checksTone", () => {
  test("each state has its own colour, and none is the quiet one", () => {
    expect(checksTone("pass")).toBe("status-success")
    expect(checksTone("fail")).toBe("status-danger")
    expect(checksTone("running")).toBe("status-warning")
    expect(checksTone("none")).toBe("text-weaker")
  })
})

describe("mergeNote", () => {
  test("a clean pull request says it can merge", () => {
    expect(mergeNote("MERGEABLE", "CLEAN")).toBe("Ready to merge")
  })

  test("a conflict is named as one, since nothing else explains it", () => {
    expect(mergeNote("CONFLICTING", "DIRTY")).toBe("Conflicts with the base branch")
  })

  test("blocked means a rule, not a conflict", () => {
    expect(mergeNote("MERGEABLE", "BLOCKED")).toBe("Blocked by a branch rule")
  })

  test("behind the base branch says what to do about it", () => {
    expect(mergeNote("MERGEABLE", "BEHIND")).toBe("Behind the base branch")
  })

  test("while GitHub is still working it out, say that rather than guess", () => {
    expect(mergeNote("UNKNOWN", "UNKNOWN")).toBe("Checking whether it can merge")
  })
})

describe("reviewVerdict", () => {
  test("names what each review did, in words rather than GitHub's constants", () => {
    expect(reviewVerdict("APPROVED")).toMatchObject({ label: "approved", tone: "status-success" })
    expect(reviewVerdict("CHANGES_REQUESTED")).toMatchObject({ label: "requested changes", tone: "status-danger" })
    expect(reviewVerdict("COMMENTED")).toMatchObject({ label: "commented", tone: "text-weak" })
  })

  test("a dismissed review is marked as no longer counting", () => {
    expect(reviewVerdict("DISMISSED").label).toBe("review dismissed")
  })
})

describe("canApprove", () => {
  test("an open pull request can be approved", () => {
    expect(canApprove("OPEN", false)).toBe(true)
  })

  test("a draft cannot: GitHub refuses the review", () => {
    expect(canApprove("OPEN", true)).toBe(false)
  })

  test("nor can one already merged or closed", () => {
    expect(canApprove("MERGED", false)).toBe(false)
    expect(canApprove("CLOSED", false)).toBe(false)
  })
})
