import ui from "@opencode/ui"
import { createRunner } from "./git/host-executor"
import {
  listPulls,
  viewPull,
  pullPatch,
  filePatchOf,
  reviewArgs,
  type PullRequest,
  type PullDetail,
  type ReviewAction,
} from "./git/gh-pr"
import { diffHunks } from "./git/patch"
import { decisionBadge, checksTone, mergeNote, reviewVerdict, canApprove } from "./pr"
import { formatCommitDate } from "./format"
import { initials, avatarTint } from "./avatar"
import type { FileDiffStat } from "./git/diffstat"

/** Lines of a diff shown before it scrolls. */
const DIFF_LINES = 14
/** How tall the pull request's own description may grow before it scrolls. */
const BODY_HEIGHT = 140

interface Loaded<T> {
  value?: T
  /** Set when gh could not answer at all: no gh, or no GitHub remote. */
  unavailable?: boolean
}

function splitPath(path: string): { dir: string; file: string } {
  const cut = path.lastIndexOf("/")
  return cut === -1 ? { dir: "", file: path } : { dir: path.slice(0, cut + 1), file: path.slice(cut + 1) }
}

/** A GitHub account's face, which is a plain URL off its login. */
function accountAvatar(login: string, size: number) {
  if (login === "")
    return ui.box({ w: size, h: size, radius: size / 2, fill: "surface-3" })

  return ui.image(
    {
      src: `https://github.com/${login}.png?size=${size * 2}`,
      w: size,
      h: size,
      radius: size / 2,
      fit: "cover",
      placeholder: "surface-3",
      help: login,
    },
    // Until it loads, and if it never does, the initials stand in.
    ui.frame({ w: size, h: size, radius: size / 2, fill: avatarTint(login), align: "center", justify: "center" }, [
      ui.text(initials(login), { size: Math.round(size * 0.44), weight: "bold", color: "text-base" }),
    ]),
  )
}

export function registerPullsPanel(ctx: any) {
  const Store = ctx.GetService("Store")
  const Toast = ctx.GetService("Toast")
  const Dialog = ctx.GetService("Dialog")
  const System = ctx.GetService("System")
  const run = createRunner(ctx)

  const pulls = Store.Memory<Record<string, Loaded<PullRequest[]>>>("pulls", {})
  const details = Store.Memory<Record<string, Loaded<PullDetail>>>("pull-details", {})
  const patches = Store.Memory<Record<string, string>>("pull-patches", {})
  /** Which pull request is open, per directory; none means the list. */
  const selected = Store.Memory<Record<string, number | undefined>>("pull-selected", {})
  const openFile = Store.Memory<Record<string, string | undefined>>("pull-open-file", {})
  const working = Store.Memory<boolean>("pull-working", false)

  const reviewEditor = ctx.CreateEditor("")
  const loading = new Set<string>()

  function detailKey(directory: string, number: number) {
    return `${directory}:${number}`
  }

  function loadPulls(directory: string, force = false) {
    const key = `list:${directory}`
    if (loading.has(key)) return
    if (!force && pulls.Get()[directory] !== undefined) return

    loading.add(key)
    void (async () => {
      try {
        const list = await listPulls(run, directory)
        pulls.Set({ ...pulls.Get(), [directory]: list === undefined ? { unavailable: true } : { value: list } })
      } finally {
        loading.delete(key)
      }
    })()
  }

  function loadDetail(directory: string, number: number, force = false) {
    const key = detailKey(directory, number)
    if (loading.has(key)) return
    if (!force && details.Get()[key] !== undefined) return

    loading.add(key)
    void (async () => {
      try {
        const detail = await viewPull(run, directory, number)
        details.Set({
          ...details.Get(),
          [key]: detail === undefined ? { unavailable: true } : { value: detail },
        })
      } finally {
        loading.delete(key)
      }
    })()
  }

  /**
   * The pull request's whole diff, once. Each file is cut out of it, so
   * opening a second file costs nothing and a 15-file pull request is not
   * downloaded 15 times.
   */
  function loadPatch(directory: string, number: number) {
    const key = detailKey(directory, number)
    if (loading.has(`patch:${key}`) || patches.Get()[key] !== undefined) return

    loading.add(`patch:${key}`)
    void (async () => {
      try {
        patches.Set({ ...patches.Get(), [key]: await pullPatch(run, directory, number) })
      } finally {
        loading.delete(`patch:${key}`)
      }
    })()
  }

  /** Submits a review, then reads the pull request back so it says so. */
  async function submitReview(directory: string, number: number, action: ReviewAction) {
    const body = reviewEditor.Text().trim()
    if (action !== "approve" && body === "") {
      Toast.Info("Review", action === "comment" ? "Write a comment first" : "Say what needs changing")
      return
    }

    if (action === "request-changes") {
      const ok = await Dialog.ConfirmAsync({
        title: `Request changes on #${number}`,
        body: "This blocks the pull request until another review clears it.",
        confirmLabel: "Request changes",
      })
      if (!ok) return
    }

    working.Set(true)
    try {
      const result = await run("gh", reviewArgs(number, action, body), directory)
      if (result.code !== 0) {
        Toast.Error("Review", result.stderr.trim() || "gh pr review failed")
        return
      }
      reviewEditor.SetText("")
      Toast.Success(
        "Review",
        action === "approve" ? `Approved #${number}` : action === "comment" ? `Commented on #${number}` : `Requested changes on #${number}`,
      )
      loadDetail(directory, number, true)
      loadPulls(directory, true)
    } catch (err) {
      Toast.Error("Review", err instanceof Error ? err.message : String(err))
    } finally {
      working.Set(false)
    }
  }

  /** A comment on the conversation rather than a review of the code. */
  async function addComment(directory: string, number: number) {
    const body = reviewEditor.Text().trim()
    if (body === "") {
      Toast.Info("Comment", "Write something first")
      return
    }

    working.Set(true)
    try {
      const result = await run("gh", ["pr", "comment", String(number), "--body", body], directory)
      if (result.code !== 0) {
        Toast.Error("Comment", result.stderr.trim() || "gh pr comment failed")
        return
      }
      reviewEditor.SetText("")
      loadDetail(directory, number, true)
    } finally {
      working.Set(false)
    }
  }

  // --- rows ----------------------------------------------------------------

  function badge(text: string, tone: string, icon: string, help?: string) {
    return ui.frame(
      {
        direction: "row",
        gap: 4,
        align: "center",
        border: tone,
        borderWidth: 1,
        radius: 9,
        px: 6,
        h: 18,
        shrink: true,
        fill: "surface-3",
        help,
      },
      [
        ui.icon(icon, { size: 10, color: tone }),
        ui.text(text, { size: 11, weight: "medium", color: "text-weak", noWrap: true, truncate: true }),
      ],
    )
  }

  function pullRow(directory: string, pr: PullRequest) {
    const decision = decisionBadge(pr.decision)

    return ui.col(
      {
        key: `pr:${pr.number}`,
        gap: 3,
        w: "full",
        minW: 0,
        px: 8,
        py: 7,
        radius: 5,
        hover: "surface-hover",
        press: "surface-press",
        hoverTransition: "instant",
        cursor: "pointer",
        onPress: () => {
          selected.Set({ ...selected.Get(), [directory]: pr.number })
          loadDetail(directory, pr.number)
        },
      },
      [
        ui.row({ gap: 7, align: "center", w: "full", minW: 0 }, [
          accountAvatar(pr.author, 18),
          ui.text(pr.title, {
            size: 13,
            weight: "medium",
            color: "text-base",
            grow: 1,
            minW: 0,
            noWrap: true,
            truncate: true,
            help: pr.title,
          }),
          ui.text(`#${pr.number}`, { size: 11, mono: true, color: "text-weaker", noWrap: true, shrink: false }),
        ]),
        ui.row({ gap: 6, align: "center", w: "full", minW: 0, wrap: true }, [
          pr.draft ? badge("Draft", "text-weaker", "edit") : null,
          decision === undefined ? null : badge(decision.label, decision.tone, decision.icon),
          pr.checks.state === "none" ? null : badge(pr.checks.label, checksTone(pr.checks.state), "sync"),
          ui.box({ grow: 1, minW: 0 }),
          ui.text(`+${pr.additions}`, { size: 11, color: "status-success", tabular: true, noWrap: true }),
          ui.text(`−${pr.deletions}`, { size: 11, color: "status-danger", tabular: true, noWrap: true }),
          ui.text(formatCommitDate(pr.createdAt), { size: 11, color: "text-weaker", noWrap: true }),
        ].filter(Boolean)),
        ui.row({ gap: 5, align: "center", w: "full", minW: 0 }, [
          ui.icon("branch", { size: 10, color: "text-weaker" }),
          ui.text(`${pr.head} → ${pr.base}`, {
            size: 11,
            color: "text-weaker",
            noWrap: true,
            truncate: true,
            minW: 0,
            help: `${pr.author} wants to merge ${pr.head} into ${pr.base}`,
          }),
        ]),
      ],
    )
  }

  /** One changed file, opening its patch only when it is pressed. */
  function fileRow(directory: string, number: number, file: FileDiffStat) {
    const key = `${directory}:${number}`
    const open = openFile.Get()[key] === file.path
    const { dir, file: name } = splitPath(file.path)
    const tone =
      file.status === "A" ? "status-success" : file.status === "D" ? "status-danger" : "status-warning"

    const header = ui.row(
      {
        key: `f:${file.path}`,
        gap: 7,
        align: "center",
        w: "full",
        minW: 0,
        px: 6,
        h: 24,
        radius: 4,
        hover: "surface-hover",
        hoverTransition: "instant",
        cursor: "pointer",
        onPress: () => {
          openFile.Set({ ...openFile.Get(), [key]: open ? undefined : file.path })
          if (!open) loadPatch(directory, number)
        },
      },
      [
        ui.text(file.status ?? "M", { size: 11, mono: true, weight: "bold", color: tone, shrink: false }),
        ui.icon(`file:${name}`, { size: 13 }),
        ui.text(name, { size: 12, weight: "medium", color: "text-base", noWrap: true, shrink: false, help: file.path }),
        dir === ""
          ? ui.box({ grow: 1, minW: 0 })
          : ui.text(dir, { size: 11, color: "text-weaker", grow: 1, minW: 0, noWrap: true, truncate: true }),
        ui.text(`+${file.added}`, { size: 11, color: "status-success", tabular: true, noWrap: true }),
        ui.text(`−${file.removed}`, { size: 11, color: "status-danger", tabular: true, noWrap: true }),
      ],
    )

    if (!open) return header

    const whole = patches.Get()[key]
    const body = whole === undefined ? undefined : diffHunks(filePatchOf(whole, file.path))

    return ui.col({ key: `fo:${file.path}`, gap: 0, w: "full", minW: 0 }, [
      header,
      body === undefined
        ? ui.text("Loading…", { size: 11, color: "text-weaker", px: 8, py: 6 })
        : body === ""
          ? ui.text("No lines to show.", { size: 11, color: "text-weaker", px: 8, py: 6 })
          : ui.code({ content: body, language: "diff", wrap: true, maxLines: DIFF_LINES, w: "full", minW: 0 }),
    ])
  }

  /** A review or a comment somebody left, as the account that left it. */
  function eventRow(event: { kind: string; author: string; state: string; body: string }, index: number) {
    const verdict = event.kind === "review" ? reviewVerdict(event.state) : { label: "commented", tone: "text-weak" }

    return ui.col({ key: `ev:${index}`, gap: 3, w: "full", minW: 0, px: 6, py: 5 }, [
      ui.row({ gap: 6, align: "center", w: "full", minW: 0 }, [
        accountAvatar(event.author, 16),
        ui.text(event.author, { size: 12, weight: "medium", color: "text-base", noWrap: true, truncate: true, minW: 0 }),
        ui.text(verdict.label, { size: 11, color: verdict.tone, noWrap: true, shrink: false }),
        ui.box({ grow: 1, minW: 0 }),
        ui.icon(event.kind === "review" ? "eye" : "comment", { size: 11, color: "text-weaker" }),
      ]),
      event.body.trim() === ""
        ? null
        : ui.text(event.body.trim(), { size: 12, color: "text-weak", wrap: true, maxLines: 6, px: 22 }),
    ].filter(Boolean))
  }

  // --- the two screens -----------------------------------------------------

  function renderList(directory: string) {
    const state = pulls.Get()[directory]

    if (state === undefined)
      return ui.text("Reading pull requests…", { size: 12, color: "text-weaker", pad: 10 })

    if (state.unavailable === true)
      return ui.col({ gap: 6, pad: 12, w: "full" }, [
        ui.text("No pull requests to show here.", { size: 12, weight: "medium", color: "text-weak" }),
        ui.text("This needs a GitHub remote and the gh CLI signed in: gh auth login.", {
          size: 11,
          color: "text-weaker",
          wrap: true,
        }),
      ])

    const list = state.value ?? []
    if (list.length === 0)
      return ui.text("No open pull requests.", { size: 12, color: "text-weaker", pad: 12 })

    return ui.col({ gap: 2, w: "full", minW: 0 }, list.map((pr) => pullRow(directory, pr)))
  }

  function renderDetail(directory: string, pr: PullRequest) {
    const state = details.Get()[detailKey(directory, pr.number)]
    const detail = state?.value
    const busy = working.Get()
    const reviewable = canApprove(detail?.state ?? "OPEN", pr.draft)
    const decision = decisionBadge(pr.decision)

    return ui.col({ gap: 12, w: "full", minW: 0 }, [
      // Back to the list, and out to GitHub.
      ui.row({ gap: 8, align: "center", w: "full", minW: 0 }, [
        ui.button({
          text: "All pull requests",
          icon: "arrow-up",
          size: "small",
          variant: "ghost-muted",
          onPress: () => selected.Set({ ...selected.Get(), [directory]: undefined }),
        }),
        ui.box({ grow: 1, minW: 0 }),
        ui.button({
          icon: "external",
          size: "small",
          variant: "ghost-muted",
          help: "Open on GitHub",
          onPress: () => System.OpenExternal(pr.url),
        }),
      ]),

      ui.col({ gap: 6, w: "full", minW: 0 }, [
        ui.text(pr.title, { size: 14, weight: "semibold", color: "text-base", wrap: true, maxLines: 3 }),
        ui.row({ gap: 6, align: "center", w: "full", minW: 0, wrap: true }, [
          accountAvatar(pr.author, 18),
          ui.text(pr.author, { size: 12, weight: "medium", color: "text-base", noWrap: true }),
          ui.text(`#${pr.number}`, { size: 11, mono: true, color: "text-weaker", noWrap: true }),
          ui.text(`${pr.head} → ${pr.base}`, {
            size: 11,
            color: "text-weaker",
            noWrap: true,
            truncate: true,
            minW: 0,
            grow: 1,
          }),
        ]),
        ui.row({ gap: 6, align: "center", w: "full", minW: 0, wrap: true }, [
          pr.draft ? badge("Draft", "text-weaker", "edit") : null,
          decision === undefined ? null : badge(decision.label, decision.tone, decision.icon),
          pr.checks.state === "none" ? null : badge(pr.checks.label, checksTone(pr.checks.state), "sync"),
          detail === undefined
            ? null
            : badge(
                mergeNote(detail.mergeable, detail.mergeState),
                detail.mergeState === "CLEAN" ? "status-success" : "text-weak",
                "merge",
              ),
        ].filter(Boolean)),
      ]),

      state?.unavailable === true
        ? ui.text("gh could not read this pull request.", { size: 12, color: "status-danger" })
        : detail === undefined
          ? ui.text("Reading…", { size: 12, color: "text-weaker" })
          : null,

      detail === undefined || detail.body.trim() === ""
        ? null
        : ui.col({ gap: 4, w: "full", minW: 0 }, [
            ui.text("Description", { size: 11, weight: "semibold", color: "text-weaker" }),
            ui.col({ maxH: BODY_HEIGHT, scrollY: true, w: "full", minW: 0, align: "start" }, [
              ui.text(detail.body.trim(), { size: 12, color: "text-weak", wrap: true }),
            ]),
          ]),

      detail === undefined || detail.files.length === 0
        ? null
        : ui.col({ gap: 2, w: "full", minW: 0 }, [
            ui.row({ gap: 6, align: "center", w: "full" }, [
              ui.text("Files", { size: 11, weight: "semibold", color: "text-weaker" }),
              ui.badge({ text: String(detail.files.length), variant: "neutral" }),
            ]),
            ...detail.files.map((file) => fileRow(directory, pr.number, file)),
          ]),

      detail === undefined || detail.events.length === 0
        ? null
        : ui.col({ gap: 2, w: "full", minW: 0 }, [
            ui.row({ gap: 6, align: "center", w: "full" }, [
              ui.text("Conversation", { size: 11, weight: "semibold", color: "text-weaker" }),
              ui.badge({ text: String(detail.events.length), variant: "neutral" }),
            ]),
            ...detail.events.map(eventRow),
          ]),

      ui.divider(),

      // The review itself: one body, and what to do with it.
      ui.col({ gap: 6, w: "full", minW: 0 }, [
        ui.row({ gap: 6, align: "center", w: "full" }, [
          ui.text("Your review", { size: 11, weight: "semibold", color: "text-weaker" }),
          ui.box({ grow: 1, minW: 0 }),
          reviewable
            ? null
            : ui.text(pr.draft ? "A draft takes no review" : "Closed", { size: 11, color: "text-weaker" }),
        ].filter(Boolean)),
        ui.field({
          key: `review:${pr.number}`,
          editor: reviewEditor,
          multiline: true,
          placeholder: "What you make of it. Required to request changes or comment.",
          readOnly: busy,
          w: "full",
          h: 90,
        }),
        ui.row({ gap: 8, w: "full", align: "center" }, [
          ui.button({
            text: "Approve",
            icon: "check",
            size: "small",
            variant: "primary",
            grow: 1,
            disabled: busy || !reviewable,
            help: "Approve, with the note above when there is one",
            onPress: () => void submitReview(directory, pr.number, "approve"),
          }),
          ui.button({
            text: "Request changes",
            icon: "alert",
            size: "small",
            variant: "danger",
            grow: 1,
            disabled: busy || !reviewable,
            onPress: () => void submitReview(directory, pr.number, "request-changes"),
          }),
        ]),
        ui.row({ gap: 8, w: "full", align: "center" }, [
          ui.button({
            text: "Review comment",
            icon: "eye",
            size: "small",
            variant: "outline",
            grow: 1,
            disabled: busy || !reviewable,
            help: "A review that neither approves nor blocks",
            onPress: () => void submitReview(directory, pr.number, "comment"),
          }),
          ui.button({
            text: "Comment",
            icon: "comment",
            size: "small",
            variant: "ghost-muted",
            grow: 1,
            disabled: busy,
            help: "A comment on the conversation, not a review",
            onPress: () => void addComment(directory, pr.number),
          }),
        ]),
      ]),
    ].filter(Boolean))
  }

  ctx.AddPanel({
    id: "pulls",
    title: "Pull Requests",
    icon: "pull-request",
    render: (view: any, props: { directory: string; width: number }) => {
      loadPulls(props.directory)

      const open = selected.Get()[props.directory]
      const list = pulls.Get()[props.directory]?.value ?? []
      const pr = open === undefined ? undefined : list.find((candidate) => candidate.number === open)

      const version = [
        props.directory,
        props.width,
        open,
        pulls.Version(),
        details.Version(),
        patches.Version(),
        openFile.Version(),
        working.Version(),
        reviewEditor.Version(),
      ].join(":")

      return view.Memo("pulls", version, () =>
        ui.col({ gap: 10, pad: 10, w: "full", scrollY: true }, [
          pr === undefined
            ? ui.row({ gap: 6, align: "center", w: "full" }, [
                ui.icon("pull-request", { size: 13, color: "avatar-purple" }),
                ui.text("Open pull requests", { size: 12, weight: "semibold", color: "text-weak" }),
                list.length === 0 ? null : ui.badge({ text: String(list.length), variant: "neutral" }),
                ui.box({ grow: 1, minW: 0 }),
                ui.button({
                  icon: "sync",
                  size: "small",
                  variant: "ghost-muted",
                  help: "Read them again",
                  onPress: () => loadPulls(props.directory, true),
                }),
              ].filter(Boolean))
            : null,
          pr === undefined ? renderList(props.directory) : renderDetail(props.directory, pr),
        ].filter(Boolean)),
      )
    },
  })
}
