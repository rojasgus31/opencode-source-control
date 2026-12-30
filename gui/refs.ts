import type { GitBranch } from "./types"

export type GitRefKind = "head" | "branch" | "remote" | "tag"

/**
 * What to hand `git checkout` for a branch. Checking out `origin/main`
 * directly detaches HEAD; checking out `main` lets git create or reuse the
 * local branch that tracks it.
 */
export function checkoutTarget(branch: GitBranch): string {
  if (!branch.remote) return branch.name
  return branch.name.slice(branch.name.indexOf("/") + 1)
}

export interface GitRef {
  kind: GitRefKind
  name: string
  /** The ref HEAD currently points at: Git Graph draws this one in the lane colour. */
  active: boolean
}

/**
 * Classifies the raw ref strings `git log --format=%D` produces, e.g.
 * `HEAD -> main`, `origin/main`, `tag: v1.0.0`.
 */
export function parseRefs(refs: string[]): GitRef[] {
  const parsed: GitRef[] = []

  for (const raw of refs) {
    const ref = raw.trim()
    if (ref === "") continue

    if (ref.startsWith("HEAD -> ")) {
      parsed.push({ kind: "branch", name: ref.slice("HEAD -> ".length), active: true })
      continue
    }
    if (ref === "HEAD") {
      parsed.push({ kind: "head", name: "HEAD", active: true })
      continue
    }
    if (ref.startsWith("tag: ")) {
      parsed.push({ kind: "tag", name: ref.slice("tag: ".length), active: false })
      continue
    }
    parsed.push({ kind: ref.includes("/") ? "remote" : "branch", name: ref, active: false })
  }

  return parsed
}
