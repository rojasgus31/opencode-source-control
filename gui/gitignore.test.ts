import { describe, expect, test } from "bun:test"
import { parseIgnore, addIgnoreRule, removeIgnoreRule, ruleSuggestions, readIgnoreFile } from "./gitignore"

describe("parseIgnore", () => {
  test("lists the rules, in the order the file has them", () => {
    expect(parseIgnore("node_modules/\n*.log\n").map((r) => r.pattern)).toEqual(["node_modules/", "*.log"])
  })

  test("keeps each rule's line, so removing one touches nothing else", () => {
    expect(parseIgnore("a\nb\n")[1].line).toBe(1)
  })

  test("a comment is not a rule", () => {
    expect(parseIgnore("# build output\ndist/\n").map((r) => r.pattern)).toEqual(["dist/"])
  })

  test("blank lines are not rules either", () => {
    expect(parseIgnore("a\n\n\nb\n")).toHaveLength(2)
  })

  test("a negation is a rule, and is marked as one: it un-ignores", () => {
    const rules = parseIgnore("*.log\n!keep.log\n")
    expect(rules[1]).toMatchObject({ pattern: "!keep.log", negated: true })
  })

  test("an empty file has no rules", () => {
    expect(parseIgnore("")).toEqual([])
  })
})

describe("addIgnoreRule", () => {
  test("appends the rule on its own line", () => {
    expect(addIgnoreRule("node_modules/\n", "/dist")).toBe("node_modules/\n/dist\n")
  })

  test("a file not ending in a newline gets one first, so rules never merge", () => {
    expect(addIgnoreRule("node_modules/", "/dist")).toBe("node_modules/\n/dist\n")
  })

  test("an empty file becomes a file with one rule", () => {
    expect(addIgnoreRule("", "/dist")).toBe("/dist\n")
  })

  test("a rule already there is not added twice", () => {
    expect(addIgnoreRule("/dist\n", "/dist")).toBe("/dist\n")
  })

  test("a rule matching an existing one but for whitespace is still a duplicate", () => {
    expect(addIgnoreRule("  /dist  \n", "/dist")).toBe("  /dist  \n")
  })
})

describe("removeIgnoreRule", () => {
  test("takes out the line holding that rule", () => {
    expect(removeIgnoreRule("a\nb\nc\n", "b")).toBe("a\nc\n")
  })

  test("comments and blank lines around it are left alone", () => {
    expect(removeIgnoreRule("# keep me\n\nb\n", "b")).toBe("# keep me\n\n")
  })

  test("the same rule written twice is removed in both places", () => {
    expect(removeIgnoreRule("b\na\nb\n", "b")).toBe("a\n")
  })

  test("a rule that is not there changes nothing", () => {
    expect(removeIgnoreRule("a\n", "b")).toBe("a\n")
  })

  test("removing the only rule leaves an empty file, not a stray newline", () => {
    expect(removeIgnoreRule("a\n", "a")).toBe("")
  })
})

describe("ruleSuggestions", () => {
  test("a file offers itself, anchored to the repo root", () => {
    expect(ruleSuggestions("gui/notes.md").map((s) => s.pattern)).toContain("/gui/notes.md")
  })

  test("a file with an extension also offers every file of that kind", () => {
    expect(ruleSuggestions("gui/debug.log").map((s) => s.pattern)).toContain("*.log")
  })

  test("and the folder holding it", () => {
    expect(ruleSuggestions("gui/git/debug.log").map((s) => s.pattern)).toContain("/gui/git/")
  })

  test("a folder git reported whole offers itself, keeping its trailing slash", () => {
    expect(ruleSuggestions("agents/").map((s) => s.pattern)).toEqual(["/agents/"])
  })

  test("a file at the root has no folder to offer", () => {
    expect(ruleSuggestions("notes.md").map((s) => s.pattern)).toEqual(["/notes.md", "*.md"])
  })

  test("a dotfile's name is not read as an extension", () => {
    expect(ruleSuggestions(".env")).toEqual([{ pattern: "/.env", label: "This file" }])
  })

  test("every suggestion says what it covers, for a menu that explains itself", () => {
    for (const suggestion of ruleSuggestions("gui/git/debug.log")) {
      expect(suggestion.label.length).toBeGreaterThan(0)
    }
  })
})

describe("readIgnoreFile", () => {
  const FILE = ["# build output", "dist/", "", "# logs", "*.log", "!keep.log"].join("\n")

  test("shows the file as it is, comments and rules in their own order", () => {
    expect(readIgnoreFile(FILE).map((e) => e.text)).toEqual([
      "# build output",
      "dist/",
      "# logs",
      "*.log",
      "!keep.log",
    ])
  })

  test("a comment is marked as one, so it is read rather than removed", () => {
    expect(readIgnoreFile(FILE)[0]).toMatchObject({ kind: "comment" })
  })

  test("a rule is marked as a rule", () => {
    expect(readIgnoreFile(FILE)[1]).toMatchObject({ kind: "rule", negated: false })
  })

  test("a negation is still a rule, and still marked as un-ignoring", () => {
    expect(readIgnoreFile(FILE)[4]).toMatchObject({ kind: "rule", negated: true })
  })

  test("blank lines are left out: they are spacing, not content", () => {
    expect(readIgnoreFile("a\n\n\nb").map((e) => e.text)).toEqual(["a", "b"])
  })

  test("each entry keeps its line in the file, so removing one is exact", () => {
    expect(readIgnoreFile(FILE).map((e) => e.line)).toEqual([0, 1, 3, 4, 5])
  })

  test("an empty file shows nothing", () => {
    expect(readIgnoreFile("")).toEqual([])
  })
})
