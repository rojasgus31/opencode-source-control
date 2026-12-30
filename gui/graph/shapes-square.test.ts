import { describe, expect, test } from "bun:test"
import { buildGraphShapes, GRAPH_GEOMETRY } from "./shapes"
import type { Lane } from "./lanes"

const H = GRAPH_GEOMETRY.rowHeight
const W = GRAPH_GEOMETRY.laneWidth

function lane(hash: string, column: number, parents: Array<[string, number]>): Lane {
  return {
    hash,
    column,
    colorIndex: 0,
    parentConnections: parents.map(([parentHash, col]) => ({ parentHash, column: col })),
  }
}

describe("lane transitions are square, never curved", () => {
  test("a lane change draws no bezier at all", () => {
    const shapes = buildGraphShapes([lane("m", 0, [["p", 1]])], { m: 0, p: 1 }, ["accent"])
    const path = shapes.find((s) => s.kind === "path")!
    expect(path.d).not.toContain("C")
    expect(path.d).not.toContain("Q")
  })

  test("it goes down its own lane, turns square, crosses, then drops into the parent", () => {
    const shapes = buildGraphShapes([lane("m", 0, [["p", 1]])], { m: 0, p: 1 }, ["accent"])
    const path = shapes.find((s) => s.kind === "path")!

    const x1 = W / 2
    const x2 = W + W / 2
    const y1 = H / 2
    const turn = y1 + H / 2
    const y2 = H + H / 2
    expect(path.d).toBe(`M${x1},${y1} L${x1},${turn} L${x2},${turn} L${x2},${y2}`)
  })

  test("the corners are mitred, so they read as right angles rather than rounded ones", () => {
    const shapes = buildGraphShapes([lane("m", 0, [["p", 1]])], { m: 0, p: 1 }, ["accent"])
    const path = shapes.find((s) => s.kind === "path")!
    expect(path.join).toBe("miter")
  })

  test("a parent several rows down still turns once, high up, then runs straight down", () => {
    const shapes = buildGraphShapes([lane("m", 0, [["p", 1]])], { m: 0, p: 4 }, ["accent"])
    const path = shapes.find((s) => s.kind === "path")!

    const turn = H / 2 + H / 2
    const x2 = W + W / 2
    expect(path.d).toBe(`M${W / 2},${H / 2} L${W / 2},${turn} L${x2},${turn} L${x2},${4 * H + H / 2}`)
  })

  test("a lane moving left turns the same way", () => {
    const shapes = buildGraphShapes([lane("m", 2, [["p", 0]])], { m: 0, p: 1 }, ["accent"])
    const path = shapes.find((s) => s.kind === "path")!

    const x1 = 2 * W + W / 2
    const x2 = W / 2
    const turn = H
    expect(path.d).toBe(`M${x1},${H / 2} L${x1},${turn} L${x2},${turn} L${x2},${H + H / 2}`)
  })

  test("a parent in the same column is still one straight line, not a path", () => {
    const shapes = buildGraphShapes([lane("a", 0, [["b", 0]])], { a: 0, b: 1 }, ["accent"])
    expect(shapes.filter((s) => s.kind === "path")).toHaveLength(0)
    expect(shapes.filter((s) => s.kind === "line")).toHaveLength(1)
  })

  test("the turn clears the expansion when a detail panel is open below it", () => {
    const shapes = buildGraphShapes([lane("m", 0, [["p", 1]])], { m: 0, p: 2 }, ["accent"], {
      expandRow: 0,
      expandHeight: 100,
    })
    const path = shapes.find((s) => s.kind === "path")!
    expect(path.d).toContain(`,${2 * H + H / 2 + 100}`)
  })
})
