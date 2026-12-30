export interface GitExecResult {
  stdout: string
  stderr: string
  code: number
}

export type GitExecutor = (args: string[], cwd: string) => Promise<GitExecResult>
