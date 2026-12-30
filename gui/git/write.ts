import type { GitExecutor } from "./executor"

export class GitCommandError extends Error {
  args: string[]
  stderr: string
  code: number

  constructor(args: string[], stderr: string, code: number) {
    super(`git ${args.join(" ")} failed (${code}): ${stderr}`)
    this.name = "GitCommandError"
    this.args = args
    this.stderr = stderr
    this.code = code
  }
}

async function run(exec: GitExecutor, cwd: string, args: string[]): Promise<void> {
  const result = await exec(args, cwd)
  if (result.code !== 0) throw new GitCommandError(args, result.stderr, result.code)
}

export function stage(exec: GitExecutor, cwd: string, paths: string[]): Promise<void> {
  return run(exec, cwd, ["add", "--", ...paths])
}

export function unstage(exec: GitExecutor, cwd: string, paths: string[]): Promise<void> {
  return run(exec, cwd, ["restore", "--staged", "--", ...paths])
}

export function stageAll(exec: GitExecutor, cwd: string): Promise<void> {
  return run(exec, cwd, ["add", "-A"])
}

/** Unstages everything. A mixed reset leaves the working tree alone. */
export function unstageAll(exec: GitExecutor, cwd: string): Promise<void> {
  return run(exec, cwd, ["reset", "--mixed"])
}

export function commit(exec: GitExecutor, cwd: string, message: string): Promise<void> {
  return run(exec, cwd, ["commit", "-m", message])
}

export function push(exec: GitExecutor, cwd: string, opts?: { force?: boolean }): Promise<void> {
  return run(exec, cwd, opts?.force ? ["push", "--force-with-lease"] : ["push"])
}

export function pull(exec: GitExecutor, cwd: string): Promise<void> {
  return run(exec, cwd, ["pull"])
}

export function checkout(exec: GitExecutor, cwd: string, ref: string): Promise<void> {
  return run(exec, cwd, ["checkout", ref])
}

export function createBranch(exec: GitExecutor, cwd: string, name: string, from?: string): Promise<void> {
  return run(exec, cwd, from === undefined ? ["branch", name] : ["branch", name, from])
}

export function deleteBranch(exec: GitExecutor, cwd: string, name: string, force = false): Promise<void> {
  return run(exec, cwd, ["branch", force ? "-D" : "-d", name])
}

export function cherryPick(exec: GitExecutor, cwd: string, hash: string): Promise<void> {
  return run(exec, cwd, ["cherry-pick", hash])
}

export function revert(exec: GitExecutor, cwd: string, hash: string): Promise<void> {
  return run(exec, cwd, ["revert", "--no-edit", hash])
}

export type ResetMode = "soft" | "mixed" | "hard"

export function resetTo(exec: GitExecutor, cwd: string, hash: string, mode: ResetMode): Promise<void> {
  return run(exec, cwd, ["reset", `--${mode}`, hash])
}

export function createBranchAt(exec: GitExecutor, cwd: string, name: string, hash: string): Promise<void> {
  return run(exec, cwd, ["branch", name, hash])
}
