/** Where a subject stops fitting in the tools that show it on one line. */
export const SUBJECT_LIMIT = 72

/**
 * A commit message is its subject, then a blank line, then its body — the
 * shape `git log` reads back as `%s` and `%b`.
 */
export function buildCommitMessage(title: string, description: string): string {
  // A subject is one line by definition, whatever was pasted into the field.
  const subject = title.trim().replace(/\s*\n\s*/g, " ")
  if (subject === "") return ""

  const body = description.trim()
  return body === "" ? subject : `${subject}\n\n${body}`
}

/**
 * What is wrong with a subject, if anything. Only an empty one stops a
 * commit; the rest is said aloud and left to the person writing it.
 */
export function subjectProblem(title: string): string | undefined {
  const subject = title.trim()
  if (subject === "") return "A title is required"
  if (subject.length > SUBJECT_LIMIT) return `${subject.length - SUBJECT_LIMIT} characters over ${SUBJECT_LIMIT}`
  if (subject.endsWith(".")) return "Subjects do not end in a full stop"
  return undefined
}
