import type { GitCommit } from "./types"

export interface MergeInfo {
  /** The branch that was merged, where the subject names one. */
  from?: string
  /** The branch it was merged into, where git recorded one. */
  into?: string
  pullRequest?: number
}

const BRANCH = /^Merge (?:remote-tracking )?branch '([^']+)'(?: into (\S+))?/
const PULL = /^Merge pull request #(\d+) from (\S+)/

/**
 * Where a merge joined two lines of work. Only a commit with more than one
 * parent is a merge: a subject saying "merge" proves nothing, and a squashed
 * pull request has a single parent however it is worded.
 */
export function mergeInfo(commit: GitCommit): MergeInfo | undefined {
  if (commit.parentHashes.length < 2) return undefined

  const pull = commit.message.match(PULL)
  if (pull !== null) return { from: pull[2], into: undefined, pullRequest: Number(pull[1]) }

  const branch = commit.message.match(BRANCH)
  if (branch !== null) return { from: branch[1], into: branch[2] }

  // A merge whose subject names nothing is still a merge.
  return { from: undefined, into: undefined }
}
