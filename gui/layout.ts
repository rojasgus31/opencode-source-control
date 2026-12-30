export interface PanelLayout {
  /** The actions sit under the history instead of beside it. */
  stacked: boolean
  sidebarWidth: number
  showAuthor: boolean
  /** The author's name beside their face, rather than the face alone. */
  showAuthorName: boolean
  showDate: boolean
  /** Ref pills share the message column, as Git Graph's Description column does. */
  inlineRefs: boolean
  authorWidth: number
  dateWidth: number
}

/**
 * Lays the panel out for the pane's own width, as a container query would.
 * Who wrote a commit outlives its hash here: the hash column is gone, and
 * the author narrows to a face before it drops at all.
 */
export function layoutFor(width: number): PanelLayout {
  const w = Number.isFinite(width) && width > 0 ? width : 0
  const showAuthorName = w >= 900

  return {
    stacked: w < 760,
    sidebarWidth: w >= 1100 ? 320 : Math.max(240, Math.min(320, Math.floor(w / 3))),
    showAuthor: w >= 420,
    showAuthorName,
    showDate: w >= 620,
    inlineRefs: true,
    authorWidth: showAuthorName ? 140 : 24,
    // `14 Dec 18:45` fits in 92; the ISO stamp this replaced never did.
    dateWidth: 92,
  }
}
