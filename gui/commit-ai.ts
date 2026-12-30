/** How much of a diff a model is asked to read. A huge one says nothing more. */
export const DIFF_LIMIT = 24_000

export interface GenerateOptions {
  /** `provider/model`, or none to use whichever the app is set to. */
  model?: string
  agent?: string
}

/**
 * The text of an `opencode run --format json` answer. Its output is one JSON
 * object per line — steps, tools, text — and only the text parts are the
 * answer. A line that is not JSON is skipped: a warning on stdout should not
 * cost someone their commit message.
 */
export function parseRunText(stdout: string): string {
  let text = ""

  for (const line of stdout.split("\n")) {
    const trimmed = line.trim()
    if (trimmed === "") continue

    try {
      const event = JSON.parse(trimmed)
      if (event?.part?.type === "text" && typeof event.part.text === "string") text += event.part.text
    } catch {
      continue
    }
  }

  return text
}

/** A label a model adds to its own answer, which git does not want. */
const LABEL = /^(?:title|subject|description|body)\s*:\s*/i

/**
 * A generated message split the way the dialog holds it. A model asked for
 * plain text often answers with a fenced block, a label, or quotes around the
 * subject; none of that belongs in the commit.
 */
export function parseGenerated(text: string): { title: string; description: string } {
  let body = text.trim()

  // ```text … ``` — unwrap one fence, keeping fences inside the description.
  const fenced = body.match(/^```[^\n]*\n([\s\S]*?)\n?```$/)
  if (fenced) body = fenced[1].trim()

  const lines = body.split("\n")
  const first = lines.findIndex((line) => line.trim() !== "")
  if (first === -1) return { title: "", description: "" }

  const title = lines[first]
    .trim()
    .replace(LABEL, "")
    .replace(/^["'](.*)["']$/, "$1")
    .trim()

  const description = lines
    .slice(first + 1)
    .join("\n")
    .trim()
    .replace(LABEL, "")

  return { title, description }
}

export function commitPrompt(diff: string, branch: string): string {
  const cut = diff.length > DIFF_LIMIT
  const shown = cut ? `${diff.slice(0, DIFF_LIMIT)}\n\n[diff truncated]` : diff

  return [
    "Write the commit message for this change. Answer with the message itself and nothing else:",
    "no preamble, no code fence, no labels.",
    "",
    "The first line is the subject: imperative mood, under 72 characters, no full stop.",
    "Then a blank line, then a short description of two or three sentences saying why the",
    "change was made, not restating the diff. Omit the description only when the subject",
    "says everything there is to say.",
    "",
    `The commit lands on branch ${branch}.`,
    "",
    shown,
  ].join("\n")
}

/**
 * Arguments for `opencode run`. Archived keeps the run out of session lists,
 * which is what that flag is for; the prompt stays one argument whatever is in
 * it, since it carries a diff.
 */
export function runArgs(prompt: string, options: GenerateOptions): string[] {
  const args = ["run", "--archived", "--format", "json"]
  if (options.model !== undefined && options.model !== "") args.push("--model", options.model)
  if (options.agent !== undefined && options.agent !== "") args.push("--agent", options.agent)
  args.push(prompt)
  return args
}
