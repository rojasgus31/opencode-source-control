import ui from "@opencode/ui"
import { getLog, getStatus, getBranches } from "./git/read"
import { getWorkingDiffstat, totalDiffstat } from "./git/diffstat"
import type { FileDiffStat } from "./git/diffstat"
import { commitButtonLabel, commitButtonHelp, countChanges } from "./pill"
import { buildCommitMessage, subjectProblem, SUBJECT_LIMIT } from "./commit-message"
import { commitPrompt, runArgs, parseRunText, parseGenerated } from "./commit-ai"
import { parseIgnore, addIgnoreRule, removeIgnoreRule, ruleSuggestions, readIgnoreFile } from "./gitignore"
import { avatarUrl, avatarTint, initials } from "./avatar"
import {
  stage,
  unstage,
  stageAll,
  unstageAll,
  commit as gitCommit,
  push,
  pull,
  checkout,
  createBranch,
  createBranchAt,
  deleteBranch,
  cherryPick,
  revert,
  resetTo,
  GitCommandError,
} from "./git/write"
import { createHostExecutor, createRunner } from "./git/host-executor"
import { fetchGhAvatars, unresolvedShas } from "./git/gh-avatars"
import { fetchGhSelf, fabricatedAuthorEmail } from "./git/gh-self"
import { getCommitFileList, getCommitFilePatch, getWorkingFilePatch, diffHunks } from "./git/patch"
import { mergeInfo } from "./merge"
import type { MergeInfo } from "./merge"
import type { AvatarBySha } from "./git/gh-avatars"
import { assignLanes } from "./graph/lanes"
import { labelLanes } from "./graph/lane-labels"
import type { LaneLabel } from "./graph/lane-labels"
import { buildGraphShapes, GRAPH_GEOMETRY } from "./graph/shapes"
import { LANE_COLORS, laneColor } from "./graph/palette"
import { parseRefs, checkoutTarget } from "./refs"
import type { GitRef } from "./refs"
import { formatCommitDate, commitTooltipParts, TOOLTIP_BODY_LINES } from "./format"
import { getRepoCache, setRepoCache } from "./cache"
import type { RepoCache, RepoCacheByDirectory } from "./cache"
import { layoutFor } from "./layout"
import type { PanelLayout } from "./layout"
import type { GitBranch, GitCommit, GitStatus } from "./types"
import type { GitExecutor } from "./git/executor"

declare const task: {
  spawn<A extends unknown[]>(callback: (...args: A) => unknown, ...args: A): unknown
  wait(seconds?: number): Promise<number>
}

const POLL_SECONDS = 5
const LOG_LIMIT = 200
const ROW_HEIGHT = GRAPH_GEOMETRY.rowHeight
const LANE_WIDTH = GRAPH_GEOMETRY.laneWidth
const UNCOMMITTED = "*uncommitted*"
const GRAPH_GUTTER = 6
/** The inline detail panel's exact height, so the graph's expand offset matches it. */
const DETAIL_HEIGHT = 210
/** Room for the description, when there is one to show. */
const DETAIL_BODY_HEIGHT = 72
/** What an opened file's diff gets, and what the box grows by to hold it. */
/** Lines of a diff shown before it scrolls, and the room that takes. */
const DIFF_LINES = 14
const DIFF_HEIGHT = DIFF_LINES * 17 + 12

function isStaged(indexStatus: string): boolean {
  return indexStatus !== "." && indexStatus !== "?"
}

/**
 * A file's status letter earns its own colour: added green, deleted red,
 * renamed cyan, untracked amber, modified the plain text colour. The letter
 * alone is one character — the colour is what makes a list readable at speed.
 */
function fileStatusColor(status: string): string {
  if (status === "A") return "status-success"
  if (status === "D") return "status-danger"
  if (status === "R" || status === "C") return "avatar-cyan"
  if (status === "U" || status === "?") return "status-warning"
  return "text-base"
}

export function registerSourceControlPanel(ctx: any) {
  const Store = ctx.GetService("Store")
  const Toast = ctx.GetService("Toast")
  const Dialog = ctx.GetService("Dialog")
  const Images = ctx.GetService("Images")
  const Workspace = ctx.GetService("Workspace")
  const Menu = ctx.GetService("Menu")
  const System = ctx.GetService("System")
  const exec: GitExecutor = createHostExecutor(ctx)
  const run = createRunner(ctx)
  /** Avatars GitHub resolved, by directory then sha. Only ever grows. */
  const ghAvatars = Store.Memory<Record<string, AvatarBySha>>("gh-avatars", {})
  /** The signed-in account's avatar, and the email this machine authors with. */
  const selfIdentity = Store.Memory<Record<string, { email: string; avatarUrl: string }>>("gh-self", {})
  const cacheStore = Store.Value<RepoCacheByDirectory>("repo-cache", {})
  const selection = Store.Memory<Record<string, string>>("selected-commit", {})
  const filesByKey = Store.Memory<Record<string, FileDiffStat[]>>("commit-files", {})
  /** One file's patch, by directory, commit and path. */
  const patchByFile = Store.Memory<Record<string, string>>("file-patches", {})
  /** The file open inside each commit's detail, by directory and commit. */
  const openFile = Store.Memory<Record<string, string>>("open-file", {})

  const pollingDirs = new Set<string>()
  const loadingFiles = new Set<string>()

  async function refresh(directory: string) {
    try {
      const [status, commits, branches] = await Promise.all([
        getStatus(exec, directory),
        getLog(exec, directory, LOG_LIMIT),
        getBranches(exec, directory),
      ])
      // Needs the status first: untracked files appear in no diff.
      const untracked = status.entries.filter((e) => e.indexStatus === "?").map((e) => e.path)
      const diffstat = await getWorkingDiffstat(exec, directory, untracked)
      cacheStore.Set(
        setRepoCache(cacheStore.Get(), directory, { status, commits, branches, diffstat, updatedAt: Date.now() }),
      )
      void refreshSelf(directory)
      void refreshAvatars(directory, commits)
    } catch (err) {
      Toast.Error("Source Control", err instanceof Error ? err.message : String(err))
    }
  }

  /**
   * Asks GitHub who wrote the commits it has not been asked about yet. Most
   * polls ask nothing: a sha is only ever looked up once, whether or not an
   * avatar came back, so a 5-second poll does not become 720 calls an hour.
   */
  /**
   * Commits written on this machine, by the person signed in to gh here, get
   * that account's picture — even when the email identifies no account, which
   * is the usual case for a repo with no configured identity. Asked once.
   */
  async function refreshSelf(directory: string) {
    if (selfIdentity.Get()[directory] !== undefined) return

    const [email, self] = await Promise.all([fabricatedAuthorEmail(exec, directory), fetchGhSelf(run, directory)])
    if (email === undefined || self === undefined) return

    selfIdentity.Set({ ...selfIdentity.Get(), [directory]: { email, avatarUrl: self.avatarUrl } })
  }

  async function refreshAvatars(directory: string, commits: GitCommit[]) {
    const known = ghAvatars.Get()[directory] ?? {}
    if (unresolvedShas(commits.map((c) => c.hash), known).length === 0) return

    const found = await fetchGhAvatars(run, directory, LOG_LIMIT)
    // Remember every sha asked about, so an unattributable one is not re-asked.
    const next = { ...known }
    for (const commit of commits) next[commit.hash] = found[commit.hash] ?? ""
    ghAvatars.Set({ ...ghAvatars.Get(), [directory]: next })
  }

  function startPolling(directory: string) {
    if (pollingDirs.has(directory)) return
    pollingDirs.add(directory)
    const loop = async () => {
      await refresh(directory)
      await task.wait(POLL_SECONDS)
      void loop()
    }
    task.spawn(loop)
  }

  /**
   * Asks for a message and commits. With nothing staged but changes present it
   * offers to stage everything first, which is what the composer pill needs:
   * it has no file list of its own to stage from.
   */
  function startCommit(directory: string) {
    const status = getRepoCache(cacheStore.Get(), directory).status
    if (status.entries.length === 0) {
      Toast.Info("Source Control", "Nothing to commit")
      return
    }

    commitTarget = directory
    titleEditor.SetText("")
    bodyEditor.SetText("")
    Dialog.Open("commit")
    titleEditor.Focus()
  }

  // --- .gitignore ----------------------------------------------------------

  const ignoreByDir = Store.Memory<Record<string, string>>("gitignore", {})
  const loadingIgnore = new Set<string>()

  function ignorePath(directory: string) {
    return `${directory}/.gitignore`
  }

  function ensureIgnore(directory: string) {
    if (loadingIgnore.has(directory) || ignoreByDir.Get()[directory] !== undefined) return
    loadingIgnore.add(directory)
    task.spawn(async () => {
      try {
        const result = await Workspace.ReadFileAsync(ignorePath(directory))
        // A repo with no .gitignore has an empty one as far as this is concerned.
        ignoreByDir.Set({ ...ignoreByDir.Get(), [directory]: result?.text ?? "" })
      } catch {
        ignoreByDir.Set({ ...ignoreByDir.Get(), [directory]: "" })
      } finally {
        loadingIgnore.delete(directory)
      }
    })
  }

  async function writeIgnore(directory: string, content: string) {
    try {
      await Workspace.WriteFileAsync(ignorePath(directory), content)
      ignoreByDir.Set({ ...ignoreByDir.Get(), [directory]: content })
      await refresh(directory)
    } catch (err) {
      Toast.Error("Source Control", err instanceof Error ? err.message : String(err))
    }
  }

  /** Offers the rules that would cover this path, and writes the chosen one. */
  async function openIgnoreMenu(directory: string, path: string, x: number, y: number) {
    const suggestions = ruleSuggestions(path)
    const picked = await Menu.OpenAsync({
      x,
      y,
      items: suggestions.map((suggestion) => ({
        id: suggestion.pattern,
        title: suggestion.pattern,
        detail: suggestion.label,
      })),
    })
    if (picked === null || picked === undefined) return

    const content = ignoreByDir.Get()[directory] ?? ""
    await writeIgnore(directory, addIgnoreRule(content, picked))
    Toast.Info("Ignored", picked)
  }

  function renderIgnoreCard(directory: string) {
    ensureIgnore(directory)
    const content = ignoreByDir.Get()[directory]
    const entries = content === undefined ? [] : readIgnoreFile(content)
    const ruleCount = content === undefined ? 0 : parseIgnore(content).length

    return card([
      ui.row({ gap: 6, align: "center", w: "full" }, [
        sectionLabel(".gitignore", "eye-off", "text-weaker"),
        ruleCount === 0
          ? null
          : ui.badge({ text: `${ruleCount} rule${ruleCount === 1 ? "" : "s"}`, variant: "neutral" }),
        ui.box({ grow: 1, minW: 0 }),
        ui.button({
          text: "Add rule…",
          size: "small",
          variant: "outline",
          onPress: async () => {
            const pattern = await Dialog.PromptAsync({
              title: "Ignore a pattern",
              body: "A pattern as .gitignore writes it: /dist, *.log, build/",
              placeholder: "*.log",
              confirmLabel: "Add",
            })
            if (!pattern || pattern.trim() === "") return
            await writeIgnore(directory, addIgnoreRule(ignoreByDir.Get()[directory] ?? "", pattern.trim()))
          },
        }),
      ].filter(Boolean)),
      content === undefined
        ? ui.text("Reading .gitignore…", { size: 12, color: "text-weaker" })
        : entries.length === 0
          ? ui.text("The file is empty — nothing is ignored.", { size: 12, color: "text-weaker" })
          : // The file as it reads: its comments in place, not only its rules.
            ui.col(
              { gap: 1, maxH: 180, scrollY: true, w: "full", minW: 0 },
              entries.map((entry) =>
                entry.kind === "comment"
                  ? ui.row({ key: `ig:${entry.line}`, gap: 6, align: "center", w: "full", minW: 0, px: 4, h: 20 }, [
                      ui.text(entry.text, {
                        size: 11,
                        mono: true,
                        color: "text-weaker",
                        grow: 1,
                        minW: 0,
                        noWrap: true,
                        truncate: true,
                      }),
                    ])
                  : ui.row(
                      {
                        key: `ig:${entry.line}`,
                        gap: 6,
                        align: "center",
                        hoverGroup: true,
                        w: "full",
                        minW: 0,
                        px: 4,
                        h: 22,
                        radius: 4,
                        hover: "surface-hover",
                        hoverTransition: "instant",
                        help: entry.negated
                          ? `${entry.text} — un-ignores what an earlier rule ignored`
                          : `${entry.text} — line ${entry.line + 1} of .gitignore`,
                      },
                      [
                        ui.icon(entry.negated ? "plus" : "eye-off", {
                          size: 11,
                          color: entry.negated ? "status-success" : "text-weaker",
                        }),
                        ui.text(entry.text, {
                          size: 12,
                          mono: true,
                          color: entry.negated ? "status-success" : "text-weak",
                          grow: 1,
                          minW: 0,
                          noWrap: true,
                          truncate: true,
                        }),
                        ui.button({
                          text: "Remove",
                          size: "small",
                          variant: "ghost-muted",
                          revealOnHover: true,
                          onPress: () =>
                            void writeIgnore(
                              directory,
                              removeIgnoreRule(ignoreByDir.Get()[directory] ?? "", entry.text),
                            ),
                        }),
                      ],
                    ),
              ),
            ),
    ])
  }

  // The n-th editor a setup creates is the same field after a hot reload, so
  // these are made once, in order, and never inside a render.
  const titleEditor = ctx.CreateEditor("")
  const bodyEditor = ctx.CreateEditor("")
  /** Which repo the open commit dialog is for. */
  let commitTarget: string | undefined

  /** True while a model is writing a message, so the dialog can say so. */
  const generating = Store.Memory<boolean>("generating", false)

  /**
   * What the commit will contain, as a patch. Whatever is staged, or
   * everything when nothing is: the same choice committing itself makes, so
   * the message describes what actually lands.
   */
  async function diffToDescribe(directory: string): Promise<string> {
    const status = getRepoCache(cacheStore.Get(), directory).status
    const nothingStaged = status.entries.every((e) => e.indexStatus === "." || e.indexStatus === "?")

    const patch = await exec(
      nothingStaged
        ? ["diff", "HEAD", "--no-color", "-M"]
        : ["diff", "--staged", "--no-color", "-M"],
      directory,
    )

    // An untracked file is in no diff, so name it: a new file is often the
    // whole point of the commit.
    const untracked = status.entries.filter((e) => e.indexStatus === "?").map((e) => e.path)
    const named = untracked.length === 0 ? "" : `\n\nNew files:\n${untracked.map((p) => `  ${p}`).join("\n")}`

    return `${patch.stdout}${named}`
  }

  /**
   * Asks the app's own model for the message, through `opencode run`: it uses
   * whichever model and credentials the app is already set to, so this plugin
   * never holds a key. `model` and `agent` in the plugin's options override it.
   */
  async function generateMessage(directory: string) {
    if (generating.Get()) return
    generating.Set(true)

    try {
      const diff = await diffToDescribe(directory)
      if (diff.trim() === "") {
        Toast.Info("Source Control", "Nothing to describe")
        return
      }

      const status = getRepoCache(cacheStore.Get(), directory).status
      const branch = status.detached ? "a detached HEAD" : status.branch ?? "no branch"
      const options = (ctx.options ?? {}) as { model?: string; agent?: string }

      const result = await run("opencode", runArgs(commitPrompt(diff, branch), options), directory)
      if (result.code !== 0) {
        Toast.Error("Source Control", result.stderr.trim() || "opencode run failed")
        return
      }

      const { title, description } = parseGenerated(parseRunText(result.stdout))
      if (title === "") {
        Toast.Error("Source Control", "The model answered with no subject line")
        return
      }

      titleEditor.SetText(title)
      bodyEditor.SetText(description)
    } catch (err) {
      Toast.Error("Source Control", err instanceof Error ? err.message : String(err))
    } finally {
      generating.Set(false)
    }
  }

  /** Stages everything first when nothing is staged, then commits. */
  function submitCommit() {
    const directory = commitTarget
    if (directory === undefined) return

    const message = buildCommitMessage(titleEditor.Text(), bodyEditor.Text())
    if (message === "") return

    const status = getRepoCache(cacheStore.Get(), directory).status
    const stageEverything = status.entries.every((e) => e.indexStatus === "." || e.indexStatus === "?")

    Dialog.Close()
    void runWriteAction(directory, async () => {
      if (stageEverything) await stageAll(exec, directory)
      await gitCommit(exec, directory, message)
    })
  }

  async function runWriteAction(directory: string, action: () => Promise<void>) {
    try {
      await action()
      await refresh(directory)
    } catch (err) {
      if (err instanceof GitCommandError) {
        Toast.Error("Git", err.stderr || err.message)
      } else {
        Toast.Error("Git", err instanceof Error ? err.message : String(err))
      }
    }
  }

  /**
   * Loads which files a commit touched, and by how many lines — never their
   * lines. A commit of two hundred files costs one small read; the lines
   * arrive per file, only when that file is opened.
   */
  function ensureFiles(directory: string, hash: string) {
    const key = `${directory}:${hash}`
    if (loadingFiles.has(key) || filesByKey.Get()[key] !== undefined) return
    loadingFiles.add(key)
    task.spawn(async () => {
      try {
        const untracked =
          hash === UNCOMMITTED
            ? getRepoCache(cacheStore.Get(), directory)
                .status.entries.filter((e) => e.indexStatus === "?")
                .map((e) => e.path)
            : []
        const files =
          hash === UNCOMMITTED
            ? await getWorkingDiffstat(exec, directory, untracked)
            : await getCommitFileList(exec, directory, hash)
        filesByKey.Set({ ...filesByKey.Get(), [key]: files })
      } catch (err) {
        Toast.Error("Git", err instanceof Error ? err.message : String(err))
      } finally {
        loadingFiles.delete(key)
      }
    })
  }

  /** One file's lines, fetched the moment it is opened and not before. */
  function ensureFilePatch(directory: string, hash: string, path: string) {
    const key = `${directory}:${hash}:${path}`
    if (loadingFiles.has(key) || patchByFile.Get()[key] !== undefined) return
    loadingFiles.add(key)
    task.spawn(async () => {
      try {
        const patch =
          hash === UNCOMMITTED
            ? await getWorkingFilePatch(exec, directory, path)
            : await getCommitFilePatch(exec, directory, hash, path)
        patchByFile.Set({ ...patchByFile.Get(), [key]: patch })
      } catch (err) {
        Toast.Error("Git", err instanceof Error ? err.message : String(err))
      } finally {
        loadingFiles.delete(key)
      }
    })
  }

  /** Which file is open in which commit. One at a time keeps the box honest. */
  function toggleFile(directory: string, hash: string, path: string) {
    const key = `${directory}:${hash}`
    const open = openFile.Get()
    if (open[key] === path) {
      const next = { ...open }
      delete next[key]
      openFile.Set(next)
      return
    }
    openFile.Set({ ...open, [key]: path })
    ensureFilePatch(directory, hash, path)
  }

  /**
   * A card's heading, with a coloured icon that says what the card is for:
   * the branch, the working tree, the remote. The colour is the fastest way
   * to find the right box without reading any of them.
   */
  function sectionLabel(text: string, icon?: string, tone = "icon-weak") {
    return ui.row({ gap: 6, align: "center" }, [
      icon === undefined ? null : ui.icon(icon, { size: 12, color: tone }),
      ui.text(text, { size: 11, weight: "semibold", color: "text-weaker", noWrap: true }),
    ].filter(Boolean))
  }

  function card(children: any[], props: Record<string, unknown> = {}) {
    return ui.frame(
      { fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8, pad: 12, gap: 10, ...props },
      children,
    )
  }

  // --- History -------------------------------------------------------------

  /**
   * The rows the graph draws: the real commits, with a leading synthetic row
   * for uncommitted changes when the working tree is dirty, as Git Graph does.
   */
  function graphRows(status: GitStatus, commits: GitCommit[]): GitCommit[] {
    if (status.entries.length === 0 || commits.length === 0) return commits
    const head = commits[0]
    const pending: GitCommit = {
      hash: UNCOMMITTED,
      parentHashes: [head.hash],
      refs: [],
      author: "",
      date: "",
      message: `Uncommitted changes (${status.entries.length})`,
      body: "",
    }
    return [pending, ...commits]
  }

  /**
   * The open detail's height. The graph shifts the rows below by exactly this,
   * so both must read it from here or the lanes stop tracking their rows.
   */
  function detailHeight(directory: string, commit: GitCommit | undefined): number {
    if (commit === undefined) return DETAIL_HEIGHT
    const body = commit.body === "" ? 0 : DETAIL_BODY_HEIGHT
    // An open file needs room for its lines, so the box grows and the graph
    // shifts with it rather than squeezing a diff into a scrolling sliver.
    const diff = openFile.Get()[`${directory}:${commit.hash}`] === undefined ? 0 : DIFF_HEIGHT
    return DETAIL_HEIGHT + body + diff
  }

  function renderGraph(directory: string, rows: GitCommit[], hasPending: boolean, expandRow?: number) {
    const lanes = assignLanes(rows, LANE_COLORS.length)
    const rowIndexByHash: Record<string, number> = {}
    rows.forEach((row, index) => {
      rowIndexByHash[row.hash] = index
    })

    // The detail replaces its row, so it adds only the difference — and it is
    // taller when the commit has a description to show.
    const expandHeight = expandRow === undefined ? 0 : detailHeight(directory, rows[expandRow]) - ROW_HEIGHT

    const shapes = buildGraphShapes(lanes, rowIndexByHash, LANE_COLORS, {
      rowHeight: ROW_HEIGHT,
      greyRow: hasPending ? 0 : undefined,
      greyColor: "text-weaker",
      expandRow,
      expandHeight,
    })
    const maxColumn = lanes.reduce((max, lane) => Math.max(max, lane.column), 0)
    const width = (maxColumn + 1) * LANE_WIDTH
    const height = Math.max(lanes.length * ROW_HEIGHT, ROW_HEIGHT) + expandHeight

    // A little air on each side so the first lane is not flush to the card edge.
    const node = ui.row({ w: width + GRAPH_GUTTER * 2, px: GRAPH_GUTTER, shrink: false }, [
      ui.canvas({ viewBox: [width, height], shapes, w: width, h: height }),
    ])
    return { node, width: width + GRAPH_GUTTER * 2, lanes }
  }

  /** Git Graph's ref pill: the active ref takes its lane colour, the rest a quiet border. */
  /**
   * A ref reads as what it is: the checked-out branch takes its lane's
   * colour, a tag its own, a remote-tracking branch stays quiet. The old pill
   * filled itself with the surface it sat on, which left it a grey ghost.
   */
  function refPill(ref: GitRef, activeColor: string) {
    const tint =
      ref.active ? activeColor : ref.kind === "tag" ? "avatar-yellow" : ref.kind === "remote" ? "avatar-cyan" : "text-weak"
    const icon = ref.kind === "tag" ? "tag" : ref.kind === "remote" ? "cloud" : "branch"

    return ui.frame(
      {
        key: `${ref.kind}:${ref.name}`,
        direction: "row",
        gap: 4,
        border: tint,
        borderWidth: 1,
        radius: 9,
        px: 6,
        h: 18,
        align: "center",
        shrink: true,
        fill: "surface-3",
        help: ref.active ? `${ref.name} — checked out` : ref.name,
      },
      [
        ui.icon(icon, { size: 10, color: tint }),
        ui.text(ref.name, {
          size: 11,
          noWrap: true,
          truncate: true,
          weight: ref.active ? "bold" : "medium",
          color: ref.active ? "text-base" : "text-weak",
        }),
      ],
    )
  }

  /** A fixed-width cell. Widths live on boxes, never on the text inside them. */
  function cell(width: number, child: any) {
    return ui.box({ w: width, shrink: true }, [child])
  }

  async function openCommitMenu(directory: string, commit: GitCommit, x: number, y: number) {
    const short = commit.hash.slice(0, 7)
    const picked = await Menu.OpenAsync({
      x,
      y,
      label: `Commit ${short}`,
      minWidth: 240,
      items: [
        { kind: "group", title: short },
        { id: "checkout", title: "Checkout…", icon: "branch" },
        { id: "branch", title: "Create branch here…" },
        { kind: "separator" },
        { id: "cherry-pick", title: "Cherry pick…" },
        { id: "revert", title: "Revert…" },
        {
          id: "reset",
          title: "Reset current branch here",
          children: [
            { id: "reset-soft", title: "Soft — keep changes staged" },
            { id: "reset-mixed", title: "Mixed — keep changes unstaged" },
            { id: "reset-hard", title: "Hard — discard changes", danger: true },
          ],
        },
        { kind: "separator" },
        { id: "copy-hash", title: "Copy commit hash", detail: short },
        { id: "copy-subject", title: "Copy commit subject" },
      ],
    })
    if (!picked) return

    if (picked === "copy-hash") {
      System.CopyText(commit.hash)
      Toast.Info("Copied", short)
      return
    }
    if (picked === "copy-subject") {
      System.CopyText(commit.message)
      Toast.Info("Copied", commit.message)
      return
    }
    if (picked === "checkout") {
      const ok = await Dialog.ConfirmAsync({
        title: "Checkout commit",
        body: `Check out ${short} as a detached HEAD?`,
      })
      if (ok) void runWriteAction(directory, () => checkout(exec, directory, commit.hash))
      return
    }
    if (picked === "branch") {
      const name = await Dialog.PromptAsync({ title: `Create branch at ${short}`, placeholder: "feature/x" })
      if (name) void runWriteAction(directory, () => createBranchAt(exec, directory, name, commit.hash))
      return
    }
    if (picked === "cherry-pick") {
      const ok = await Dialog.ConfirmAsync({
        title: "Cherry pick",
        body: `Apply ${short} onto the current branch?`,
      })
      if (ok) void runWriteAction(directory, () => cherryPick(exec, directory, commit.hash))
      return
    }
    if (picked === "revert") {
      const ok = await Dialog.ConfirmAsync({ title: "Revert", body: `Commit a revert of ${short}?` })
      if (ok) void runWriteAction(directory, () => revert(exec, directory, commit.hash))
      return
    }
    if (picked.startsWith("reset-")) {
      const mode = picked.slice("reset-".length) as "soft" | "mixed" | "hard"
      const ok = await Dialog.ConfirmAsync({
        title: `Reset (${mode})`,
        body:
          mode === "hard"
            ? `Reset the current branch to ${short} and discard all uncommitted changes? This cannot be undone.`
            : `Reset the current branch to ${short}?`,
        destructive: mode === "hard",
      })
      if (ok) void runWriteAction(directory, () => resetTo(exec, directory, commit.hash, mode))
    }
  }

  /**
   * The author's face, or their initials when their email identifies no
   * GitHub account — which is most commits, since only a noreply address
   * carries an account id. The initials circle is drawn from theme tokens,
   * so it reads on any background without guessing a contrast colour.
   */
  /** Where every avatar of this repo stands, so a render follows them in. */
  function avatarLoadState(directory: string): string {
    const urls = new Set<string>()
    for (const url of Object.values(ghAvatars.Get()[directory] ?? {})) if (url !== "") urls.add(url)
    const self = selfIdentity.Get()[directory]
    if (self !== undefined) urls.add(self.avatarUrl)

    return [...urls].map((url) => Images.State(Images.Load(url)).status).join(",")
  }

  /** The avatar the pill's popover draws, without reaching into the stores. */
  function avatarFor(directory: string, commit: GitCommit, size: number) {
    return avatarNode(directory, commit, size)
  }

  function avatarNode(directory: string, commit: GitCommit, size: number) {
    const tint = avatarTint(commit.author)
    const fallback = ui.frame(
      {
        w: size,
        h: size,
        radius: size / 2,
        fill: "surface-3",
        border: tint,
        borderWidth: 1,
        align: "center",
        justify: "center",
        shrink: false,
      },
      [ui.text(initials(commit.author), { size: Math.round(size * 0.46), weight: "bold", color: tint })],
    )

    // GitHub's own answer first: it resolves emails the address cannot. Then
    // the address itself, then "this machine's author is the signed-in user".
    const resolved = ghAvatars.Get()[directory]?.[commit.hash]
    const self = selfIdentity.Get()[directory]
    const url =
      resolved !== undefined && resolved !== ""
        ? resolved
        : (avatarUrl(commit.email) ??
          (self !== undefined && self.email === commit.email ? self.avatarUrl : undefined))
    if (url === undefined) return fallback

    return ui.image(
      { src: url, w: size, h: size, radius: size / 2, fit: "cover", placeholder: "surface-3", shrink: false },
      fallback,
    )
  }

  /**
   * Where a merge joined two lines of work, which the graph draws but does
   * not name. "feat/x → main" answers the question the lanes only hint at.
   */
  function mergePill(merge: MergeInfo, commit: GitCommit, laneName?: string) {
    // Git records the target only sometimes; otherwise the lane it sits on is
    // the branch it landed on, which is the same answer.
    const into = merge.into ?? laneName
    const text =
      merge.from === undefined
        ? `Merge of ${commit.parentHashes.length}`
        : into === undefined
          ? `Merged ${merge.from}`
          : `${merge.from} → ${into}`

    return ui.badge({
      text: merge.pullRequest === undefined ? text : `#${merge.pullRequest} · ${text}`,
      variant: "accent",
      icon: "merge",
      help:
        merge.from === undefined
          ? `A merge of ${commit.parentHashes.length} lines of work`
          : `${merge.from} was merged${into === undefined ? "" : ` into ${into}`}`,
    })
  }

  function commitRow(
    directory: string,
    commit: GitCommit,
    colorIndex: number,
    layout: PanelLayout,
    laneName?: string,
  ) {
    const pending = commit.hash === UNCOMMITTED
    const refs = pending ? [] : parseRefs(commit.refs)
    const activeColor = laneColor(colorIndex)

    const cells: any[] = [
      ui.row({ gap: 6, align: "center", grow: 1, minW: 0 }, [
        ...refs.map((ref) => refPill(ref, activeColor)),
        // A merge says what it joined, which the lanes alone never spell out.
        pending || mergeInfo(commit) === undefined
          ? null
          : mergePill(mergeInfo(commit)!, commit, laneName),
        ui.text(commit.message, {
          size: 13,
          color: pending ? "text-weak" : "text-base",
          weight: "medium",
          grow: 1,
          minW: 0,
          noWrap: true,
          truncate: true,
        }),
      ]),
    ]
    if (layout.showAuthor) {
      cells.push(
        cell(
          layout.authorWidth,
          ui.row({ gap: 6, align: "center", w: "full", minW: 0 }, [
            pending ? null : avatarNode(directory, commit, 16),
            // The face alone where the column is narrow: the name is still on
            // hover, and a face is read faster than seven characters of hex.
            !layout.showAuthorName
              ? null
              : ui.text(commit.author, {
                  size: 12,
                  weight: "medium",
                  color: "text-weak",
                  grow: 1,
                  minW: 0,
                  noWrap: true,
                  truncate: true,
                }),
          ].filter(Boolean)),
        ),
      )
    }
    if (layout.showDate) {
      cells.push(
        cell(
          layout.dateWidth,
          ui.text(pending ? "" : formatCommitDate(commit.date), {
            size: 12,
            color: "text-weak",
            tabular: true,
            noWrap: true,
            truncate: true,
          }),
        ),
      )
    }

    const row = ui.row(
      {
        key: commit.hash,
        h: ROW_HEIGHT,
        px: 8,
        gap: 10,
        align: "center",
        w: "full",
        radius: 4,

        hover: "surface-hover",
        press: "surface-press",
        hoverTransition: "instant",
        cursor: "pointer",
        help: pending ? "Changes not yet committed" : undefined,
        onPress: () => {
          if (pending) return
          selection.Set({ ...selection.Get(), [directory]: commit.hash })
          ensureFiles(directory, commit.hash)
        },
        onContextMenu: pending
          ? undefined
          : (event: any) => void openCommitMenu(directory, commit, event.x, event.y),
      },
      cells,
    )

    if (pending) return row

    return ui.tooltip({ key: `tip:${commit.hash}`, w: "full", h: ROW_HEIGHT, side: "bottom", align: "start" }, [
      row,
      commitTooltipCard(directory, commit, laneName),
    ])
  }

  /**
   * The hover card for a commit. As one string every part of it was the same
   * grey line; here a subject reads as a heading, a description as prose, a
   * hash as a hash, and a ref as the pill it is on the row.
   */
  function commitTooltipCard(directory: string, commit: GitCommit, laneName: string | undefined) {
    const parts = commitTooltipParts(commit)

    return ui.col({ gap: 8, pad: 10, maxW: 420, minW: 0 }, [
      ui.text(parts.subject, { size: 13, weight: "semibold", color: "text-base", wrap: true, maxLines: 3 }),

      parts.body === ""
        ? null
        : ui.text(parts.body, { size: 12, color: "text-weak", wrap: true, maxLines: TOOLTIP_BODY_LINES }),

      parts.refs.length === 0
        ? null
        : ui.row({ gap: 5, align: "center", wrap: true, maxW: 400 }, parts.refs.map((ref) => refPill(ref, "avatar-blue"))),

      ui.divider(),

      // Who and when, the way the detail header says it: a face, then a name.
      ui.row({ gap: 6, align: "center", maxW: 400 }, [
        avatarNode(directory, commit, 16),
        ui.text(parts.author, { size: 12, weight: "medium", color: "text-base", noWrap: true, truncate: true, minW: 0 }),
        ui.text(parts.date, { size: 11, color: "text-weaker", tabular: true, noWrap: true }),
      ]),

      ui.row({ gap: 8, align: "center", wrap: true, maxW: 400 }, [
        ui.text(parts.hash, { size: 11, mono: true, color: "text-weaker", noWrap: true }),
        parts.merge === undefined
          ? null
          : ui.row({ gap: 4, align: "center", shrink: false }, [
              ui.icon("merge", { size: 10, color: "avatar-purple" }),
              ui.text(parts.merge, { size: 11, color: "text-weaker", noWrap: true }),
            ]),
        laneName === undefined
          ? null
          : ui.row({ gap: 4, align: "center", shrink: true, minW: 0 }, [
              ui.icon("branch", { size: 10, color: "text-weaker" }),
              ui.text(laneName, { size: 11, color: "text-weaker", noWrap: true, truncate: true, minW: 0 }),
            ]),
      ].filter(Boolean)),
    ].filter(Boolean))
  }

  /**
   * Reads a lane colour back to a branch name. Without it, a mid-list commit
   * says nothing about which branch it is on: only tips carry a ref pill.
   */
  function renderLaneLegend(labels: LaneLabel[]) {
    if (labels.length === 0) return null
    return ui.row(
      { gap: 12, px: 8, py: 2, align: "center", w: "full", wrap: true },
      labels.map((label) =>
        ui.row({ key: `lane:${label.column}`, gap: 5, align: "center", shrink: true }, [
          ui.text("●", { size: 11, color: laneColor(label.colorIndex) }),
          ui.text(label.name, {
            size: 11,
            weight: label.current ? "bold" : "medium",
            color: label.current ? "text-base" : "text-weak",
            noWrap: true,
            truncate: true,
          }),
          label.current ? ui.text("HEAD", { size: 10, color: "text-weaker", noWrap: true }) : null,
        ].filter(Boolean)),
      ),
    )
  }

  function columnHead(text: string) {
    return ui.text(text, { size: 11, weight: "semibold", color: "text-weaker", noWrap: true, truncate: true })
  }

  function renderHistory(directory: string, status: GitStatus, commits: GitCommit[], layout: PanelLayout) {
    const rows = graphRows(status, commits)
    const hasPending = rows.length > commits.length
    const selectedHash = selection.Get()[directory]
    const expandIndex = selectedHash === undefined ? -1 : rows.findIndex((row) => row.hash === selectedHash)
    const graph = renderGraph(directory, rows, hasPending, expandIndex === -1 ? undefined : expandIndex)

    // The head cells mirror a commit row exactly: the graph's width sits outside
    // the padded cell row, as the canvas does beside the rows column below.
    const heads: any[] = [ui.box({ grow: 1, minW: 0 }, [columnHead("Message")])]
    if (layout.showAuthor) heads.push(cell(layout.authorWidth, layout.showAuthorName ? columnHead("Author") : ui.box({})))
    if (layout.showDate) heads.push(cell(layout.dateWidth, columnHead("Date")))

    const labels = labelLanes(rows, graph.lanes)
    const nameByColumn = new Map(labels.map((label) => [label.column, label.name]))

    return card(
      [
        renderLaneLegend(labels),
        labels.length > 0 ? ui.divider() : null,
        ui.row({ w: "full", align: "center" }, [
          ui.box({ w: graph.width }),
          ui.row({ grow: 1, minW: 0, gap: 10, px: 8, align: "center" }, heads),
        ]),
        ui.divider(),
        // The rows must `grow` beside the canvas, never be `w: "full"`: a full
        // width here is the parent's, so the last column fell off the right edge
        // by exactly the graph's width.
        ui.row(
          layout.stacked
            ? // Tall enough to be a real list, capped so the actions below stay reachable.
              { w: "full", minH: 300, maxH: 520, scrollY: true, align: "start" }
            : { w: "full", h: "full", scrollY: true, align: "start" },
          [
          graph.node,
          ui.col(
            { grow: 1, minW: 0, gap: 0 },
            rows.flatMap((row, index) => {
              const lane = graph.lanes[index]
              const colorIndex = lane?.colorIndex ?? 0
              // The detail takes the row's place rather than sitting under it:
              // the row's truncated message only repeated the full one.
              if (index === expandIndex) {
                return [
                  renderCommitDetail(
                    directory,
                    row,
                    colorIndex,
                    lane === undefined ? undefined : nameByColumn.get(lane.column),
                  ),
                ]
              }
              return [
                commitRow(
                  directory,
                  row,
                  colorIndex,
                  layout,
                  lane === undefined ? undefined : nameByColumn.get(lane.column),
                ),
              ]
            }),
          ),
          ],
        ),
      ],
      layout.stacked
        ? { w: "full", minW: 0, pad: 10, gap: 6 }
        : { grow: 1, minW: 0, h: "full", pad: 10, gap: 6 },
    )
  }

  // --- Commit detail -------------------------------------------------------

  function closeDetail(directory: string) {
    const next = { ...selection.Get() }
    delete next[directory]
    selection.Set(next)
  }

  /**
   * The detail opens inline, in place of its own row: the row's truncated
   * message would only repeat the full one here. Its height is fixed at
   * DETAIL_HEIGHT so the graph's expand offset matches it exactly.
   */
  /** How much changed, from the counts already loaded. */
  function detailTotals(files: FileDiffStat[] | undefined): any[] {
    if (files === undefined || files.length === 0) return []
    const totals = totalDiffstat(files)
    return [
      ui.text(`${totals.files} file${totals.files === 1 ? "" : "s"}`, {
        size: 11,
        color: "text-weaker",
        noWrap: true,
      }),
      ui.text(`+${totals.added}`, { size: 11, color: "status-success", tabular: true, noWrap: true }),
      ui.text(`−${totals.removed}`, { size: 11, color: "status-danger", tabular: true, noWrap: true }),
    ]
  }

  /**
   * One changed file: a disclosure whose body is its own diff. The host owns
   * the chevron and the open and close animation; the lines behind it are
   * fetched the moment it opens, never before.
   */
  function renderFileRow(directory: string, hash: string, file: FileDiffStat, open: boolean) {
    const patch = open ? patchByFile.Get()[`${directory}:${hash}:${file.path}`] : undefined
    const { dir, file: name, folder } = splitPath(file.path)
    const letter = file.untracked ? "U" : (file.status ?? "M")

    const header = ui.row(
      {
        key: `file:${file.path}`,
        gap: 8,
        align: "center",
        w: "full",
        minW: 0,
        px: 6,
        h: 24,
        radius: 4,
        hover: "surface-hover",
        hoverTransition: "instant",
        fill: open ? "surface-3" : undefined,
        help: file.path,
        onPress: () => toggleFile(directory, hash, file.path),
      },
      [
        // The status letter, coloured by what the change is.
        ui.box({ w: 10, shrink: false }, [
          ui.text(letter, { size: 11, mono: true, weight: "bold", color: fileStatusColor(letter) }),
        ]),
        // The host's own type icon for a file of this name, in its colours.
        folder ? ui.icon("folder", { size: 14, color: "icon-weak" }) : ui.icon(`file:${name}`, { size: 14 }),
        // The name carries the weight; its folder is the quiet half beside it.
        ui.text(name, { size: 12, mono: true, weight: "medium", color: "text-base", noWrap: true, shrink: false }),
        dir === ""
          ? null
          : ui.text(dir, { size: 12, mono: true, color: "text-weaker", grow: 1, minW: 0, noWrap: true, truncate: true }),
        dir === "" ? ui.box({ grow: 1, minW: 0 }) : null,
        file.binary
          ? ui.text("binary", { size: 11, color: "text-weaker", noWrap: true })
          : file.untracked
            ? ui.text("new", { size: 11, color: "text-weaker", noWrap: true })
            : ui.row({ gap: 6, align: "center", shrink: false }, [
                ui.text(`+${file.added}`, { size: 11, color: "status-success", tabular: true, noWrap: true }),
                ui.text(`−${file.removed}`, { size: 11, color: "status-danger", tabular: true, noWrap: true }),
              ]),
      ].filter(Boolean),
    )

    if (!open) return header

    // The row above is the only header, and the only thing that opens or
    // closes the file. A diff view draws a header of its own that collapses
    // its hunks on a press, which left the box standing open and empty, so
    // the lines are drawn as the patch they are: the hunks, highlighted.
    const body = patch === undefined ? undefined : diffHunks(patch)

    return ui.col({ key: `fileopen:${file.path}`, gap: 0, w: "full", minW: 0 }, [
      header,
      body === undefined
        ? ui.text("Loading…", { size: 11, color: "text-weaker", px: 8, py: 6 })
        : body === ""
          ? ui.text("No lines to show.", { size: 11, color: "text-weaker", px: 8, py: 6 })
          : ui.code({
              content: body,
              language: "diff",
              wrap: true,
              maxLines: DIFF_LINES,
              w: "full",
              minW: 0,
            }),
    ])
  }

  function renderCommitDetail(directory: string, commit: GitCommit, colorIndex: number, laneName?: string) {
    const key = `${directory}:${commit.hash}`
    const files = filesByKey.Get()[key]
    const opened = openFile.Get()[key]
    const refs = parseRefs(commit.refs)
    const laneTint = laneColor(colorIndex)
    const merge = mergeInfo(commit)

    return ui.frame(
      {
        key: `detail:${commit.hash}`,
        h: detailHeight(directory, commit),
        w: "full",
        minW: 0,
        fill: "surface-2",
        // The lane's own colour down the edge, so the open box still says
        // which line of work it belongs to once its row is gone.
        border: laneTint,
        borderWidth: 1,
        radius: 6,
        pad: 10,
        gap: 8,
        clip: true,
      },
      [
        ui.row({ gap: 8, align: "start", w: "full" }, [
          // The full message, wrapped: this is the only place it now appears.
          ui.text(commit.message, { size: 13, weight: "bold", grow: 1, minW: 0, wrap: true, maxLines: 2 }),
          ui.button({
            text: "Close",
            size: "small",
            variant: "ghost-muted",
            onPress: () => closeDetail(directory),
          }),
        ]),
        ui.row({ gap: 6, align: "center", w: "full" }, [
          // The row carried these pills; it is hidden now, so they live here.
          ...refs.map((ref) => refPill(ref, laneTint)),
          // The author, in place of the hash: a face and a name say more than
          // seven characters of hex. The hash is still on the row and in the
          // context menu, for when it is the hash you actually want.
          avatarNode(directory, commit, 18),
          ui.text(commit.author, {
            size: 12,
            weight: "medium",
            color: "text-base",
            noWrap: true,
            truncate: true,
            help: commit.email === "" ? undefined : commit.email,
          }),
          ui.text(formatCommitDate(commit.date), { size: 12, color: "text-weak", noWrap: true }),
          merge === undefined ? null : mergePill(merge, commit, laneName),
          ui.box({ grow: 1, minW: 0 }),
          ...detailTotals(files),
          ui.text(commit.hash.slice(0, 7), { size: 11, mono: true, color: "text-weaker", noWrap: true }),
        ].filter(Boolean)),
        // The description, when the commit has one. It scrolls rather than
        // growing, so the box keeps the height the graph was told about.
        commit.body === ""
          ? null
          : ui.col({ w: "full", minW: 0, maxH: DETAIL_BODY_HEIGHT, scrollY: true, align: "start" }, [
              ui.text(commit.body, { size: 12, color: "text-weak", wrap: true, selectable: true }),
            ]),
        ui.divider(),
        files === undefined
          ? ui.text("Loading changes…", { size: 12, color: "text-weaker" })
          : files.length === 0
            ? ui.text("No file changes.", { size: 12, color: "text-weaker" })
            : ui.col(
                { gap: 2, grow: 1, minW: 0, w: "full", scrollY: true, align: "start" },
                files.map((file) => renderFileRow(directory, commit.hash, file, opened === file.path)),
              ),
      ].filter(Boolean),
    )
  }

  // --- Working tree --------------------------------------------------------

  /** The file's name alone; its folder is the quiet half, as VS Code's SCM list shows it. */
  function splitPath(path: string): { dir: string; file: string; folder: boolean } {
    // git reports an untracked folder whole, with its trailing slash.
    if (path.endsWith("/")) return { dir: "", file: path, folder: true }
    const cut = path.lastIndexOf("/")
    return cut === -1
      ? { dir: "", file: path, folder: false }
      : { dir: path.slice(0, cut + 1), file: path.slice(cut + 1), folder: false }
  }

  function renderStatusEntries(directory: string, status: GitStatus) {
    if (status.entries.length === 0) {
      return ui.text("No changes.", { color: "text-weaker", size: 12 })
    }
    const statByPath = new Map(getRepoCache(cacheStore.Get(), directory).diffstat.map((f) => [f.path, f]))

    return ui.col(
      { gap: 1, maxH: 240, scrollY: true },
      status.entries.map((entry) => {
        const staged = isStaged(entry.indexStatus)
        const { dir, file, folder } = splitPath(entry.path)
        const letter = entry.worktreeStatus === "?" ? "U" : entry.indexStatus === "." ? entry.worktreeStatus : entry.indexStatus
        const stat = statByPath.get(entry.path)
        return ui.row(
          {
            key: entry.path,
            gap: 6,
            align: "center",
            hoverGroup: true,
            px: 4,
            h: 26,
            radius: 4,
            hover: "surface-hover",
            hoverTransition: "instant",
            help: entry.path,
          },
          [
            // A staged file keeps a filled marker; the letter's colour says
            // what kind of change it is, which the marker never could.
            ui.box({ w: 14 }, [
              ui.text(letter, {
                size: 11,
                mono: true,
                weight: "bold",
                color: fileStatusColor(letter),
              }),
            ]),
            folder ? ui.icon("folder", { size: 14, color: "icon-weak" }) : ui.icon(`file:${file}`, { size: 14 }),
            // The name first and the folder after it, as the commit detail
            // lists them: the name is what is being looked for.
            ui.row({ grow: 1, minW: 0, gap: 6, align: "center" }, [
              ui.text(file, {
                size: 12,
                mono: true,
                color: staged ? "text-base" : "text-weak",
                weight: "medium",
                noWrap: true,
                shrink: false,
              }),
              dir === ""
                ? null
                : ui.text(dir, {
                    size: 12,
                    mono: true,
                    color: "text-weaker",
                    grow: 1,
                    minW: 0,
                    noWrap: true,
                    truncate: true,
                  }),
            ].filter(Boolean)),
            stat === undefined || stat.untracked || stat.binary
              ? null
              : ui.row({ gap: 5, align: "center", shrink: false }, [
                  ui.text(`+${stat.added}`, { size: 11, color: "status-success", tabular: true, noWrap: true }),
                  ui.text(`−${stat.removed}`, { size: 11, color: "status-danger", tabular: true, noWrap: true }),
                ]),
            // Only something git has never seen is worth offering to ignore:
            // a tracked file stays tracked whatever .gitignore says.
            entry.indexStatus !== "?"
              ? null
              : ui.button({
                  text: "Ignore…",
                  size: "small",
                  variant: "ghost-muted",
                  revealOnHover: true,
                  help: `Add ${entry.path} to .gitignore`,
                  onPress: (event: any) =>
                    void openIgnoreMenu(directory, entry.path, event?.x ?? 0, event?.y ?? 0),
                }),
            ui.button({
              text: staged ? "Unstage" : "Stage",
              size: "small",
              variant: staged ? "ghost-muted" : "outline",
              onPress: () =>
                void runWriteAction(directory, () =>
                  staged ? unstage(exec, directory, [entry.path]) : stage(exec, directory, [entry.path]),
                ),
            }),
          ].filter(Boolean),
        )
      }),
    )
  }

  /** Every branch, local then remote, the current one check-marked. */
  async function openBranchMenu(directory: string, status: GitStatus, branches: GitBranch[]) {
    const locals = branches.filter((b) => !b.remote)
    const remotes = branches.filter((b) => b.remote)
    const items: any[] = []

    if (locals.length > 0) {
      items.push({ kind: "group", title: "Local" })
      for (const branch of locals) {
        items.push({
          id: `b:${branch.name}`,
          title: branch.name,
          checked: branch.current,
          detail: branch.current ? `↑${status.ahead} ↓${status.behind}` : undefined,
        })
      }
    }
    if (remotes.length > 0) {
      if (items.length > 0) items.push({ kind: "separator" })
      items.push({ kind: "group", title: "Remote" })
      for (const branch of remotes) {
        items.push({ id: `b:${branch.name}`, title: branch.name, detail: "track" })
      }
    }
    items.push({ kind: "separator" }, { id: "new", title: "New branch…" })

    const picked = await Menu.OpenAsync({ anchorKey: "branch-switch", label: "Switch branch", minWidth: 240, items })
    if (!picked) return

    if (picked === "new") {
      const name = await Dialog.PromptAsync({ title: "New branch", placeholder: "feature/x" })
      if (name) void runWriteAction(directory, () => createBranch(exec, directory, name))
      return
    }

    const branch = branches.find((b) => b.name === picked.slice(2))
    if (!branch || branch.current) return
    // The open commit cannot outlive its branch.
    closeDetail(directory)
    void runWriteAction(directory, () => checkout(exec, directory, checkoutTarget(branch)))
  }

  function renderActions(directory: string, status: GitStatus, branches: GitBranch[]) {
    const stagedCount = status.entries.filter((e) => isStaged(e.indexStatus)).length
    const locals = branches.filter((b) => !b.remote)
    const remotes = branches.filter((b) => b.remote)

    const cards: any[] = [
      card([
        ui.row({ gap: 6, align: "center", w: "full" }, [
          sectionLabel("Branch", "branch", "avatar-blue"),
          ui.box({ grow: 1, minW: 0 }),
          ui.badge({ text: `${locals.length} local`, variant: "neutral" }),
          remotes.length > 0 ? ui.badge({ text: `${remotes.length} remote`, variant: "neutral" }) : null,
        ].filter(Boolean)),
        // The current branch is the control: pressing it opens the full list,
        // grouped and check-marked, which a flat select could not show.
        ui.row(
          {
            key: "branch-switch",
            gap: 8,
            align: "center",
            w: "full",
            h: 30,
            px: 8,
            radius: 6,
            fill: "surface-2",
            border: "border-weak",
            borderWidth: 1,
            hover: "surface-hover",
            press: "surface-press",
            hoverTransition: "instant",
            cursor: "pointer",
            menuTrigger: true,
            help: "Switch branch",
            onPress: () => void openBranchMenu(directory, status, branches),
          },
          [
            ui.icon("branch", { size: 13, color: "icon-weak" }),
            ui.text(status.detached ? "Detached HEAD" : status.branch ?? "(no branch)", {
              weight: "bold",
              size: 13,
              grow: 1,
              minW: 0,
              noWrap: true,
              truncate: true,
            }),
            status.ahead + status.behind > 0
              ? ui.badge({ text: `↑${status.ahead} ↓${status.behind}`, variant: "accent" })
              : null,
            ui.text("▾", { size: 11, color: "text-weaker" }),
          ].filter(Boolean),
        ),
        ui.row({ gap: 8 }, [
          ui.button({
            text: "New…",
            size: "small",
            variant: "outline",
            onPress: async () => {
              const name = await Dialog.PromptAsync({ title: "New branch", placeholder: "feature/x" })
              if (name) void runWriteAction(directory, () => createBranch(exec, directory, name))
            },
          }),
          ui.button({
            text: "Delete…",
            size: "small",
            variant: "outline",
            onPress: async () => {
              const name = await Dialog.PromptAsync({ title: "Delete branch", placeholder: "feature/x" })
              if (!name) return
              const ok = await Dialog.ConfirmAsync({
                title: "Delete branch",
                body: `Delete "${name}"?`,
                destructive: true,
              })
              if (ok) void runWriteAction(directory, () => deleteBranch(exec, directory, name, false))
            },
          }),
        ]),
      ]),
      card([
        ui.row(
          { gap: 6, align: "center", w: "full" },
          [
            sectionLabel("Changes", "edit", stagedCount > 0 ? "status-success" : "status-warning"),
            status.entries.length > 0
              ? ui.badge({
                  text: stagedCount > 0 ? `${stagedCount}/${status.entries.length}` : String(status.entries.length),
                  variant: stagedCount > 0 ? "accent" : "neutral",
                })
              : null,
            ui.box({ grow: 1, minW: 0 }),
            status.entries.length > stagedCount
              ? ui.button({
                  text: "Stage all",
                  size: "small",
                  variant: "outline",
                  onPress: () => void runWriteAction(directory, () => stageAll(exec, directory)),
                })
              : null,
            stagedCount > 0
              ? ui.button({
                  text: "Unstage all",
                  size: "small",
                  variant: "ghost-muted",
                  onPress: () => void runWriteAction(directory, () => unstageAll(exec, directory)),
                })
              : null,
          ].filter(Boolean),
        ),
        renderStatusEntries(directory, status),
        ui.divider(),
        ui.button({
          text: commitButtonLabel(status),
          icon: "check",
          variant: "primary",
          disabled: status.entries.length === 0,
          help: commitButtonHelp(status),
          onPress: () => void startCommit(directory),
        }),
      ]),
      card([
        sectionLabel("Sync", "sync", status.ahead + status.behind > 0 ? "avatar-cyan" : "icon-weak"),
        ui.row({ gap: 8 }, [
          ui.button({ text: "Push", onPress: () => void runWriteAction(directory, () => push(exec, directory)) }),
          ui.button({ text: "Pull", onPress: () => void runWriteAction(directory, () => pull(exec, directory)) }),
        ]),
        ui.button({
          text: "Force push…",
          size: "small",
          variant: "danger",
          onPress: async () => {
            const ok = await Dialog.ConfirmAsync({
              title: "Force push",
              body: "Force-push with lease to the remote?",
              destructive: true,
            })
            if (ok) void runWriteAction(directory, () => push(exec, directory, { force: true }))
          },
        }),
      ]),
      renderIgnoreCard(directory),
    ]

    return ui.col({ gap: 12, w: "full" }, cards)
  }

  ctx.AddDialog({
    id: "commit",
    title: "Commit",
    size: "tall",
    render: (view: any) => {
      const directory = commitTarget
      const status = directory === undefined ? undefined : getRepoCache(cacheStore.Get(), directory).status
      const counts = status === undefined ? undefined : countChanges(status)
      const problem = subjectProblem(titleEditor.Text())
      const busy = generating.Get()
      const canCommit = titleEditor.Text().trim() !== "" && !busy

      const length = titleEditor.Text().trim().length
      const over = length > SUBJECT_LIMIT

      return view.Memo(
        "commit-dialog",
        [titleEditor.Version(), bodyEditor.Version(), directory, cacheStore.Version(), generating.Version()].join(":"),
        () =>
          ui.col({ gap: 14, w: "full" }, [
            // What is about to happen, before the fields that decide how.
            counts === undefined
              ? null
              : ui.frame(
                  {
                    direction: "row",
                    gap: 8,
                    align: "center",
                    w: "full",
                    minW: 0,
                    px: 10,
                    h: 34,
                    radius: 6,
                    fill: "surface-2",
                  },
                  [
                    ui.icon("branch", { size: 13, color: "avatar-blue" }),
                    ui.text(status?.detached ? "detached HEAD" : status?.branch ?? "", {
                      size: 12,
                      weight: "semibold",
                      color: "text-base",
                      noWrap: true,
                      truncate: true,
                      minW: 0,
                    }),
                    ui.box({ grow: 1, minW: 0 }),
                    ui.icon(counts.staged > 0 ? "check" : "edit", {
                      size: 12,
                      color: counts.staged > 0 ? "status-success" : "status-warning",
                    }),
                    ui.text(
                      counts.staged > 0
                        ? `${counts.staged} staged`
                        : `${counts.total} change${counts.total === 1 ? "" : "s"}, all staged first`,
                      { size: 12, color: "text-weak", noWrap: true, shrink: false },
                    ),
                  ],
                ),

            ui.col({ gap: 5, w: "full" }, [
              ui.row({ gap: 6, align: "center", w: "full" }, [
                ui.text("Title", { size: 11, weight: "semibold", color: "text-weaker" }),
                ui.box({ grow: 1, minW: 0 }),
                // The subject's length, said quietly until it is a problem.
                length === 0
                  ? null
                  : ui.text(`${length}/${SUBJECT_LIMIT}`, {
                      size: 11,
                      tabular: true,
                      color: over ? "status-warning" : "text-weaker",
                      noWrap: true,
                    }),
              ].filter(Boolean)),
              ui.field({
                key: "commit-title",
                editor: titleEditor,
                placeholder: "What this commit does, in one line",
                readOnly: busy,
                invalid: over,
                onSubmit: () => submitCommit(),
              }),
              problem === undefined || length === 0 || over
                ? null
                : ui.text(problem, { size: 11, color: "status-warning", px: 2 }),
            ].filter(Boolean)),

            ui.col({ gap: 5, w: "full", grow: 1, minH: 0 }, [
              ui.row({ gap: 6, align: "center", w: "full" }, [
                ui.text("Description", { size: 11, weight: "semibold", color: "text-weaker" }),
                ui.box({ grow: 1, minW: 0 }),
                ui.text("optional", { size: 11, color: "text-weaker", noWrap: true }),
              ]),
              ui.field({
                key: "commit-body",
                editor: bodyEditor,
                multiline: true,
                placeholder: "Why the change was made, and anything the title has no room for.",
                readOnly: busy,
                h: 140,
                keys: ["Mod+Enter"],
                onSubmit: () => submitCommit(),
              }),
            ]),

            // Its own row: it rewrites both fields above, so it belongs under
            // them rather than beside one of their labels.
            ui.button({
              text: busy ? "Writing the message…" : "Write both from the diff",
              icon: "sparkle",
              size: "small",
              variant: "outline",
              w: "full",
              disabled: busy || directory === undefined || status?.entries.length === 0,
              help: busy ? undefined : "Reads the patch this commit will contain, with the app's own model",
              onPress: () => void generateMessage(directory!),
            }),

            ui.divider(),
            ui.row({ gap: 8, w: "full", align: "center" }, [
              ui.text(busy ? "The fields are held while it writes" : "Enter commits · Mod+Enter from the description", {
                size: 11,
                color: "text-weaker",
                grow: 1,
                minW: 0,
                noWrap: true,
                truncate: true,
              }),
              ui.button({ text: "Cancel", size: "small", variant: "ghost-muted", onPress: () => Dialog.Close() }),
              ui.button({
                text: "Commit",
                icon: "check",
                size: "small",
                variant: "primary",
                disabled: !canCommit,
                help: canCommit ? undefined : busy ? "Waiting for the message" : "A title is required",
                onPress: () => submitCommit(),
              }),
            ]),
          ].filter(Boolean)),
      )
    },
  })

  ctx.AddPanel({
    id: "main",
    title: "Source Control",
    icon: "branch",
    render: (view: any, props: { directory: string; width: number }) => {
      startPolling(props.directory)
      const cache: RepoCache = getRepoCache(cacheStore.Get(), props.directory)
      const layout = layoutFor(props.width)
      const version = [
        props.directory,
        cacheStore.Version(),
        selection.Version(),
        filesByKey.Version(),
        patchByFile.Version(),
        openFile.Version(),
        ghAvatars.Version(),
        ignoreByDir.Version(),
        selfIdentity.Version(),
        // An image landing is not a store change, so the memo would hold a
        // frame of placeholders forever without this.
        avatarLoadState(props.directory),
        layout.stacked,
        layout.showAuthor,
        layout.showAuthorName,
        layout.showDate,
        layout.dateWidth,
        layout.sidebarWidth,
      ].join(":")

      return view.Memo("source-control", version, () => {
        if (cache.commits.length === 0 && cache.updatedAt === 0) {
          return ui.col({ pad: 16, gap: 8 }, [ui.text("Loading repository…", { color: "text-weak" })])
        }
        if (cache.commits.length === 0) {
          return ui.col({ pad: 16, gap: 8 }, [ui.text("No commits yet.", { color: "text-weak" })])
        }

        const history = renderHistory(props.directory, cache.status, cache.commits, layout)
        const actions = renderActions(props.directory, cache.status, cache.branches)

        if (layout.stacked) {
          return ui.col({ w: "full", h: "full", gap: 12, pad: 12, fill: "bg-weak", scrollY: true }, [
            history,
            actions,
          ])
        }
        return ui.row({ w: "full", h: "full", gap: 12, pad: 12, fill: "bg-weak" }, [
          history,
          ui.col({ w: layout.sidebarWidth, h: "full", scrollY: true }, [actions]),
        ])
      })
    },
  })

  return {
    cacheStore,
    refresh,
    startPolling,
    startCommit,
    /** Opens the commit dialog with a message already being written for it. */
    startCommitWithMessage: (directory: string) => {
      startCommit(directory)
      void generateMessage(directory)
    },
    avatarFor,
    avatarLoadState,
    push: (directory: string) => runWriteAction(directory, () => push(exec, directory)),
    pull: (directory: string) => runWriteAction(directory, () => pull(exec, directory)),
  }
}
