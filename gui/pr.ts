import type { ChecksSummary } from "./git/gh-pr"

export interface Badge {
  label: string
  tone: string
  icon: string
}

/**
 * GitHub's review decision as something to read. A decision it adds later is
 * shown as it comes rather than hidden behind a default.
 */
export function decisionBadge(decision: string): Badge | undefined {
  if (decision === "") return undefined
  if (decision === "APPROVED") return { label: "Approved", tone: "status-success", icon: "check" }
  if (decision === "CHANGES_REQUESTED")
    return { label: "Changes requested", tone: "status-danger", icon: "alert" }
  if (decision === "REVIEW_REQUIRED") return { label: "Review required", tone: "status-warning", icon: "eye" }
  return { label: decision, tone: "text-weak", icon: "eye" }
}

export function checksTone(state: ChecksSummary["state"]): string {
  if (state === "pass") return "status-success"
  if (state === "fail") return "status-danger"
  if (state === "running") return "status-warning"
  return "text-weaker"
}

/** Why a pull request can or cannot merge, in a line. */
export function mergeNote(mergeable: string, mergeState: string): string {
  if (mergeable === "CONFLICTING" || mergeState === "DIRTY") return "Conflicts with the base branch"
  if (mergeable === "UNKNOWN") return "Checking whether it can merge"
  if (mergeState === "BLOCKED") return "Blocked by a branch rule"
  if (mergeState === "BEHIND") return "Behind the base branch"
  if (mergeState === "UNSTABLE") return "Mergeable, but a check failed"
  return "Ready to merge"
}

export function reviewVerdict(state: string): { label: string; tone: string } {
  if (state === "APPROVED") return { label: "approved", tone: "status-success" }
  if (state === "CHANGES_REQUESTED") return { label: "requested changes", tone: "status-danger" }
  if (state === "DISMISSED") return { label: "review dismissed", tone: "text-weaker" }
  return { label: "commented", tone: "text-weak" }
}

/** GitHub refuses a review on a draft, and on one already decided. */
export function canApprove(state: string, draft: boolean): boolean {
  return state === "OPEN" && !draft
}
