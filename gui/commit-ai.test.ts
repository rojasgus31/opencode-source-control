import { describe, expect, test } from "bun:test"
import { parseRunText, parseGenerated, commitPrompt, runArgs, DIFF_LIMIT } from "./commit-ai"

describe("parseRunText", () => {
  const line = (type: string, text?: string) =>
    JSON.stringify({ type, part: text === undefined ? { type } : { type: "text", text } })

  test("the text parts are the answer, joined in the order they arrived", () => {
    const out = [line("step_start"), line("text", "feat: a thing"), line("text", "\n\nBecause."), line("step_finish")]
    expect(parseRunText(out.join("\n"))).toBe("feat: a thing\n\nBecause.")
  })

  test("a line that is not JSON is skipped rather than throwing", () => {
    expect(parseRunText(`not json\n${line("text", "ok")}`)).toBe("ok")
  })

  test("a run that said nothing gives nothing", () => {
    expect(parseRunText(`${line("step_start")}\n${line("step_finish")}`)).toBe("")
  })

  test("empty output is empty", () => {
    expect(parseRunText("")).toBe("")
  })

  test("tool parts are not text and are left out", () => {
    const tool = JSON.stringify({ type: "tool", part: { type: "tool", text: "ls -la" } })
    expect(parseRunText(`${tool}\n${line("text", "real")}`)).toBe("real")
  })
})

describe("parseGenerated", () => {
  test("the first line is the title, the rest the description", () => {
    expect(parseGenerated("fix: the thing\n\nBecause it broke.")).toEqual({
      title: "fix: the thing",
      description: "Because it broke.",
    })
  })

  test("a title alone leaves no description", () => {
    expect(parseGenerated("fix: the thing")).toEqual({ title: "fix: the thing", description: "" })
  })

  test("a fenced block is unwrapped: a model asked for text often sends code", () => {
    expect(parseGenerated("```\nfix: the thing\n\nBecause.\n```")).toEqual({
      title: "fix: the thing",
      description: "Because.",
    })
  })

  test("a fence naming a language is unwrapped too", () => {
    expect(parseGenerated("```text\nfix: it\n```").title).toBe("fix: it")
  })

  test("a label the model added to its own answer is dropped", () => {
    expect(parseGenerated("Title: fix: the thing\n\nDescription: Because.")).toEqual({
      title: "fix: the thing",
      description: "Because.",
    })
  })

  test("surrounding prose lines before the subject do not become the subject", () => {
    expect(parseGenerated("\n\n  fix: the thing  \n\nBecause.").title).toBe("fix: the thing")
  })

  test("the description keeps its own paragraphs and lists", () => {
    const text = "feat: x\n\nOne reason.\n\n- a point\n- another"
    expect(parseGenerated(text).description).toBe("One reason.\n\n- a point\n- another")
  })

  test("nothing in gives nothing out, rather than a commit titled undefined", () => {
    expect(parseGenerated("")).toEqual({ title: "", description: "" })
    expect(parseGenerated("   \n  ")).toEqual({ title: "", description: "" })
  })

  test("a quoted subject loses its quotes", () => {
    expect(parseGenerated('"fix: the thing"').title).toBe("fix: the thing")
  })
})

describe("commitPrompt", () => {
  test("carries the diff and the branch the commit lands on", () => {
    const prompt = commitPrompt("diff --git a/a b/a\n+x", "feat/thing")
    expect(prompt).toContain("diff --git a/a b/a")
    expect(prompt).toContain("feat/thing")
  })

  test("a diff longer than the limit is cut, and says it was", () => {
    const huge = "x".repeat(DIFF_LIMIT + 500)
    const prompt = commitPrompt(huge, "main")
    expect(prompt.length).toBeLessThan(DIFF_LIMIT + 2000)
    expect(prompt).toContain("truncated")
  })

  test("asks for the shape the dialog expects: one subject line, then a body", () => {
    const prompt = commitPrompt("d", "main")
    expect(prompt).toContain("first line")
    expect(prompt).toContain("blank line")
  })
})

describe("runArgs", () => {
  test("runs archived, as a scripted run should, and asks for JSON back", () => {
    const args = runArgs("the prompt", {})
    expect(args).toContain("--archived")
    expect(args).toContain("--format")
    expect(args).toContain("json")
    expect(args[args.length - 1]).toBe("the prompt")
  })

  test("with no model configured it uses whichever the app is set to", () => {
    expect(runArgs("p", {}).join(" ")).not.toContain("--model")
  })

  test("a configured model and agent are passed through", () => {
    const args = runArgs("p", { model: "anthropic/claude-haiku-5-5", agent: "build" }).join(" ")
    expect(args).toContain("--model anthropic/claude-haiku-5-5")
    expect(args).toContain("--agent build")
  })

  test("the prompt stays one argument, however many spaces or quotes it holds", () => {
    const args = runArgs('a "quoted" prompt\nwith lines', {})
    expect(args[args.length - 1]).toBe('a "quoted" prompt\nwith lines')
  })
})
