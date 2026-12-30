import { describe, expect, test } from "bun:test"
import {
  stage,
  unstage,
  commit,
  push,
  pull,
  checkout,
  createBranch,
  deleteBranch,
  GitCommandError,
} from "./write"
import type { GitExecutor } from "./executor"

function recorder(code = 0) {
  const calls: Array<{ args: string[]; cwd: string }> = []
  const exec: GitExecutor = async (args, cwd) => {
    calls.push({ args, cwd })
    return { stdout: "", stderr: code === 0 ? "" : "boom", code }
  }
  return { calls, exec }
}

describe("git write actions - argv", () => {
  test("stage sends git add with the given paths", async () => {
    const { calls, exec } = recorder()
    await stage(exec, "/repo", ["a.ts", "b.ts"])
    expect(calls[0]).toEqual({ args: ["add", "--", "a.ts", "b.ts"], cwd: "/repo" })
  })

  test("unstage sends git restore --staged with the given paths", async () => {
    const { calls, exec } = recorder()
    await unstage(exec, "/repo", ["a.ts"])
    expect(calls[0]).toEqual({ args: ["restore", "--staged", "--", "a.ts"], cwd: "/repo" })
  })

  test("commit sends git commit -m with the message", async () => {
    const { calls, exec } = recorder()
    await commit(exec, "/repo", "fix: thing")
    expect(calls[0]).toEqual({ args: ["commit", "-m", "fix: thing"], cwd: "/repo" })
  })

  test("push without force sends plain git push", async () => {
    const { calls, exec } = recorder()
    await push(exec, "/repo")
    expect(calls[0]).toEqual({ args: ["push"], cwd: "/repo" })
  })

  test("push with force sends --force-with-lease", async () => {
    const { calls, exec } = recorder()
    await push(exec, "/repo", { force: true })
    expect(calls[0]).toEqual({ args: ["push", "--force-with-lease"], cwd: "/repo" })
  })

  test("pull sends plain git pull", async () => {
    const { calls, exec } = recorder()
    await pull(exec, "/repo")
    expect(calls[0]).toEqual({ args: ["pull"], cwd: "/repo" })
  })

  test("checkout sends git checkout with the ref", async () => {
    const { calls, exec } = recorder()
    await checkout(exec, "/repo", "feature")
    expect(calls[0]).toEqual({ args: ["checkout", "feature"], cwd: "/repo" })
  })

  test("createBranch without a start point sends git branch <name>", async () => {
    const { calls, exec } = recorder()
    await createBranch(exec, "/repo", "feature")
    expect(calls[0]).toEqual({ args: ["branch", "feature"], cwd: "/repo" })
  })

  test("createBranch with a start point sends git branch <name> <from>", async () => {
    const { calls, exec } = recorder()
    await createBranch(exec, "/repo", "feature", "main")
    expect(calls[0]).toEqual({ args: ["branch", "feature", "main"], cwd: "/repo" })
  })

  test("deleteBranch without force sends git branch -d", async () => {
    const { calls, exec } = recorder()
    await deleteBranch(exec, "/repo", "feature", false)
    expect(calls[0]).toEqual({ args: ["branch", "-d", "feature"], cwd: "/repo" })
  })

  test("deleteBranch with force sends git branch -D", async () => {
    const { calls, exec } = recorder()
    await deleteBranch(exec, "/repo", "feature", true)
    expect(calls[0]).toEqual({ args: ["branch", "-D", "feature"], cwd: "/repo" })
  })
})

describe("git write actions - errors", () => {
  const cases: Array<[string, (exec: GitExecutor) => Promise<void>, string[]]> = [
    ["stage", (exec) => stage(exec, "/repo", ["a.ts"]), ["add", "--", "a.ts"]],
    ["unstage", (exec) => unstage(exec, "/repo", ["a.ts"]), ["restore", "--staged", "--", "a.ts"]],
    ["commit", (exec) => commit(exec, "/repo", "m"), ["commit", "-m", "m"]],
    ["push", (exec) => push(exec, "/repo"), ["push"]],
    ["pull", (exec) => pull(exec, "/repo"), ["pull"]],
    ["checkout", (exec) => checkout(exec, "/repo", "x"), ["checkout", "x"]],
    ["createBranch", (exec) => createBranch(exec, "/repo", "x"), ["branch", "x"]],
    ["deleteBranch", (exec) => deleteBranch(exec, "/repo", "x", false), ["branch", "-d", "x"]],
  ]

  for (const [name, call, expectedArgs] of cases) {
    test(`${name} throws GitCommandError when exec reports a non-zero exit code`, async () => {
      const { exec } = recorder(1)
      await expect(call(exec)).rejects.toThrow(GitCommandError)
      try {
        await call(exec)
      } catch (err) {
        expect(err).toBeInstanceOf(GitCommandError)
        expect((err as GitCommandError).args).toEqual(expectedArgs)
        expect((err as GitCommandError).code).toBe(1)
        expect((err as GitCommandError).stderr).toBe("boom")
      }
    })
  }
})
