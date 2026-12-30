import { describe, expect, test } from "bun:test"
import { parseRawNumstat } from "./patch"

const RAW_A = ":000000 100644 0000000 a1b1e13 A\tgui/git/gh-avatars.ts"
const RAW_M = ":100644 100644 70228b5 5a18bef M\tgui/panel.ts"
const RAW_D = ":100644 000000 68d8263 0000000 D\tgui/git/files.ts"
const RAW_R = ":100644 100644 70228b5 5a18bef R100\tgui/old.ts\tgui/new.ts"

describe("parseRawNumstat", () => {
  test("pairs each file's status with its line counts", () => {
    const out = [RAW_A, RAW_M, "60\t0\tgui/git/gh-avatars.ts", "12\t4\tgui/panel.ts"].join("\n")
    expect(parseRawNumstat(out)).toEqual([
      { path: "gui/git/gh-avatars.ts", status: "A", added: 60, removed: 0, binary: false },
      { path: "gui/panel.ts", status: "M", added: 12, removed: 4, binary: false },
    ])
  })

  test("a deleted file is marked deleted, not merely a file that lost lines", () => {
    const out = [RAW_D, "0\t32\tgui/git/files.ts"].join("\n")
    expect(parseRawNumstat(out)[0].status).toBe("D")
  })

  test("a rename keeps its score off the status and lands on the new path", () => {
    const out = [RAW_R, "2\t2\tgui/{old => new}.ts"].join("\n")
    const files = parseRawNumstat(out)
    expect(files[0].status).toBe("R")
    expect(files[0].path).toBe("gui/new.ts")
    expect(files[0].added).toBe(2)
  })

  test("a binary file says so rather than reporting zero lines changed", () => {
    const out = [":100644 100644 a b M\tlogo.png", "-\t-\tlogo.png"].join("\n")
    const file = parseRawNumstat(out)[0]
    expect(file.binary).toBe(true)
    expect(file.status).toBe("M")
  })

  test("counts are matched by position, so a path git wrote two ways still pairs up", () => {
    const out = [RAW_R, RAW_M, "2\t2\tgui/{old => new}.ts", "12\t4\tgui/panel.ts"].join("\n")
    const files = parseRawNumstat(out)
    expect(files.map((f) => f.added)).toEqual([2, 12])
  })

  test("a file with no counts beside it is still listed, at zero", () => {
    expect(parseRawNumstat(RAW_A)).toEqual([
      { path: "gui/git/gh-avatars.ts", status: "A", added: 0, removed: 0, binary: false },
    ])
  })

  test("empty output lists nothing", () => {
    expect(parseRawNumstat("")).toEqual([])
    expect(parseRawNumstat("\n")).toEqual([])
  })
})

describe("parseRawNumstat never reports a count it does not have", () => {
  test("a file with no numstat line of its own reports zero, never undefined", () => {
    const out = [RAW_A, RAW_M, "60\t0\tgui/git/gh-avatars.ts"].join("\n")
    const files = parseRawNumstat(out)

    expect(files).toHaveLength(2)
    for (const file of files) {
      expect(Number.isFinite(file.added)).toBe(true)
      expect(Number.isFinite(file.removed)).toBe(true)
    }
  })

  test("counts are matched by path, so a shorter numstat section cannot shift them", () => {
    // Only the second file has counts: by position it would take the first's.
    const out = [RAW_A, RAW_M, "12\t4\tgui/panel.ts"].join("\n")
    const files = parseRawNumstat(out)

    expect(files[0]).toMatchObject({ path: "gui/git/gh-avatars.ts", added: 0, removed: 0 })
    expect(files[1]).toMatchObject({ path: "gui/panel.ts", added: 12, removed: 4 })
  })

  test("a merge, which git shows no diff for, lists nothing rather than a broken row", () => {
    expect(parseRawNumstat("")).toEqual([])
  })
})
