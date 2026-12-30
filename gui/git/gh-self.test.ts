import { describe, expect, test } from "bun:test"
import { parseGhSelf, parseLocalIdentity, fetchGhSelf, fabricatedAuthorEmail } from "./gh-self"
import type { CommandRunner } from "./runner"
import type { GitExecResult } from "./executor"

describe("parseGhSelf", () => {
  test("reads the signed-in account's avatar and login", () => {
    expect(parseGhSelf("https://avatars.githubusercontent.com/u/1?v=4\toctocat\n")).toEqual({
      avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
      login: "octocat",
    })
  })

  test("nobody signed in is nobody, not a half-built account", () => {
    expect(parseGhSelf("")).toBeUndefined()
    expect(parseGhSelf("\n")).toBeUndefined()
  })

  test("an answer without an avatar is no use, so it is refused", () => {
    expect(parseGhSelf("\toctocat\n")).toBeUndefined()
  })

  test("only an https avatar is accepted, so nothing else reaches the image loader", () => {
    expect(parseGhSelf("file:///etc/passwd\toctocat\n")).toBeUndefined()
  })
})

describe("parseLocalIdentity", () => {
  test("takes the email out of the identity git would stamp on a new commit", () => {
    expect(parseLocalIdentity("Ada Lovelace <ada@example.com> 1798620884 -0600")).toBe("ada@example.com")
  })

  test("a machine-local address, which git invents when none is set, is still the identity", () => {
    expect(parseLocalIdentity("Ada Lovelace <ada@Adas-MacBook-Air.local> 1798620884 -0600")).toBe(
      "ada@Adas-MacBook-Air.local",
    )
  })

  test("a name containing angle brackets does not confuse the address", () => {
    expect(parseLocalIdentity("A <weird> Name <real@example.com> 1 +0000")).toBe("real@example.com")
  })

  test("output with no address at all yields none", () => {
    expect(parseLocalIdentity("")).toBeUndefined()
    expect(parseLocalIdentity("no address here")).toBeUndefined()
  })
})

describe("fetchGhSelf", () => {
  test("asks gh for the signed-in user, nothing more", async () => {
    const calls: Array<{ program: string; args: string[] }> = []
    const run: CommandRunner = async (program, args) => {
      calls.push({ program, args })
      return { stdout: "https://avatars.githubusercontent.com/u/1?v=4\toctocat\n", stderr: "", code: 0 }
    }

    const self = await fetchGhSelf(run, "/repo")
    expect(calls[0].program).toBe("gh")
    expect(calls[0].args[0]).toBe("api")
    expect(calls[0].args[1]).toBe("user")
    expect(self?.login).toBe("octocat")
  })

  test("gh missing or signed out is nobody, and never an error", async () => {
    const run: CommandRunner = async () => ({ stdout: "", stderr: "not logged in", code: 1 })
    expect(await fetchGhSelf(run, "/repo")).toBeUndefined()
  })

  test("a runner that throws must not break a refresh", async () => {
    const run: CommandRunner = async () => {
      throw new Error("spawn failed")
    }
    expect(await fetchGhSelf(run, "/repo")).toBeUndefined()
  })
})

describe("fabricatedAuthorEmail", () => {
  function git(results: Record<string, GitExecResult>) {
    const calls: string[][] = []
    const exec = async (args: string[]) => {
      calls.push(args)
      return results[args.join(" ")] ?? { stdout: "", stderr: "", code: 1 }
    }
    return { exec, calls }
  }

  const IDENT = { stdout: "Ada <ada@Mac.local> 1 +0000", stderr: "", code: 0 }

  test("with no email configured, git invents one, and whoever sits here wrote it", async () => {
    const { exec } = git({
      "config --get user.email": { stdout: "", stderr: "", code: 1 },
      "var GIT_AUTHOR_IDENT": IDENT,
    })
    expect(await fabricatedAuthorEmail(exec, "/repo")).toBe("ada@Mac.local")
  })

  test("a configured email is a chosen identity, and may be a shared or bot one", async () => {
    // bot@example.com is set in that repo: it is not whoever is signed in.
    const { exec } = git({
      "config --get user.email": { stdout: "bot@example.com\n", stderr: "", code: 0 },
      "var GIT_AUTHOR_IDENT": { stdout: "Builder <bot@example.com> 1 +0000", stderr: "", code: 0 },
    })
    expect(await fabricatedAuthorEmail(exec, "/repo")).toBeUndefined()
  })

  test("a configured email that is only whitespace counts as none", async () => {
    const { exec } = git({
      "config --get user.email": { stdout: "   \n", stderr: "", code: 0 },
      "var GIT_AUTHOR_IDENT": IDENT,
    })
    expect(await fabricatedAuthorEmail(exec, "/repo")).toBe("ada@Mac.local")
  })

  test("it asks about the configuration before it asks who git would author as", async () => {
    const { exec, calls } = git({
      "config --get user.email": { stdout: "", stderr: "", code: 1 },
      "var GIT_AUTHOR_IDENT": IDENT,
    })
    await fabricatedAuthorEmail(exec, "/repo")
    expect(calls[0]).toEqual(["config", "--get", "user.email"])
  })

  test("a directory that is no repo yields nothing rather than throwing", async () => {
    const { exec } = git({})
    expect(await fabricatedAuthorEmail(exec, "/tmp")).toBeUndefined()
  })
})
