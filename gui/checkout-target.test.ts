import { describe, expect, test } from "bun:test"
import { checkoutTarget } from "./refs"

describe("checkoutTarget", () => {
  test("a local branch is checked out by its own name", () => {
    expect(checkoutTarget({ name: "main", current: false, remote: false })).toBe("main")
  })

  test("a remote branch checks out the local branch that tracks it, not a detached HEAD", () => {
    expect(checkoutTarget({ name: "origin/main", current: false, remote: true })).toBe("main")
  })

  test("a remote branch whose own name has slashes keeps them", () => {
    expect(checkoutTarget({ name: "origin/feature/login", current: false, remote: true })).toBe("feature/login")
  })

  test("a local branch with slashes is untouched", () => {
    expect(checkoutTarget({ name: "feature/login", current: false, remote: false })).toBe("feature/login")
  })
})
