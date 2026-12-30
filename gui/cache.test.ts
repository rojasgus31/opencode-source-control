import { describe, expect, test } from "bun:test"
import { EMPTY_REPO_CACHE, getRepoCache, setRepoCache } from "./cache"
import type { RepoCache } from "./cache"

function sampleCache(branch: string): RepoCache {
  return {
    status: { branch, detached: false, ahead: 1, behind: 0, entries: [] },
    commits: [],
    branches: [],
    updatedAt: 123,
  }
}

describe("getRepoCache", () => {
  test("returns the empty cache for a directory never written", () => {
    expect(getRepoCache({}, "/repo-a")).toEqual(EMPTY_REPO_CACHE)
  })
})

describe("setRepoCache", () => {
  test("writing one directory's cache does not affect another directory's cache", () => {
    let byDirectory = setRepoCache({}, "/repo-a", sampleCache("main"))
    byDirectory = setRepoCache(byDirectory, "/repo-b", sampleCache("develop"))

    expect(getRepoCache(byDirectory, "/repo-a").status.branch).toBe("main")
    expect(getRepoCache(byDirectory, "/repo-b").status.branch).toBe("develop")
  })

  test("writing a directory again replaces only that directory's entry", () => {
    let byDirectory = setRepoCache({}, "/repo-a", sampleCache("main"))
    byDirectory = setRepoCache(byDirectory, "/repo-b", sampleCache("develop"))
    byDirectory = setRepoCache(byDirectory, "/repo-a", sampleCache("main-updated"))

    expect(getRepoCache(byDirectory, "/repo-a").status.branch).toBe("main-updated")
    expect(getRepoCache(byDirectory, "/repo-b").status.branch).toBe("develop")
  })
})
