import { describe, expect, test } from "bun:test"
import { buildGraphShapes, GRAPH_GEOMETRY } from "./shapes"
import type { Lane } from "./lanes"

const GEO = GRAPH_GEOMETRY

function lane(hash: string, column: number, colorIndex: number, parents: Array<[string, number]>): Lane {
  return {
    hash,
    column,
    colorIndex,
    parentConnections: parents.map(([parentHash, col]) => ({ parentHash, column: col })),
  }
}

describe("buildGraphShapes", () => {
  test("no lanes produces no shapes", () => {
    expect(buildGraphShapes([], {}, ["x"])).toEqual([])
  })

  test("a commit draws one circle at its lane centre", () => {
    const shapes = buildGraphShapes([lane("c1", 0, 0, [])], { c1: 0 }, ["accent"])
    const circles = shapes.filter((s) => s.kind === "circle")

    expect(circles).toHaveLength(1)
    expect(circles[0].center).toEqual([GEO.laneWidth / 2, GEO.rowHeight / 2])
    expect(circles[0].fill).toBe("accent")
  })

  test("a parent in the same column draws a straight line, not a curve", () => {
    const lanes = [lane("c2", 0, 0, [["c1", 0]]), lane("c1", 0, 0, [])]
    const shapes = buildGraphShapes(lanes, { c2: 0, c1: 1 }, ["accent"])

    const lines = shapes.filter((s) => s.kind === "line")
    expect(lines).toHaveLength(1)
    expect(shapes.filter((s) => s.kind === "path")).toHaveLength(0)
    expect(lines[0].from).toEqual([GEO.laneWidth / 2, GEO.rowHeight / 2])
    expect(lines[0].to).toEqual([GEO.laneWidth / 2, GEO.rowHeight + GEO.rowHeight / 2])
  })

  test("a parent in another column draws one square turn, with no curve in it", () => {
    const lanes = [lane("m", 0, 0, [["p", 1]])]
    const shapes = buildGraphShapes(lanes, { m: 0, p: 1 }, ["accent"])

    const paths = shapes.filter((s) => s.kind === "path")
    expect(paths).toHaveLength(1)

    const x1 = GEO.laneWidth / 2
    const y1 = GEO.rowHeight / 2
    const x2 = GEO.laneWidth + GEO.laneWidth / 2
    const y2 = GEO.rowHeight + GEO.rowHeight / 2
    const turn = y1 + GEO.rowHeight / 2
    expect(paths[0].d).toBe(`M${x1},${y1} L${x1},${turn} L${x2},${turn} L${x2},${y2}`)
  })

  test("a parent several rows down connects to that row, not merely the next one", () => {
    const lanes = [lane("merge", 0, 0, [["old", 0]])]
    const shapes = buildGraphShapes(lanes, { merge: 0, old: 4 }, ["accent"])

    const lines = shapes.filter((s) => s.kind === "line")
    expect(lines[0].to).toEqual([GEO.laneWidth / 2, 4 * GEO.rowHeight + GEO.rowHeight / 2])
  })

  test("a parent outside the loaded history runs the line off the bottom edge", () => {
    const lanes = [lane("c1", 0, 0, [["truncated", 0]])]
    const shapes = buildGraphShapes(lanes, { c1: 0 }, ["accent"])

    const lines = shapes.filter((s) => s.kind === "line")
    expect(lines[0].to).toEqual([GEO.laneWidth / 2, GEO.rowHeight])
  })

  test("colours cycle through the supplied palette by colorIndex", () => {
    const lanes = [lane("a", 0, 0, []), lane("b", 1, 1, []), lane("c", 2, 2, [])]
    const shapes = buildGraphShapes(lanes, { a: 0, b: 1, c: 2 }, ["one", "two"])

    expect(shapes.filter((s) => s.kind === "circle").map((s) => s.fill)).toEqual(["one", "two", "one"])
  })

  test("lines are drawn before vertices so dots sit on top", () => {
    const lanes = [lane("c2", 0, 0, [["c1", 0]]), lane("c1", 0, 0, [])]
    const shapes = buildGraphShapes(lanes, { c2: 0, c1: 1 }, ["accent"])

    expect(shapes[0].kind).toBe("line")
    expect(shapes[shapes.length - 1].kind).toBe("circle")
  })
})
