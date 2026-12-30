import type { GitExecutor } from "./executor"
import type { CommandRunner } from "./runner"

interface ProcessService {
  RunAsync(spec: { program: string; args: string[]; cwd: string }): Promise<{
    ok: boolean
    code?: number
    stdout: string
    stderr: string
  }>
}

interface ServiceHost {
  GetService(name: "Process"): ProcessService
}

export function createRunner(ctx: ServiceHost): CommandRunner {
  const Process = ctx.GetService("Process")
  return async (program, args, cwd) => {
    const result = await Process.RunAsync({ program, args, cwd })
    return { stdout: result.stdout, stderr: result.stderr, code: result.code ?? (result.ok ? 0 : 1) }
  }
}

export function createHostExecutor(ctx: ServiceHost): GitExecutor {
  const run = createRunner(ctx)
  return (args, cwd) => run("git", args, cwd)
}
