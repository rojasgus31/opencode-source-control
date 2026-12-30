import type { GitExecutor } from "./executor"
import { parseNumstat } from "./diffstat"
import type { FileDiffStat } from "./diffstat"

/** Past this a diff is no longer something anyone reads in a panel. */
export const PATCH_LIMIT_BYTES = 512 * 1024

/** Cuts an oversized patch at a line boundary: half a line is not a diff. */
export function truncatePatch(patch: string): string {
  if (patch.length <= PATCH_LIMIT_BYTES) return patch

  const cut = patch.lastIndexOf("\n", PATCH_LIMIT_BYTES)
  const kept = patch.slice(0, cut === -1 ? PATCH_LIMIT_BYTES : cut + 1)
  return `${kept}\n# diff truncated: this commit is too large to show in full\n`
}

async function patchFrom(exec: GitExecutor, cwd: string, args: string[]): Promise<string> {
  try {
    const result = await exec(args, cwd)
    return result.code === 0 ? truncatePatch(result.stdout) : ""
  } catch {
    return ""
  }
}

/**
 * The files a commit touched and by how many lines — the counts only, never
 * the lines themselves. Opening a commit of two hundred files costs one small
 * read; the lines are fetched per file, when a file is opened.
 */
export async function getCommitFileList(
  exec: GitExecutor,
  cwd: string,
  hash: string,
): Promise<FileDiffStat[]> {
  try {
    const result = await exec(["show", "--raw", "--numstat", "--format=", "--no-color", "-M", hash], cwd)
    return result.code === 0 ? parseRawNumstat(result.stdout) : []
  } catch {
    return []
  }
}

/**
 * `--raw --numstat` prints both sections for one read: the raw lines carry
 * each file's status letter and its real path, the numstat lines its counts.
 * They list the same files in the same order, so counts pair up by position —
 * which a rename needs, since the two sections spell its path differently.
 */
export function parseRawNumstat(stdout: string): FileDiffStat[] {
  const raw: Array<{ path: string; status: string }> = []
  const counts: string[] = []

  for (const line of stdout.split("\n")) {
    if (line.length === 0) continue
    if (!line.startsWith(":")) {
      counts.push(line)
      continue
    }
    const fields = line.split("\t")
    // `:mode mode sha sha STATUS` — a rename or copy scores it (R100) and
    // names both paths; the file is at the new one now.
    const status = fields[0].slice(fields[0].lastIndexOf(" ") + 1)[0]
    raw.push({ path: fields[fields.length - 1], status })
  }

  const parsed = parseNumstat(counts.join("\n"))
  const byPath = new Map(parsed.map((count) => [count.path, count]))

  // Each file takes the counts that name it. What is left over goes, in
  // order, to the files that found none — which is how a rename is paired,
  // since the two sections spell its path differently.
  const matched = new Array<FileDiffStat | undefined>(raw.length)
  const claimed = new Set<FileDiffStat>()
  raw.forEach((entry, index) => {
    const exact = byPath.get(entry.path)
    if (exact !== undefined) {
      matched[index] = exact
      claimed.add(exact)
    }
  })
  const spare = parsed.filter((count) => !claimed.has(count))
  raw.forEach((_, index) => {
    if (matched[index] === undefined) matched[index] = spare.shift()
  })

  return raw.map((entry, index) => {
    const count = matched[index]
    return {
      path: entry.path,
      status: entry.status,
      added: Number.isFinite(count?.added) ? (count as FileDiffStat).added : 0,
      removed: Number.isFinite(count?.removed) ? (count as FileDiffStat).removed : 0,
      binary: count?.binary ?? false,
    }
  })
}

/** One file's lines out of a commit. `--` keeps a path from reading as a flag. */
export function getCommitFilePatch(
  exec: GitExecutor,
  cwd: string,
  hash: string,
  path: string,
): Promise<string> {
  return patchFrom(exec, cwd, ["show", "--patch", "--format=", "--no-color", "-M", hash, "--", path])
}

/** One file's uncommitted lines. */
export function getWorkingFilePatch(exec: GitExecutor, cwd: string, path: string): Promise<string> {
  return patchFrom(exec, cwd, ["diff", "--no-color", "-M", "HEAD", "--", path])
}

/** Lines of a patch's preamble that say nothing a file's own row does not. */
const PREAMBLE = /^(diff --git |index |--- |\+\+\+ |old mode |new mode |similarity index |dissimilarity index |new file mode |deleted file mode )/

/**
 * The lines of a patch, without the preamble naming the file again. A patch
 * with no hunk at all — a pure rename, a mode change, a binary file — keeps
 * whatever it does say, so an opened file is never blank.
 */
export function diffHunks(patch: string): string {
  const lines = patch.split("\n")
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"))
  if (firstHunk !== -1) return lines.slice(firstHunk).join("\n").replace(/\n+$/, "")

  return lines
    .filter((line) => line !== "" && !PREAMBLE.test(line))
    .join("\n")
}
