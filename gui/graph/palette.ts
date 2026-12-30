/**
 * Lane colours in the hue order VS Code's Git Graph ships by default
 * (#0085d9 blue, #d9008f magenta, #00d90a green, #d98500 orange,
 *  #a300d9 purple, #ff0000 red, #00d9cc cyan, #ffcc00 yellow),
 * expressed as OpenCode's own categorical theme tokens so the graph
 * follows whatever theme is active instead of hardcoding hex values.
 */
export const LANE_COLORS = [
  "avatar-blue",
  "avatar-pink",
  "avatar-green",
  "avatar-orange",
  "avatar-purple",
  "avatar-red",
  "avatar-cyan",
  "avatar-yellow",
] as const

export type LaneColor = (typeof LANE_COLORS)[number]

export function laneColor(colorIndex: number): LaneColor {
  return LANE_COLORS[colorIndex % LANE_COLORS.length]
}
