import type { GitExecutor } from "./executor"
import type { GitBranch, GitCommit, GitStatus, GitStatusEntry } from "../types"

const FIELD_SEP = "\x1f"
// A body runs to many lines, so records need their own separator: a newline
// can no longer mean "next commit".
const RECORD_SEP = "\x1e"
const LOG_FORMAT =
  `--format=%H${FIELD_SEP}%P${FIELD_SEP}%D${FIELD_SEP}%an${FIELD_SEP}%ad${FIELD_SEP}%s${FIELD_SEP}%ae${FIELD_SEP}%b${RECORD_SEP}`

export function parseLog(stdout: string): GitCommit[] {
  if (stdout.trim() === "") return []
  return stdout
    .split(RECORD_SEP)
    // git writes a newline after each record, which belongs to neither.
    .map((record) => record.replace(/^\n+/, ""))
    .filter((record) => record.length > 0)
    .map((record) => {
      const [hash, parents, refs, author, date, message, email, body] = record.split(FIELD_SEP)
      return {
        hash,
        parentHashes: parents.trim() === "" ? [] : parents.trim().split(/\s+/),
        refs: refs.trim() === "" ? [] : refs.split(",").map((r) => r.trim()),
        author,
        email: email ?? "",
        date,
        message,
        // git pads a body with blank lines; the description itself does not.
        body: (body ?? "").replace(/\s+$/, ""),
      }
    })
}

export function parseStatus(stdout: string): GitStatus {
  const lines = stdout.split("\n").filter((l) => l.length > 0)
  let branch: string | null = null
  let detached = false
  let ahead = 0
  let behind = 0
  const entries: GitStatusEntry[] = []

  for (const line of lines) {
    if (line.startsWith("# branch.head ")) {
      const value = line.slice("# branch.head ".length)
      if (value === "(detached)") {
        detached = true
        branch = null
      } else {
        branch = value
      }
    } else if (line.startsWith("# branch.ab ")) {
      const match = line.match(/\+(\d+) -(\d+)/)
      if (match) {
        ahead = Number(match[1])
        behind = Number(match[2])
      }
    } else if (line.startsWith("# ")) {
      continue
    } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
      const fields = line.split(" ")
      const xy = fields[1]
      const path = fields[fields.length - 1]
      entries.push({ path, indexStatus: xy[0], worktreeStatus: xy[1] })
    } else if (line.startsWith("u ")) {
      const fields = line.split(" ")
      const xy = fields[1]
      const path = fields[fields.length - 1]
      entries.push({ path, indexStatus: xy[0], worktreeStatus: xy[1] })
    } else if (line.startsWith("? ")) {
      entries.push({ path: line.slice("? ".length), indexStatus: "?", worktreeStatus: "?" })
    }
  }

  return { branch, detached, ahead, behind, entries }
}

const HEADS = "refs/heads/"
const REMOTES = "refs/remotes/"

/**
 * Parses `git branch -a --format=%(refname)|%(HEAD)`. The full refname says
 * outright whether a branch is local or remote, so a local branch whose own
 * name holds a slash (`feature/login`) is never mistaken for a remote one.
 */
export function parseBranches(stdout: string): GitBranch[] {
  if (stdout.trim() === "") return []
  return stdout
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const sep = line.lastIndexOf("|")
      const refname = line.slice(0, sep)
      const head = line.slice(sep + 1)
      const remote = refname.startsWith(REMOTES)
      return {
        name: remote ? refname.slice(REMOTES.length) : refname.slice(HEADS.length),
        current: head === "*",
        remote,
      }
    })
    .filter((branch) => !branch.name.endsWith("/HEAD"))
}

export async function getLog(exec: GitExecutor, cwd: string, limit?: number): Promise<GitCommit[]> {
  const args = ["log", LOG_FORMAT, "--date=iso-strict"]
  if (limit !== undefined) args.push("-n", String(limit))
  const result = await exec(args, cwd)
  return parseLog(result.stdout)
}

export async function getStatus(exec: GitExecutor, cwd: string): Promise<GitStatus> {
  const result = await exec(["status", "--porcelain=v2", "--branch"], cwd)
  return parseStatus(result.stdout)
}

export async function getBranches(exec: GitExecutor, cwd: string): Promise<GitBranch[]> {
  const result = await exec(["branch", "-a", "--format=%(refname)|%(HEAD)"], cwd)
  return parseBranches(result.stdout)
}
