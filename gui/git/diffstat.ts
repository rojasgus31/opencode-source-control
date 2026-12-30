import type { GitExecutor } from "./executor"

export interface FileDiffStat {
  path: string
  added: number
  removed: number
  /** Git cannot count lines in a binary file; it prints `-` for both sides. */
  binary: boolean
  /** A/M/D/R/C, where it was read from a raw listing. */
  status?: string
  /** Never seen by git, so it has no diff to count. */
  untracked?: boolean
}

export interface DiffTotal {
  files: number
  added: number
  removed: number
}

/**
 * Parses `git diff --numstat`: added, removed and path, tab-separated. A path
 * may itself contain tabs, so only the first two tabs are separators.
 */
export function parseNumstat(stdout: string): FileDiffStat[] {
  return stdout
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const firstTab = line.indexOf("\t")
      const secondTab = line.indexOf("\t", firstTab + 1)
      const added = line.slice(0, firstTab)
      const removed = line.slice(firstTab + 1, secondTab)
      return {
        path: line.slice(secondTab + 1),
        added: added === "-" ? 0 : Number(added),
        removed: removed === "-" ? 0 : Number(removed),
        binary: added === "-",
      }
    })
}

/** Untracked files are absent from any diff, so they are added on afterwards. */
export function mergeUntracked(files: FileDiffStat[], untracked: string[]): FileDiffStat[] {
  const known = new Set(files.map((file) => file.path))
  const extra = untracked
    .filter((path) => !known.has(path))
    .map((path) => ({ path, added: 0, removed: 0, binary: false, untracked: true }))
  return [...files, ...extra]
}

export function totalDiffstat(files: FileDiffStat[]): DiffTotal {
  return files.reduce((total, file) => ({
    files: total.files + 1,
    added: total.added + file.added,
    removed: total.removed + file.removed,
  }), { files: 0, added: 0, removed: 0 })
}

/**
 * Every uncommitted change in one call: diffing against HEAD covers the index
 * and the working tree together, which is what the user thinks of as "changes".
 */
export async function getWorkingDiffstat(
  exec: GitExecutor,
  cwd: string,
  untracked: string[],
): Promise<FileDiffStat[]> {
  const result = await exec(["diff", "--numstat", "HEAD"], cwd)
  // A repo with no commits has no HEAD; its untracked files still matter.
  const files = result.code === 0 ? parseNumstat(result.stdout) : []
  return mergeUntracked(files, untracked)
}
