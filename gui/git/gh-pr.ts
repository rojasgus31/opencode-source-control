import type { CommandRunner } from "./runner"
import type { FileDiffStat } from "./diffstat"

export interface PullRequest {
  number: number
  title: string
  author: string
  head: string
  base: string
  draft: boolean
  /** GitHub's own word: APPROVED, CHANGES_REQUESTED, REVIEW_REQUIRED, "". */
  decision: string
  createdAt: string
  additions: number
  deletions: number
  files: number
  url: string
  checks: ChecksSummary
}

export interface PullEvent {
  kind: "review" | "comment"
  author: string
  /** A review's verdict; empty for a comment. */
  state: string
  body: string
  at: string
}

export interface PullDetail {
  body: string
  state: string
  mergeable: string
  mergeState: string
  files: FileDiffStat[]
  events: PullEvent[]
}

export interface ChecksSummary {
  state: "none" | "pass" | "fail" | "running"
  label: string
}

export const LIST_FIELDS =
  "number,title,author,headRefName,baseRefName,isDraft,reviewDecision,createdAt,additions,deletions,changedFiles,url,statusCheckRollup"

export const DETAIL_FIELDS = "body,state,mergeable,mergeStateStatus,files,reviews,comments"

/** gh writes hints and warnings too, and a hint is not a pull request. */
function parseJson(stdout: string): any {
  try {
    return JSON.parse(stdout.trim())
  } catch {
    return undefined
  }
}

/** A `changeType` as a status letter, the way the file rows read them. */
function statusLetter(changeType: string): string {
  if (changeType === "ADDED") return "A"
  if (changeType === "DELETED") return "D"
  if (changeType === "RENAMED") return "R"
  return "M"
}

export function checksSummary(rollup: any[]): ChecksSummary {
  if (!Array.isArray(rollup) || rollup.length === 0) return { state: "none", label: "No checks" }

  let failed = 0
  let running = 0

  for (const check of rollup) {
    // A commit status reports `state`; a check run reports `conclusion` once
    // it is `COMPLETED`, and nothing at all while it runs.
    const verdict = String(check?.state ?? check?.conclusion ?? "").toUpperCase()
    if (verdict === "FAILURE" || verdict === "TIMED_OUT" || verdict === "CANCELLED" || verdict === "ERROR") failed += 1
    else if (verdict === "" || verdict === "PENDING" || verdict === "EXPECTED") running += 1
  }

  // One failure is the thing worth knowing, whatever else passed.
  if (failed > 0) return { state: "fail", label: `${failed} of ${rollup.length} checks failed` }
  if (running > 0) return { state: "running", label: `${running} of ${rollup.length} checks running` }
  return { state: "pass", label: `${rollup.length} check${rollup.length === 1 ? "" : "s"} passed` }
}

export function parsePullList(stdout: string): PullRequest[] {
  const rows = parseJson(stdout)
  if (!Array.isArray(rows)) return []

  return rows.map((row) => ({
    number: Number(row?.number ?? 0),
    title: String(row?.title ?? ""),
    author: String(row?.author?.login ?? ""),
    head: String(row?.headRefName ?? ""),
    base: String(row?.baseRefName ?? ""),
    draft: row?.isDraft === true,
    decision: String(row?.reviewDecision ?? ""),
    createdAt: String(row?.createdAt ?? ""),
    additions: Number(row?.additions ?? 0),
    deletions: Number(row?.deletions ?? 0),
    files: Number(row?.changedFiles ?? 0),
    url: String(row?.url ?? ""),
    checks: checksSummary(row?.statusCheckRollup ?? []),
  }))
}

export function parsePullDetail(stdout: string): PullDetail | undefined {
  const pr = parseJson(stdout)
  if (pr === undefined || pr === null || Array.isArray(pr) || typeof pr !== "object") return undefined

  const files: FileDiffStat[] = (Array.isArray(pr.files) ? pr.files : []).map((file: any) => ({
    path: String(file?.path ?? ""),
    added: Number(file?.additions ?? 0),
    removed: Number(file?.deletions ?? 0),
    binary: false,
    status: statusLetter(String(file?.changeType ?? "")),
  }))

  const reviews: PullEvent[] = (Array.isArray(pr.reviews) ? pr.reviews : []).map((review: any) => ({
    kind: "review" as const,
    author: String(review?.author?.login ?? ""),
    state: String(review?.state ?? ""),
    body: String(review?.body ?? ""),
    at: String(review?.submittedAt ?? ""),
  }))

  const comments: PullEvent[] = (Array.isArray(pr.comments) ? pr.comments : []).map((comment: any) => ({
    kind: "comment" as const,
    author: String(comment?.author?.login ?? ""),
    state: "",
    body: String(comment?.body ?? ""),
    at: String(comment?.createdAt ?? ""),
  }))

  return {
    body: String(pr.body ?? ""),
    state: String(pr.state ?? ""),
    mergeable: String(pr.mergeable ?? ""),
    mergeState: String(pr.mergeStateStatus ?? ""),
    files,
    events: [...reviews, ...comments],
  }
}

export type ReviewAction = "approve" | "request-changes" | "comment"

export function reviewArgs(number: number, action: ReviewAction, body: string): string[] {
  const args = ["pr", "review", String(number), `--${action}`]
  if (body.trim() !== "") args.push("--body", body)
  return args
}

// --- the calls themselves ---------------------------------------------------

/**
 * gh writes hints to stderr, so only stdout is ever parsed. A repo with no
 * GitHub remote, or no gh at all, answers with nothing rather than an error:
 * the panel says so once instead of a toast on every poll.
 */
export async function listPulls(run: CommandRunner, cwd: string, limit = 30): Promise<PullRequest[] | undefined> {
  const result = await run("gh", ["pr", "list", "--limit", String(limit), "--json", LIST_FIELDS], cwd)
  if (result.code !== 0) return undefined
  return parsePullList(result.stdout)
}

export async function viewPull(run: CommandRunner, cwd: string, number: number): Promise<PullDetail | undefined> {
  const result = await run("gh", ["pr", "view", String(number), "--json", DETAIL_FIELDS], cwd)
  if (result.code !== 0) return undefined
  return parsePullDetail(result.stdout)
}

/**
 * One file out of a whole patch. `gh pr diff` takes no path, so the pull
 * request's diff is fetched once and each file is cut out of it: fetching it
 * again per file would re-download every other file's lines too.
 */
export function filePatchOf(patch: string, path: string): string {
  const start = patch.indexOf(`diff --git a/${path} b/`)
  if (start === -1) return ""
  const next = patch.indexOf("\ndiff --git ", start + 1)
  return next === -1 ? patch.slice(start) : patch.slice(start, next)
}

/** A pull request's whole diff, to be cut up by `filePatchOf`. */
export async function pullPatch(run: CommandRunner, cwd: string, number: number): Promise<string> {
  const result = await run("gh", ["pr", "diff", String(number), "--patch"], cwd)
  return result.code === 0 ? result.stdout : ""
}
