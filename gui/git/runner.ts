export interface CommandResult {
  stdout: string
  stderr: string
  code: number
}

/** Runs any program, not only git: `gh` resolves avatars git cannot. */
export type CommandRunner = (program: string, args: string[], cwd: string) => Promise<CommandResult>
