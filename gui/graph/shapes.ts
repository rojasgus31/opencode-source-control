import type { Lane } from "./lanes"

export interface CanvasShape {
  kind: "line" | "circle" | "path"
  from?: number[]
  to?: number[]
  center?: number[]
  radius?: number
  d?: string
  color?: string
  fill?: string
  stroke?: string
  width?: number
  strokeWidth?: number
  cap?: string
  join?: string
}

export const GRAPH_GEOMETRY = {
  rowHeight: 26,
  laneWidth: 18,
  vertexRadius: 4,
  lineWidth: 2,
}

export interface GraphShapeOptions {
  /** Row height in points, so the graph can track a denser or taller table. */
  rowHeight?: number
  /** A row drawn in `greyColor` instead of its lane colour, as Git Graph greys uncommitted changes. */
  greyRow?: number
  greyColor?: string
  /**
   * The row whose detail panel is open. Every row *below* it shifts down by
   * `expandHeight`, as Git Graph's `expandY` does, so the lanes keep tracking
   * their rows while the panel is open.
   */
  expandRow?: number
  expandHeight?: number
}

function centre(column: number, row: number, rowHeight: number): [number, number] {
  const { laneWidth } = GRAPH_GEOMETRY
  return [column * laneWidth + laneWidth / 2, row * rowHeight + rowHeight / 2]
}

/**
 * Turns assigned lanes into canvas draw commands, matching Git Graph's
 * rounded style: straight runs stay vertical, a lane change is a cubic
 * bezier whose control points sit 0.8 rows below the start and above the end.
 *
 * `rowIndexByHash` maps a commit hash to its row, so a parent several rows
 * down connects to its real row rather than merely the next one. A parent
 * outside the loaded history runs off the bottom edge.
 */
export function buildGraphShapes(
  lanes: Lane[],
  rowIndexByHash: Record<string, number>,
  palette: readonly string[],
  options: GraphShapeOptions = {},
): CanvasShape[] {
  const { vertexRadius, lineWidth } = GRAPH_GEOMETRY
  const rowHeight = options.rowHeight ?? GRAPH_GEOMETRY.rowHeight
  const edges: CanvasShape[] = []
  const vertices: CanvasShape[] = []

  const expandRow = options.expandRow
  const expandHeight = options.expandHeight ?? 0
  /** Rows below the open panel sit that much further down. */
  const shiftOf = (row: number) => (expandRow !== undefined && row > expandRow ? expandHeight : 0)

  lanes.forEach((lane, row) => {
    const grey = options.greyRow === row && options.greyColor !== undefined
    const color = grey ? (options.greyColor as string) : palette[lane.colorIndex % palette.length]
    const [cx, cy] = centre(lane.column, row, rowHeight)
    const x1 = cx
    const y1 = cy + shiftOf(row)

    for (const connection of lane.parentConnections) {
      const parentRow = rowIndexByHash[connection.parentHash]
      const [x2, y2] =
        parentRow === undefined
          ? [x1, (row + 1) * rowHeight + shiftOf(row)]
          : (() => {
              const [px, py] = centre(connection.column, parentRow, rowHeight)
              return [px, py + shiftOf(parentRow)] as [number, number]
            })()

      if (x1 === x2) {
        edges.push({ kind: "line", from: [x1, y1], to: [x2, y2], color, width: lineWidth })
      } else {
        // Square routing: down its own lane half a row, one right-angle turn
        // across to the parent's column, then straight down into the parent.
        // Turning early keeps the crossing clear of the lanes it passes.
        const turn = y1 + rowHeight / 2
        edges.push({
          kind: "path",
          d: `M${x1},${y1} L${x1},${turn} L${x2},${turn} L${x2},${y2}`,
          stroke: color,
          strokeWidth: lineWidth,
          cap: "butt",
          join: "miter",
        })
      }
    }

    vertices.push({ kind: "circle", center: [x1, y1], radius: vertexRadius, fill: color })
  })

  return [...edges, ...vertices]
}
