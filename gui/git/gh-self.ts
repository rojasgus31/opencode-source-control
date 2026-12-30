import type { CommandRunner } from "./runner"
import type { GitExecutor } from "./executor"

export interface GhSelf {
  avatarUrl: string
  login: string
}

export function parseGhSelf(stdout: string): GhSelf | undefined {
  const line = stdout.split("\n").find((l) => l.trim() !== "")
  if (line === undefined) return undefined

  const [avatarUrl, login] = line.split("\t")
  if (!avatarUrl?.startsWith("https://") || !login) return undefined
  return { avatarUrl, login }
}

/** The signed-in GitHub account, when gh is installed and logged in. */
export async function fetchGhSelf(run: CommandRunner, cwd: string): Promise<GhSelf | undefined> {
  try {
    const result = await run("gh", ["api", "user", "--jq", "[.avatar_url, .login] | @tsv"], cwd)
    return result.code === 0 ? parseGhSelf(result.stdout) : undefined
  } catch {
    return undefined
  }
}

/** The address out of `Name <address> timestamp zone`. */
export function parseLocalIdentity(stdout: string): string | undefined {
  // The last pair of brackets: a name may contain brackets of its own.
  const match = stdout.match(/<([^<>]*)>[^<>]*$/)
  const email = match?.[1]?.trim()
  return email === undefined || email === "" ? undefined : email
}

/**
 * The address git *invents* for a commit here, when none is configured — and
 * only then. A fabricated address identifies nobody but the machine, so a
 * commit carrying it was written by whoever is sitting at it.
 *
 * A configured address is a deliberate identity and may be shared or a bot's
 * (`bot@example.com`), so it never stands in for the person signed in.
 */
export async function fabricatedAuthorEmail(exec: GitExecutor, cwd: string): Promise<string | undefined> {
  try {
    const configured = await exec(["config", "--get", "user.email"], cwd)
    if (configured.code === 0 && configured.stdout.trim() !== "") return undefined

    const result = await exec(["var", "GIT_AUTHOR_IDENT"], cwd)
    return result.code === 0 ? parseLocalIdentity(result.stdout) : undefined
  } catch {
    return undefined
  }
}
