export interface IgnoreRule {
  pattern: string
  /** Its 0-based line in the file, so removing one leaves the rest alone. */
  line: number
  /** A `!` rule un-ignores what an earlier rule ignored. */
  negated: boolean
}

export interface RuleSuggestion {
  pattern: string
  label: string
}

/** The rules a .gitignore holds, leaving its comments and blank lines out. */
export function parseIgnore(content: string): IgnoreRule[] {
  return content
    .split("\n")
    .map((text, line) => ({ text: text.trim(), line }))
    .filter(({ text }) => text !== "" && !text.startsWith("#"))
    .map(({ text, line }) => ({ pattern: text, line, negated: text.startsWith("!") }))
}

export function addIgnoreRule(content: string, pattern: string): string {
  if (parseIgnore(content).some((rule) => rule.pattern === pattern)) return content
  // Without the newline the new rule would join the last one into nonsense.
  const base = content === "" || content.endsWith("\n") ? content : `${content}\n`
  return `${base}${pattern}\n`
}

export function removeIgnoreRule(content: string, pattern: string): string {
  const kept = content.split("\n").filter((text, index, all) => {
    // The split's trailing empty string is the final newline, not a line.
    if (index === all.length - 1 && text === "") return true
    return text.trim() !== pattern
  })
  const result = kept.join("\n")
  return result === "\n" ? "" : result
}

/**
 * The rules worth offering for a path: the thing itself, everything of its
 * kind, and the folder holding it. Each is anchored to the repository root,
 * so ignoring one `notes.md` does not ignore every `notes.md` in the tree.
 */
export function ruleSuggestions(path: string): RuleSuggestion[] {
  if (path.endsWith("/")) return [{ pattern: `/${path}`, label: "This folder" }]

  const suggestions: RuleSuggestion[] = [{ pattern: `/${path}`, label: "This file" }]

  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  // A leading dot is a dotfile's name, not an extension.
  if (dot > 0) suggestions.push({ pattern: `*${name.slice(dot)}`, label: `Every ${name.slice(dot)} file` })

  const cut = path.lastIndexOf("/")
  if (cut !== -1) suggestions.push({ pattern: `/${path.slice(0, cut + 1)}`, label: "This folder" })

  return suggestions
}

export interface IgnoreEntry {
  kind: "rule" | "comment"
  text: string
  line: number
  negated: boolean
}

/**
 * The .gitignore as it reads, comments included: what is in the file, not
 * only what it enforces. Blank lines are spacing rather than content.
 */
export function readIgnoreFile(content: string): IgnoreEntry[] {
  return content
    .split("\n")
    .map((raw, line) => ({ text: raw.trim(), line }))
    .filter(({ text }) => text !== "")
    .map(({ text, line }) => ({
      kind: text.startsWith("#") ? ("comment" as const) : ("rule" as const),
      text,
      line,
      negated: text.startsWith("!"),
    }))
}
