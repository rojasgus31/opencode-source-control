import { describe, expect, test } from "bun:test"
import { parseRefs } from "./refs"

describe("parseRefs", () => {
  test("no refs gives an empty list", () => {
    expect(parseRefs([])).toEqual([])
  })

  test("'HEAD -> main' is the active local branch", () => {
    expect(parseRefs(["HEAD -> main"])).toEqual([{ kind: "branch", name: "main", active: true }])
  })

  test("a bare HEAD is a detached head", () => {
    expect(parseRefs(["HEAD"])).toEqual([{ kind: "head", name: "HEAD", active: true }])
  })

  test("'tag: v1.0.0' is a tag", () => {
    expect(parseRefs(["tag: v1.0.0"])).toEqual([{ kind: "tag", name: "v1.0.0", active: false }])
  })

  test("a name with a slash is a remote branch", () => {
    expect(parseRefs(["origin/main"])).toEqual([{ kind: "remote", name: "origin/main", active: false }])
  })

  test("a plain name is a local branch that is not active", () => {
    expect(parseRefs(["feature/x".replace("/", "-")])).toEqual([
      { kind: "branch", name: "feature-x", active: false },
    ])
  })

  test("a real mixed ref line keeps order and classifies each entry", () => {
    expect(parseRefs(["HEAD -> main", "origin/main", "tag: v2.1.0"])).toEqual([
      { kind: "branch", name: "main", active: true },
      { kind: "remote", name: "origin/main", active: false },
      { kind: "tag", name: "v2.1.0", active: false },
    ])
  })

  test("blank entries are dropped", () => {
    expect(parseRefs(["", "   ", "main"])).toEqual([{ kind: "branch", name: "main", active: false }])
  })
})
