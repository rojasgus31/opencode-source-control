import { describe, expect, test } from "bun:test"
import { cherryPick, revert, resetTo, createBranchAt, GitCommandError } from "./write"
import type { GitExecutor } from "./executor"

function recorder(code = 0) {
  const calls: Array<{ args: string[]; cwd: string }> = []
  const exec: GitExecutor = async (args, cwd) => {
    calls.push({ args, cwd })
    return { stdout: "", stderr: code === 0 ? "" : "boom", code }
  }
  return { calls, exec }
}

describe("cherryPick", () => {
  test("sends git cherry-pick with the hash", async () => {
    const { calls, exec } = recorder()
    await cherryPick(exec, "/repo", "abc1234")
    expect(calls[0]).toEqual({ args: ["cherry-pick", "abc1234"], cwd: "/repo" })
  })

  test("a failure raises GitCommandError carrying stderr", async () => {
    const { exec } = recorder(1)
    await expect(cherryPick(exec, "/repo", "abc1234")).rejects.toBeInstanceOf(GitCommandError)
  })
})

describe("revert", () => {
  test("sends git revert --no-edit so it does not block on an editor", async () => {
    const { calls, exec } = recorder()
    await revert(exec, "/repo", "abc1234")
    expect(calls[0]).toEqual({ args: ["revert", "--no-edit", "abc1234"], cwd: "/repo" })
  })
})

describe("resetTo", () => {
  test("a mixed reset is the default", async () => {
    const { calls, exec } = recorder()
    await resetTo(exec, "/repo", "abc1234", "mixed")
    expect(calls[0]).toEqual({ args: ["reset", "--mixed", "abc1234"], cwd: "/repo" })
  })

  test("a soft reset keeps the index", async () => {
    const { calls, exec } = recorder()
    await resetTo(exec, "/repo", "abc1234", "soft")
    expect(calls[0]).toEqual({ args: ["reset", "--soft", "abc1234"], cwd: "/repo" })
  })

  test("a hard reset discards the working tree", async () => {
    const { calls, exec } = recorder()
    await resetTo(exec, "/repo", "abc1234", "hard")
    expect(calls[0]).toEqual({ args: ["reset", "--hard", "abc1234"], cwd: "/repo" })
  })
})

describe("createBranchAt", () => {
  test("sends git branch with the name and the commit it starts at", async () => {
    const { calls, exec } = recorder()
    await createBranchAt(exec, "/repo", "feature/x", "abc1234")
    expect(calls[0]).toEqual({ args: ["branch", "feature/x", "abc1234"], cwd: "/repo" })
  })
})
