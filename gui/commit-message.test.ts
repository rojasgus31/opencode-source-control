import { describe, expect, test } from "bun:test"
import { buildCommitMessage, subjectProblem, SUBJECT_LIMIT } from "./commit-message"

describe("buildCommitMessage", () => {
  test("a title alone is the whole message", () => {
    expect(buildCommitMessage("fix: the thing", "")).toBe("fix: the thing")
  })

  test("a description follows the title after a blank line, as git expects", () => {
    expect(buildCommitMessage("fix: the thing", "Because it was broken.")).toBe(
      "fix: the thing\n\nBecause it was broken.",
    )
  })

  test("the description keeps its own paragraphs", () => {
    const body = "One reason.\n\nAnother reason.\n- a point"
    expect(buildCommitMessage("subject", body)).toBe(`subject\n\n${body}`)
  })

  test("surrounding whitespace is trimmed from both, so no commit starts blank", () => {
    expect(buildCommitMessage("  subject  ", "\n\n  body  \n\n")).toBe("subject\n\nbody")
  })

  test("a description of only whitespace is no description", () => {
    expect(buildCommitMessage("subject", "   \n  \n")).toBe("subject")
  })

  test("a title spanning lines is flattened: a subject is one line by definition", () => {
    expect(buildCommitMessage("one\ntwo", "")).toBe("one two")
  })

  test("an empty title gives an empty message, which the caller refuses to commit", () => {
    expect(buildCommitMessage("   ", "body")).toBe("")
  })
})

describe("subjectProblem", () => {
  test("a good subject has nothing to say about it", () => {
    expect(subjectProblem("fix: honour the 64 KiB cap")).toBeUndefined()
  })

  test("an empty title is the one thing that blocks a commit", () => {
    expect(subjectProblem("")).toBe("A title is required")
    expect(subjectProblem("   ")).toBe("A title is required")
  })

  test("a long subject is flagged, with how far over it is", () => {
    const long = "x".repeat(SUBJECT_LIMIT + 8)
    expect(subjectProblem(long)).toBe(`8 characters over ${SUBJECT_LIMIT}`)
  })

  test("a subject exactly at the limit is fine", () => {
    expect(subjectProblem("x".repeat(SUBJECT_LIMIT))).toBeUndefined()
  })

  test("a subject ending in a full stop is flagged: git's own convention", () => {
    expect(subjectProblem("fix the thing.")).toBe("Subjects do not end in a full stop")
  })
})
