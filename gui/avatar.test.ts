import { describe, expect, test } from "bun:test"
import { avatarUrl, initials, avatarTint } from "./avatar"

describe("avatarUrl", () => {
  test("a GitHub noreply address carries the account id, which is all an avatar needs", () => {
    expect(avatarUrl("1234567+octocat@users.noreply.github.com")).toBe(
      "https://avatars.githubusercontent.com/u/1234567?s=48",
    )
  })

  test("the older noreply form has no id, so the login names the avatar instead", () => {
    expect(avatarUrl("octocat@users.noreply.github.com")).toBe("https://github.com/octocat.png?size=48")
  })

  test("the address is matched whatever its case", () => {
    expect(avatarUrl("Octocat@Users.NoReply.GitHub.com")).toBe("https://github.com/Octocat.png?size=48")
  })

  test("an ordinary address maps to no GitHub account without asking GitHub, so it gets none", () => {
    expect(avatarUrl("ada@example.com")).toBeUndefined()
  })

  test("a machine-local address, as git invents when none is configured, gets none", () => {
    expect(avatarUrl("ada@Adas-MacBook-Air.local")).toBeUndefined()
  })

  test("no address at all is not an error", () => {
    expect(avatarUrl("")).toBeUndefined()
    expect(avatarUrl(undefined)).toBeUndefined()
  })

  test("a login is never taken from an address it cannot be trusted in", () => {
    // Not GitHub's domain: the part before @ means nothing here.
    expect(avatarUrl("octocat@users.noreply.github.com.evil.test")).toBeUndefined()
  })
})

describe("initials", () => {
  test("two names give two letters", () => {
    expect(initials("Ada Lovelace")).toBe("AL")
  })

  test("one name gives one letter", () => {
    expect(initials("octocat")).toBe("O")
  })

  test("a middle name is skipped: the first and last are what identify someone", () => {
    expect(initials("Ada Augusta Lovelace")).toBe("AL")
  })

  test("extra spaces do not become empty initials", () => {
    expect(initials("  Ada   Lovelace  ")).toBe("AL")
  })

  test("no name at all still renders something rather than an empty circle", () => {
    expect(initials("")).toBe("?")
    expect(initials("   ")).toBe("?")
  })

  test("a non-latin name keeps its own first letter", () => {
    expect(initials("中村 太郎")).toBe("中太")
  })
})

describe("avatarTint", () => {
  test("the same person always gets the same colour", () => {
    expect(avatarTint("Ada Lovelace")).toBe(avatarTint("Ada Lovelace"))
  })

  test("different people generally differ", () => {
    expect(avatarTint("Ada Lovelace")).not.toBe(avatarTint("Grace Hopper"))
  })

  test("it is always a real theme token, never a hardcoded colour", () => {
    for (const name of ["", "a", "Ada Lovelace", "x".repeat(200)]) {
      expect(avatarTint(name)).toMatch(/^avatar-/)
    }
  })
})
