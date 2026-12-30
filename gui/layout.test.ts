import { describe, expect, test } from "bun:test"
import { layoutFor } from "./layout"

describe("layoutFor", () => {
  test("a wide pane shows every column with the actions beside the history", () => {
    const l = layoutFor(1200)
    expect(l.showAuthor).toBe(true)
    expect(l.showAuthorName).toBe(true)
    expect(l.showDate).toBe(true)
    expect(l.stacked).toBe(false)
  })

  test("a medium pane keeps the author as a face, dropping only the name", () => {
    const l = layoutFor(700)
    expect(l.showAuthor).toBe(true)
    expect(l.showAuthorName).toBe(false)
    expect(l.showDate).toBe(true)
  })

  test("the author column is only as wide as what it shows", () => {
    expect(layoutFor(1200).authorWidth).toBeGreaterThan(layoutFor(700).authorWidth)
  })

  test("a narrow pane keeps the message and who wrote it, and drops the date", () => {
    const l = layoutFor(460)
    expect(l.showAuthor).toBe(true)
    expect(l.showDate).toBe(false)
  })

  test("a very narrow pane keeps the message alone, so it stays readable", () => {
    const l = layoutFor(300)
    expect(l.showAuthor).toBe(false)
    expect(l.showDate).toBe(false)
  })

  test("below the side-by-side threshold the actions stack under the history", () => {
    expect(layoutFor(600).stacked).toBe(true)
    expect(layoutFor(900).stacked).toBe(false)
  })

  test("the actions column never takes more than half a narrow pane", () => {
    expect(layoutFor(900).sidebarWidth).toBeLessThanOrEqual(450)
    expect(layoutFor(1600).sidebarWidth).toBe(320)
  })

  test("a zero or unknown width falls back to the narrowest safe layout rather than throwing", () => {
    const l = layoutFor(0)
    expect(l.stacked).toBe(true)
    expect(l.showAuthor).toBe(false)
  })

  test("refs move into the message column when there is no room for their own", () => {
    expect(layoutFor(300).inlineRefs).toBe(true)
    expect(layoutFor(1200).inlineRefs).toBe(true)
  })
})
