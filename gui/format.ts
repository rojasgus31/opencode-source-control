import { parseRefs } from "./refs"
import type { GitRef } from "./refs"
import type { GitCommit } from "./types"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/**
 * `14 Dec 18:45` — short enough to sit in a narrow column without the
 * ellipsis an ISO stamp always ended in.
 */
export function formatCommitDate(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/)
  if (!match) return iso

  const [, , month, day, hour, minute] = match
  const monthName = MONTHS[Number(month) - 1]
  if (!monthName) return iso

  const date = `${Number(day)} ${monthName}`
  return hour === undefined ? date : `${date} ${hour}:${minute}`
}

/** The full date, for the tooltip where there is room for it. */
function fullDate(iso: string): string {
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/)
  if (!match) return iso
  return match[2] === undefined ? match[1] : `${match[1]} ${match[2]}`
}

/** A tooltip the length of a page is no longer a tooltip. */
export const TOOLTIP_BODY_LINES = 12

function clampBody(body: string): string {
  const lines = body.split("\n")
  if (lines.length <= TOOLTIP_BODY_LINES) return body
  return [...lines.slice(0, TOOLTIP_BODY_LINES), "…"].join("\n")
}

export interface CommitTooltipParts {
  subject: string
  /** The description, cut short; empty when the commit has none. */
  body: string
  author: string
  date: string
  hash: string
  merge: string | undefined
  refs: GitRef[]
}

/**
 * What a commit row says on hover, in its separate parts: a subject reads as
 * a heading, a description as prose, a hash as a hash. As one string they
 * were all the same grey line.
 */
export function commitTooltipParts(commit: GitCommit): CommitTooltipParts {
  return {
    subject: commit.message,
    body: commit.body === "" ? "" : clampBody(commit.body),
    author: commit.author,
    date: fullDate(commit.date),
    hash: commit.hash.slice(0, 7),
    merge: commit.parentHashes.length > 1 ? `Merge of ${commit.parentHashes.length} parents` : undefined,
    refs: parseRefs(commit.refs),
  }
}
