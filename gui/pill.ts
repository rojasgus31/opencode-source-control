import type { GitStatus } from "./types"
import { totalDiffstat } from "./git/diffstat"
import type { FileDiffStat } from "./git/diffstat"

export interface ChangeCounts {
  staged: number
  unstaged: number
  untracked: number
  /** Files touched, counted once even when both staged and changed again. */
  total: number
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`
}

export function countChanges(status: GitStatus): ChangeCounts {
  let staged = 0
  let unstaged = 0
  let untracked = 0

  for (const entry of status.entries) {
    if (entry.indexStatus === "?") {
      untracked += 1
      continue
    }
    if (entry.indexStatus !== ".") staged += 1
    if (entry.worktreeStatus !== ".") unstaged += 1
  }

  return { staged, unstaged, untracked, total: status.entries.length }
}

function branchName(status: GitStatus): string {
  if (status.detached) return "Detached HEAD"
  return status.branch ?? "No branch"
}

/** The capsule's text: the branch, and the one number worth reading at a glance. */
export function pillLabel(status: GitStatus): string {
  const name = branchName(status)
  const total = status.entries.length
  return total === 0 ? name : `${name} · ${plural(total, "change")}`
}

export function pillTone(status: GitStatus): "warning" | "accent" | undefined {
  if (status.entries.length > 0) return "warning"
  if (status.ahead > 0 || status.behind > 0) return "accent"
  return undefined
}

/** Ahead and behind in words, instead of bare arrows. */
export function syncSummary(status: GitStatus): string {
  const parts: string[] = []
  if (status.ahead > 0) parts.push(`${plural(status.ahead, "commit")} to push`)
  if (status.behind > 0) parts.push(`${plural(status.behind, "commit")} to pull`)
  return parts.length === 0 ? "Up to date" : parts.join(", ")
}

export function changeSummary(status: GitStatus): string {
  const { staged, unstaged, untracked } = countChanges(status)
  const parts: string[] = []
  if (staged > 0) parts.push(`${staged} staged`)
  if (unstaged > 0) parts.push(`${unstaged} unstaged`)
  if (untracked > 0) parts.push(`${untracked} untracked`)
  return parts.length === 0 ? "No changes" : parts.join(", ")
}

/** The one line that says how much has changed, in files and in lines. */
export function diffSummary(files: FileDiffStat[]): string {
  const total = totalDiffstat(files)
  if (total.files === 0) return "No changes"
  return `${plural(total.files, "file")} · +${total.added} −${total.removed}`
}

/**
 * A path short enough for a narrow popover: the file and the folder holding
 * it, which is what tells two `index.ts` apart. Git's rename notation
 * (`a/{old => new}/f.ts`) is resolved to where the file is now.
 */
export function fileLabel(path: string): string {
  const resolved = path.replace(/\{.*? => (.*?)\}/g, "$1").replace(/\/{2,}/g, "/")
  const parts = resolved.split("/")
  if (parts.length <= 2) return resolved
  return `…/${parts.slice(-2).join("/")}`
}

/**
 * The commit button names its destination rather than repeating the file
 * count, which is already on the line above it.
 */
export function commitButtonLabel(status: GitStatus): string {
  if (status.entries.length === 0) return "Commit"
  if (status.detached) return "Commit to detached HEAD…"
  return status.branch === null ? "Commit…" : `Commit to ${status.branch}…`
}

/** What pressing it will actually take in, which the label no longer says. */
export function commitButtonHelp(status: GitStatus): string {
  const { staged, total } = countChanges(status)
  if (total === 0) return "Nothing to commit"
  if (staged > 0) return `Commits ${plural(staged, "staged file")}`
  return `Stages and commits all ${plural(total, "change")}`
}

export interface ChangeGroup {
  id: "staged" | "changed" | "untracked"
  label: string
  icon: string
  tone: string
  files: FileDiffStat[]
}

/**
 * The changes in the order they matter: what the next commit will contain,
 * then what is changed but not in it, then what git has never seen. An empty
 * group is left out rather than shown as a heading with nothing under it.
 */
export function groupChanges(files: FileDiffStat[], stagedPaths: Set<string>): ChangeGroup[] {
  const groups: ChangeGroup[] = [
    { id: "staged", label: "Staged", icon: "check", tone: "status-success", files: [] },
    { id: "changed", label: "Changed", icon: "edit", tone: "status-warning", files: [] },
    { id: "untracked", label: "Untracked", icon: "plus", tone: "text-weaker", files: [] },
  ]

  for (const file of files) {
    if (file.untracked) groups[2].files.push(file)
    else if (stagedPaths.has(file.path)) groups[0].files.push(file)
    else groups[1].files.push(file)
  }

  return groups.filter((group) => group.files.length > 0)
}
