import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { registerSourceControlPanel } from "./panel"
import { registerPullsPanel } from "./pulls"
import { getRepoCache } from "./cache"
import {
  pillLabel,
  pillTone,
  syncSummary,
  diffSummary,
  countChanges,
  commitButtonLabel,
  commitButtonHelp,
  groupChanges,
} from "./pill"
import { formatCommitDate } from "./format"
import type { ChangeGroup } from "./pill"
import type { FileDiffStat } from "./git/diffstat"

/** How many files the popover lists before it just says how many are left. */
const FILE_LIMIT = 10

/**
 * git reports an untracked folder whole, with its trailing slash: `agents/`
 * is a directory, not a file with an empty name.
 */
function splitPath(path: string): { dir: string; file: string; folder: boolean } {
  if (path.endsWith("/")) return { dir: "", file: path, folder: true }
  const cut = path.lastIndexOf("/")
  return cut === -1
    ? { dir: "", file: path, folder: false }
    : { dir: path.slice(0, cut + 1), file: path.slice(cut + 1), folder: false }
}

export default plugin.defineWindow((ctx: any) => {
  const { cacheStore, refresh, push, pull, startPolling, startCommit, startCommitWithMessage, avatarFor, avatarLoadState } =
    registerSourceControlPanel(ctx)
  // After the panel, so the editors each half creates keep their order across
  // a hot reload: the n-th editor is the n-th field.
  registerPullsPanel(ctx)
  const Layout = ctx.GetService("Layout")

  /** One file: what kind of change, what kind of file, and by how much. */
  function fileRow(file: FileDiffStat) {
    const { dir, file: name, folder } = splitPath(file.path)

    return ui.row({ key: `f:${file.path}`, gap: 7, align: "center", w: "full", minW: 0, h: 20 }, [
      folder ? ui.icon("folder", { size: 13, color: "icon-weak" }) : ui.icon(`file:${name}`, { size: 13 }),
      ui.text(name, {
        size: 12,
        color: file.untracked ? "text-weak" : "text-base",
        weight: "medium",
        noWrap: true,
        shrink: false,
        help: file.path,
      }),
      dir === ""
        ? ui.box({ grow: 1, minW: 0 })
        : ui.text(dir, { size: 11, color: "text-weaker", grow: 1, minW: 0, noWrap: true, truncate: true }),
      file.binary
        ? ui.text("binary", { size: 11, color: "text-weaker", noWrap: true })
        : file.untracked
          ? ui.text("new", { size: 11, color: "text-weaker", noWrap: true })
          : ui.row({ gap: 5, align: "center", shrink: false }, [
              ui.text(`+${file.added}`, { size: 11, color: "status-success", tabular: true, noWrap: true }),
              ui.text(`−${file.removed}`, { size: 11, color: "status-danger", tabular: true, noWrap: true }),
            ]),
    ])
  }

  /** A group of changes under its own coloured heading. */
  function groupBlock(group: ChangeGroup, limit: number) {
    const shown = group.files.slice(0, limit)
    const hidden = group.files.length - shown.length

    return ui.col({ key: `g:${group.id}`, gap: 2, w: "full", minW: 0 }, [
      ui.row({ gap: 6, align: "center", w: "full" }, [
        ui.icon(group.icon, { size: 11, color: group.tone }),
        ui.text(group.label, { size: 11, weight: "semibold", color: "text-weaker", noWrap: true }),
        ui.badge({ text: String(group.files.length), variant: "neutral" }),
        ui.box({ grow: 1, minW: 0 }),
      ]),
      ...shown.map(fileRow),
      hidden === 0 ? null : ui.text(`and ${hidden} more`, { size: 11, color: "text-weaker", px: 2 }),
    ].filter(Boolean))
  }

  ctx.AddComposerPill({
    id: "status",
    show: (props: { directory: string }) => {
      // The pill is usually seen before the panel is ever opened, so it has to
      // start the poll itself rather than wait for the panel's first render.
      startPolling(props.directory)
      const cache = getRepoCache(cacheStore.Get(), props.directory)
      if (cache.updatedAt === 0) return null

      return {
        label: pillLabel(cache.status),
        icon: "branch",
        tone: pillTone(cache.status),
        title: `${pillLabel(cache.status)} — ${syncSummary(cache.status)}`,
      }
    },
    renderMenu: (view: any, props: { directory: string }) => {
      const cache = getRepoCache(cacheStore.Get(), props.directory)
      const status = cache.status
      const counts = countChanges(status)
      const head = cache.commits[0]

      const stagedPaths = new Set(
        status.entries.filter((e) => e.indexStatus !== "." && e.indexStatus !== "?").map((e) => e.path),
      )
      const groups = groupChanges(cache.diffstat, stagedPaths)
      // The budget is shared, so one huge group cannot crowd out the others.
      const perGroup = groups.length === 0 ? FILE_LIMIT : Math.max(3, Math.floor(FILE_LIMIT / groups.length))

      const version = [
        props.directory,
        cacheStore.Version(),
        avatarLoadState(props.directory),
      ].join(":")

      return view.Memo("pill-menu", version, () =>
        ui.col({ gap: 10, pad: 12, w: "full" }, [
          // Branch, and where it stands against its remote.
          ui.row({ gap: 8, align: "center", w: "full" }, [
            ui.icon("branch", { size: 14, color: "avatar-blue" }),
            ui.text(status.detached ? "Detached HEAD" : status.branch ?? "No branch", {
              size: 13,
              weight: "bold",
              grow: 1,
              minW: 0,
              noWrap: true,
              truncate: true,
            }),
            status.behind === 0
              ? null
              : ui.badge({ text: `↓ ${status.behind}`, variant: "accent", help: `${status.behind} to pull` }),
            status.ahead === 0
              ? null
              : ui.badge({ text: `↑ ${status.ahead}`, variant: "accent", help: `${status.ahead} to push` }),
            status.ahead + status.behind > 0
              ? null
              : ui.text("Up to date", { size: 11, color: "text-weaker", noWrap: true }),
          ].filter(Boolean)),
          ui.divider(),

          // How much has changed, before what has changed.
          ui.row({ gap: 8, align: "center", w: "full" }, [
            ui.icon("edit", { size: 12, color: counts.total > 0 ? "status-warning" : "icon-weak" }),
            ui.text(diffSummary(cache.diffstat), {
              size: 12,
              weight: "medium",
              color: counts.total > 0 ? "text-base" : "text-weak",
              grow: 1,
              minW: 0,
              noWrap: true,
              truncate: true,
            }),
          ]),

          groups.length === 0
            ? null
            : ui.col(
                { gap: 8, w: "full", minW: 0, maxH: 240, scrollY: true, align: "start" },
                groups.map((group) => groupBlock(group, perGroup)),
              ),

          head === undefined ? null : ui.divider(),
          head === undefined
            ? null
            : // The latest commit, read as a commit: who, when, and what it said.
              ui.col({ gap: 4, w: "full", minW: 0 }, [
                ui.row({ gap: 6, align: "center", w: "full" }, [
                  ui.icon("commit", { size: 12, color: "avatar-purple" }),
                  ui.text("Latest commit", { size: 11, weight: "semibold", color: "text-weaker", noWrap: true }),
                  ui.box({ grow: 1, minW: 0 }),
                  ui.text(head.hash.slice(0, 7), { size: 11, mono: true, color: "text-weaker", noWrap: true }),
                ]),
                ui.text(head.message, { size: 12, color: "text-base", wrap: true, maxLines: 2 }),
                ui.row({ gap: 6, align: "center", w: "full" }, [
                  avatarFor(props.directory, head, 16),
                  ui.text(head.author, { size: 11, color: "text-weak", noWrap: true, truncate: true, minW: 0 }),
                  ui.text(formatCommitDate(head.date), { size: 11, color: "text-weaker", noWrap: true }),
                ]),
              ]),

          ui.divider(),
          ui.row({ gap: 8, w: "full", align: "center" }, [
            ui.button({
              text: commitButtonLabel(status),
              icon: "check",
              size: "small",
              variant: "primary",
              disabled: status.entries.length === 0,
              help: `${commitButtonHelp(status)} — the message is written in the panel`,
              grow: 1,
              onPress: () => void startCommit(props.directory),
            }),
            // The same box, with its message already being written into it.
            ui.button({
              icon: "sparkle",
              size: "small",
              variant: "outline",
              disabled: status.entries.length === 0,
              help: "Open it with a message written from the diff",
              onPress: () => startCommitWithMessage(props.directory),
            }),
          ]),
          ui.row({ gap: 8, w: "full", align: "center" }, [
            status.behind > 0
              ? ui.button({
                  text: `Pull ${status.behind}`,
                  icon: "arrow-down",
                  size: "small",
                  variant: "outline",
                  grow: 1,
                  onPress: () => void pull(props.directory),
                })
              : null,
            status.ahead > 0
              ? ui.button({
                  text: `Push ${status.ahead}`,
                  icon: "arrow-up",
                  size: "small",
                  variant: "outline",
                  grow: 1,
                  onPress: () => void push(props.directory),
                })
              : null,
          ].filter(Boolean)),
          ui.row({ gap: 8, w: "full", align: "center" }, [
            ui.button({
              text: "Source Control",
              icon: "branch",
              size: "small",
              variant: "ghost-muted",
              grow: 1,
              onPress: () => Layout.OpenPanel("main"),
            }),
            ui.button({
              text: "Pull Requests",
              icon: "pull-request",
              size: "small",
              variant: "ghost-muted",
              grow: 1,
              onPress: () => Layout.OpenPanel("pulls"),
            }),
            ui.button({
              text: "Refresh",
              icon: "sync",
              size: "small",
              variant: "ghost-muted",
              onPress: () => void refresh(props.directory),
            }),
          ]),
        ].filter(Boolean)),
      )
    },
  })
})
