export interface GitCommit {
  hash: string
  parentHashes: string[]
  refs: string[]
  author: string
  /** The author's email, which is what an avatar can be found from. */
  email: string
  /** The subject: the commit message's first line. */
  message: string
  /** Everything after the subject, blank for a one-line commit message. */
  body: string
  date: string
}

export interface GitBranch {
  name: string
  current: boolean
  /** A remote-tracking branch such as `origin/main`, not a local one. */
  remote: boolean
}

export interface GitStatusEntry {
  path: string
  indexStatus: string
  worktreeStatus: string
}

export interface GitStatus {
  branch: string | null
  detached: boolean
  ahead: number
  behind: number
  entries: GitStatusEntry[]
}
