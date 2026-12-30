import { LANE_COLORS } from "./graph/palette"

/** Big enough for a crisp 16pt circle on a retina screen. */
const SIZE = 48

const NOREPLY = /^(?:(\d+)\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i

/**
 * A commit's avatar, where its email identifies a GitHub account on its own.
 * Any other address would need GitHub's user search to resolve, so it gets
 * initials instead rather than an email leaving the machine.
 */
export function avatarUrl(email: string | undefined): string | undefined {
  if (email === undefined || email === "") return undefined

  const match = email.trim().match(NOREPLY)
  if (match === null) return undefined

  const [, id, login] = match
  return id === undefined
    ? `https://github.com/${login}.png?size=${SIZE}`
    : `https://avatars.githubusercontent.com/u/${id}?s=${SIZE}`
}

/** The first and last name's first letters: what identifies someone at a glance. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part !== "")
  if (parts.length === 0) return "?"
  const first = [...parts[0]][0] ?? ""
  if (parts.length === 1) return first.toUpperCase()
  const last = [...parts[parts.length - 1]][0] ?? ""
  return (first + last).toUpperCase()
}

/** A stable colour per person, from the theme's own categorical tokens. */
export function avatarTint(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0
  }
  return LANE_COLORS[Math.abs(hash) % LANE_COLORS.length]
}
