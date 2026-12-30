import { describe, expect, test } from "bun:test"
import { parseGhAvatars, unresolvedShas, fetchGhAvatars } from "./gh-avatars"
import type { CommandRunner } from "./runner"

describe("parseGhAvatars", () => {
  test("reads a sha and its avatar from each tab-separated line", () => {
    expect(parseGhAvatars("abc\thttps://a.test/1.png\n")).toEqual({ abc: "https://a.test/1.png" })
  })

  test("a commit GitHub cannot attribute is remembered as having none", () => {
    // Its author's email belongs to no account; asking again would not help.
    expect(parseGhAvatars("abc\t\n")).toEqual({ abc: "" })
  })

  test("several commits come back together", () => {
    const out = "a\thttps://x.test/a.png\nb\t\nc\thttps://x.test/c.png\n"
    expect(parseGhAvatars(out)).toEqual({ a: "https://x.test/a.png", b: "", c: "https://x.test/c.png" })
  })

  test("empty output is no avatars, not a broken entry", () => {
    expect(parseGhAvatars("")).toEqual({})
    expect(parseGhAvatars("\n")).toEqual({})
  })

  test("only https URLs are kept, so nothing else can be loaded as an image", () => {
    expect(parseGhAvatars("a\tfile:///etc/passwd\nb\thttp://x.test/b.png\n")).toEqual({ a: "", b: "" })
  })
})

describe("unresolvedShas", () => {
  test("a sha never asked about is unresolved", () => {
    expect(unresolvedShas(["a", "b"], {})).toEqual(["a", "b"])
  })

  test("a sha already answered is not asked about again", () => {
    expect(unresolvedShas(["a", "b"], { a: "https://x.test/a.png" })).toEqual(["b"])
  })

  test("a sha answered with no avatar is also not asked again, or every poll would ask", () => {
    expect(unresolvedShas(["a"], { a: "" })).toEqual([])
  })

  test("nothing unresolved is an empty list, which is the signal not to call at all", () => {
    expect(unresolvedShas(["a"], { a: "" })).toHaveLength(0)
  })
})

describe("fetchGhAvatars", () => {
  function fake(result: { stdout: string; code: number }) {
    const calls: Array<{ program: string; args: string[] }> = []
    const run: CommandRunner = async (program, args) => {
      calls.push({ program, args })
      return { stdout: result.stdout, stderr: "", code: result.code }
    }
    return { run, calls }
  }

  test("asks gh for the current repo's commits, letting gh resolve which repo that is", async () => {
    const { run, calls } = fake({ stdout: "a\thttps://x.test/a.png\n", code: 0 })
    const found = await fetchGhAvatars(run, "/repo", 50)

    expect(calls[0].program).toBe("gh")
    expect(calls[0].args[0]).toBe("api")
    expect(calls[0].args[1]).toContain("repos/{owner}/{repo}/commits")
    expect(found).toEqual({ a: "https://x.test/a.png" })
  })

  test("asks for no more than a page, since the API will not give more", async () => {
    const { run, calls } = fake({ stdout: "", code: 0 })
    await fetchGhAvatars(run, "/repo", 500)
    expect(calls[0].args[1]).toContain("per_page=100")
  })

  test("no gh, no remote, no network: no avatars and no error thrown", async () => {
    const { run } = fake({ stdout: "", code: 127 })
    expect(await fetchGhAvatars(run, "/repo", 50)).toEqual({})
  })

  test("a runner that throws is handled: this must never break a refresh", async () => {
    const run: CommandRunner = async () => {
      throw new Error("spawn failed")
    }
    expect(await fetchGhAvatars(run, "/repo", 50)).toEqual({})
  })
})
