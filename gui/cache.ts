import type { GitBranch, GitCommit, GitStatus } from "./types"
import type { FileDiffStat } from "./git/diffstat"

export interface RepoCache {
  status: GitStatus
  commits: GitCommit[]
  branches: GitBranch[]
  /** Every uncommitted file with its added and removed line counts. */
  diffstat: FileDiffStat[]
  updatedAt: number
}

export type RepoCacheByDirectory = Record<string, RepoCache>

export const EMPTY_REPO_CACHE: RepoCache = {
  status: { branch: null, detached: false, ahead: 0, behind: 0, entries: [] },
  commits: [],
  branches: [],
  diffstat: [],
  updatedAt: 0,
}

export function getRepoCache(cache: RepoCacheByDirectory, directory: string): RepoCache {
  return cache[directory] ?? EMPTY_REPO_CACHE
}

export function setRepoCache(cache: RepoCacheByDirectory, directory: string, next: RepoCache): RepoCacheByDirectory {
  return { ...cache, [directory]: next }
}
