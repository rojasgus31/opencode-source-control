import { parseRefs } from "../refs"
import type { GitRef } from "../refs"
import type { Lane } from "./lanes"
import type { GitCommit } from "../types"

export interface LaneLabel {
  column: number
  colorIndex: number
  /** The branch whose tip sits highest on this lane. */
  name: string
  /** That branch is the checked-out one. */
  current: boolean
}

/** A branch beats a remote-tracking branch; a tag never names a lane. */
function bestRef(refs: GitRef[]): GitRef | undefined {
  return (
    refs.find((ref) => ref.kind === "branch") ??
    refs.find((ref) => ref.kind === "remote")
  )
}

/**
 * Names each lane after the branch at its tip, so a colour in the graph can
 * be read back to a branch. The log runs newest first, so the first ref met
 * on a column is that lane's tip.
 */
export function labelLanes(rows: GitCommit[], lanes: Lane[]): LaneLabel[] {
  const byColumn = new Map<number, LaneLabel>()

  rows.forEach((commit, index) => {
    const lane = lanes[index]
    if (lane === undefined || byColumn.has(lane.column)) return

    const ref = bestRef(parseRefs(commit.refs))
    if (ref === undefined) return

    byColumn.set(lane.column, {
      column: lane.column,
      colorIndex: lane.colorIndex,
      name: ref.name,
      current: ref.active,
    })
  })

  return [...byColumn.values()].sort((a, b) => a.column - b.column)
}
