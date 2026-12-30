import { describe, expect, test } from "bun:test"
import { stageAll, unstageAll } from "./write"
import type { GitExecutor } from "./executor"

function recorder(code = 0) {
  const calls: Array<{ args: string[]; cwd: string }> = []
  const exec: GitExecutor = async (args, cwd) => {
    calls.push({ args, cwd })
    return { stdout: "", stderr: code === 0 ? "" : "boom", code }
  }
  return { calls, exec }
}

describe("stageAll", () => {
  test("stages every change, untracked files included", async () => {
    const { calls, exec } = recorder()
    await stageAll(exec, "/repo")
    expect(calls[0]).toEqual({ args: ["add", "-A"], cwd: "/repo" })
  })
})

describe("unstageAll", () => {
  test("unstages everything without touching the working tree", async () => {
    const { calls, exec } = recorder()
    await unstageAll(exec, "/repo")
    expect(calls[0]).toEqual({ args: ["reset", "--mixed"], cwd: "/repo" })
  })
})
