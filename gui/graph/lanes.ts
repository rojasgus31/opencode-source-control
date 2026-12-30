import type { GitCommit } from "../types"

export interface Lane {
  hash: string
  column: number
  colorIndex: number
  parentConnections: Array<{ parentHash: string; column: number }>
}

interface Slot {
  waitingFor: string
  colorIndex: number
}

export function assignLanes(commits: GitCommit[], paletteSize: number): Lane[] {
  const slots: Array<Slot | null> = []
  let colorCounter = 0
  const lanes: Lane[] = []

  function openSlot(waitingFor: string): number {
    // The lowest colour no open lane is using. A plain counter wrapped at the
    // palette size and handed a long-lived lane (main) the same colour as a
    // lane opened much later, so two live branches drew identically.
    const inUse = new Set(slots.filter((s) => s !== null).map((s) => (s as Slot).colorIndex))
    let colorIndex = -1
    for (let i = 0; i < paletteSize; i++) {
      if (!inUse.has(i)) {
        colorIndex = i
        break
      }
    }
    // Every colour is live: fall back to cycling, so neighbours still differ.
    if (colorIndex === -1) colorIndex = colorCounter % paletteSize
    colorCounter += 1
    const free = slots.findIndex((s) => s === null)
    const slot: Slot = { waitingFor, colorIndex }
    if (free === -1) {
      slots.push(slot)
      return slots.length - 1
    }
    slots[free] = slot
    return free
  }

  for (const commit of commits) {
    let column = slots.findIndex((s) => s !== null && s.waitingFor === commit.hash)
    if (column === -1) column = openSlot(commit.hash)
    const slot = slots[column] as Slot
    const colorIndex = slot.colorIndex

    const parentConnections: Lane["parentConnections"] = []

    if (commit.parentHashes.length === 0) {
      slots[column] = null
    } else {
      slot.waitingFor = commit.parentHashes[0]
      parentConnections.push({ parentHash: commit.parentHashes[0], column })
      for (let i = 1; i < commit.parentHashes.length; i++) {
        const parentHash = commit.parentHashes[i]
        const parentColumn = openSlot(parentHash)
        parentConnections.push({ parentHash, column: parentColumn })
      }
    }

    // Any other slot already waiting for this commit converges here too.
    for (let i = 0; i < slots.length; i++) {
      if (i === column) continue
      if (slots[i] !== null && slots[i]!.waitingFor === commit.hash) slots[i] = null
    }

    lanes.push({ hash: commit.hash, column, colorIndex, parentConnections })
  }

  return lanes
}
