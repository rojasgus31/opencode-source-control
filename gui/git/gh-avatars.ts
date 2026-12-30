import type { CommandRunner } from "./runner"

/** The API's own ceiling for one page. */
const PAGE_MAX = 100

/** A sha with no avatar maps to "", which still counts as answered. */
export type AvatarBySha = Record<string, string>

function safeUrl(url: string): string {
  return url.startsWith("https://") ? url : ""
}

export function parseGhAvatars(stdout: string): AvatarBySha {
  const found: AvatarBySha = {}
  for (const line of stdout.split("\n")) {
    if (line.length === 0) continue
    const tab = line.indexOf("\t")
    const sha = tab === -1 ? line : line.slice(0, tab)
    if (sha === "") continue
    found[sha] = tab === -1 ? "" : safeUrl(line.slice(tab + 1))
  }
  return found
}

/**
 * Which commits still need asking about. A commit answered with no avatar
 * counts as answered: otherwise every poll would ask about it again.
 */
export function unresolvedShas(shas: string[], known: AvatarBySha): string[] {
  return shas.filter((sha) => known[sha] === undefined)
}

/**
 * Avatars for the commits of the repo at `cwd`, resolved by GitHub itself
 * from each commit's email. gh fills in `{owner}` and `{repo}` from the
 * directory's remote, so a repo without a GitHub remote simply yields none.
 */
export async function fetchGhAvatars(
  run: CommandRunner,
  cwd: string,
  limit: number,
): Promise<AvatarBySha> {
  const perPage = Math.min(limit, PAGE_MAX)
  try {
    const result = await run(
      "gh",
      [
        "api",
        `repos/{owner}/{repo}/commits?per_page=${perPage}`,
        "--jq",
        '.[] | [.sha, (.author.avatar_url // "")] | @tsv',
      ],
      cwd,
    )
    // No gh, no remote, not a GitHub repo, offline, rate-limited: all fine.
    return result.code === 0 ? parseGhAvatars(result.stdout) : {}
  } catch {
    return {}
  }
}
