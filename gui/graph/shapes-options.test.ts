import { describe, expect, test } from "bun:test"
import { buildGraphShapes, GRAPH_GEOMETRY } from "./shapes"
import type { Lane } from "./lanes"

function lane(hash: string, column: number, colorIndex: number, parents: Array<[string, number]>): Lane {
  return {
    hash,
    column,
    colorIndex,
    parentConnections: parents.map(([parentHash, col]) => ({ parentHash, column: col })),
  }
}

describe("buildGraphShapes rowHeight option", () => {
  test("a taller row height moves the vertex down with it", () => {
    const shapes = buildGraphShapes([lane("a", 0, 0, []), lane("b", 0, 0, [])], { a: 0, b: 1 }, ["accent"], {
      rowHeight: 40,
    })
    const circles = shapes.filter((s) => s.kind === "circle")

    expect(circles[0].center).toEqual([GRAPH_GEOMETRY.laneWidth / 2, 20])
    expect(circles[1].center).toEqual([GRAPH_GEOMETRY.laneWidth / 2, 60])
  })

  test("the square turn sits half a row down, so it scales with the row height", () => {
    const shapes = buildGraphShapes([lane("m", 0, 0, [["p", 1]])], { m: 0, p: 1 }, ["accent"], { rowHeight: 40 })
    const path = shapes.find((s) => s.kind === "path")!

    expect(path.d).toBe(`M9,20 L9,40 L27,40 L27,60`)
  })

  test("omitting the option keeps the default row height", () => {
    const shapes = buildGraphShapes([lane("a", 0, 0, [])], { a: 0 }, ["accent"])
    expect(shapes[0].center).toEqual([GRAPH_GEOMETRY.laneWidth / 2, GRAPH_GEOMETRY.rowHeight / 2])
  })
})

describe("buildGraphShapes greyRow option", () => {
  test("the named row is drawn in the grey colour, not its lane colour", () => {
    const shapes = buildGraphShapes([lane("uncommitted", 0, 0, [["head", 0]]), lane("head", 0, 0, [])], {
      uncommitted: 0,
      head: 1,
    }, ["accent"], { greyRow: 0, greyColor: "text-weaker" })

    const circles = shapes.filter((s) => s.kind === "circle")
    expect(circles[0].fill).toBe("text-weaker")
    expect(circles[1].fill).toBe("accent")
  })

  test("the grey row's own edge is grey too", () => {
    const shapes = buildGraphShapes([lane("uncommitted", 0, 0, [["head", 0]]), lane("head", 0, 0, [])], {
      uncommitted: 0,
      head: 1,
    }, ["accent"], { greyRow: 0, greyColor: "text-weaker" })

    const line = shapes.find((s) => s.kind === "line")!
    expect(line.color).toBe("text-weaker")
  })

  test("without the option every row keeps its lane colour", () => {
    const shapes = buildGraphShapes([lane("a", 0, 0, [])], { a: 0 }, ["accent"])
    expect(shapes[0].fill).toBe("accent")
  })
})
