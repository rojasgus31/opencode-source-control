import { describe, expect, test } from "bun:test"
import { buildGraphShapes, GRAPH_GEOMETRY } from "./shapes"
import type { Lane } from "./lanes"

const H = GRAPH_GEOMETRY.rowHeight
const X = GRAPH_GEOMETRY.laneWidth / 2

function lane(hash: string, column: number, parents: Array<[string, number]>): Lane {
  return {
    hash,
    column,
    colorIndex: 0,
    parentConnections: parents.map(([parentHash, col]) => ({ parentHash, column: col })),
  }
}

const THREE = [lane("a", 0, [["b", 0]]), lane("b", 0, [["c", 0]]), lane("c", 0, [])]
const INDEX = { a: 0, b: 1, c: 2 }

describe("buildGraphShapes expandRow", () => {
  test("rows above the expanded row do not move", () => {
    const shapes = buildGraphShapes(THREE, INDEX, ["accent"], { expandRow: 1, expandHeight: 100 })
    const circles = shapes.filter((s) => s.kind === "circle")
    expect(circles[0].center).toEqual([X, H / 2])
  })

  test("the expanded row itself does not move: the panel opens beneath it", () => {
    const shapes = buildGraphShapes(THREE, INDEX, ["accent"], { expandRow: 1, expandHeight: 100 })
    const circles = shapes.filter((s) => s.kind === "circle")
    expect(circles[1].center).toEqual([X, H + H / 2])
  })

  test("every row after the expanded one shifts down by the panel's height", () => {
    const shapes = buildGraphShapes(THREE, INDEX, ["accent"], { expandRow: 1, expandHeight: 100 })
    const circles = shapes.filter((s) => s.kind === "circle")
    expect(circles[2].center).toEqual([X, 2 * H + H / 2 + 100])
  })

  test("an edge crossing the expansion stretches over it instead of detaching", () => {
    const shapes = buildGraphShapes(THREE, INDEX, ["accent"], { expandRow: 1, expandHeight: 100 })
    const lines = shapes.filter((s) => s.kind === "line")
    const crossing = lines.find((l) => l.from![1] === H + H / 2)!
    expect(crossing.to).toEqual([X, 2 * H + H / 2 + 100])
  })

  test("without an expanded row nothing shifts", () => {
    const shapes = buildGraphShapes(THREE, INDEX, ["accent"])
    const circles = shapes.filter((s) => s.kind === "circle")
    expect(circles[2].center).toEqual([X, 2 * H + H / 2])
  })

  test("expanding the last row shifts nothing, since no row follows it", () => {
    const shapes = buildGraphShapes(THREE, INDEX, ["accent"], { expandRow: 2, expandHeight: 100 })
    const circles = shapes.filter((s) => s.kind === "circle")
    expect(circles.map((c) => c.center![1])).toEqual([H / 2, H + H / 2, 2 * H + H / 2])
  })
})
