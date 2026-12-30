# Phase 1: Local Git Actions + Commit Graph — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a working Desktop GUI plugin panel that shows a themed, VS
Code-style commit graph and supports stage/unstage/commit/push/pull/
checkout/branch create-delete, with no GitHub features yet.

**Architecture:** Single GUI-only plugin package (`opencode-github-panel`).
Git access is isolated behind a small `GitExecutor` interface so parsing
and lane-assignment logic are pure, unit-testable functions; only the
thin host adapter (window/app half) touches the real `Process` service.
App half owns background polling and the shared cache; window half
renders.

**Tech Stack:** TypeScript, Bun test runner, `@opencode/plugin`
(GUI/`gui-experimental`), `@opencode/ui`.

**Spec:** `../design.md` (this directory's parent) — sections "Decided
design" and "Phasing" (phase 1 scope).

## Global Constraints

- Capabilities declared in `plugin.toml` for this phase: `["process"]`
  only (`network`/`secrets` are added in the Phase 2 plan).
- No native binaries — all git access goes through spawning the `git`
  CLI and parsing stdout/stderr.
- Every color in rendered UI comes from `context.theme`/semantic tokens;
  no hardcoded hex values.
- Destructive actions (force push, branch delete) must go through
  `ui.dialog.confirm` before executing.
- Target `ES2021`, every file under 2 MiB (per GUI plugin platform limits).

## Review Focus

- Push rejected as non-fast-forward: the panel must show a clear error,
  not crash or silently no-op.
- Commit attempted with nothing staged: the Commit action is disabled or
  returns a clear message, never a raw git error dump.
- Checking out a commit (not a branch) leaves HEAD detached: the panel
  must render a "detached HEAD" state instead of blank/crashing.
- A merge commit (2+ parents) appears in the log: lane assignment must
  still place it on one row with correct multi-parent connector lines.
- A fresh repo with zero commits: status/log calls return an empty
  result, and the panel shows an empty state, not an error.

---

### Task 1: Package scaffold and registration

**Files:**
- Create: `plugins/opencode-github-panel/package.json`
- Create: `plugins/opencode-github-panel/gui/plugin.toml`
- Create: `plugins/opencode-github-panel/gui/tsconfig.json`
- Create: `plugins/opencode-github-panel/gui/init.ts`

**Interfaces:**
- Produces: a loadable plugin with id `github-panel` and one command
  `github-panel.open` that shows a toast, so later tasks can replace the
  toast with real UI without touching scaffold files.

- [ ] **Step 1: Write `package.json`** with `name: "opencode-github-panel"`,
  `type: "module"`, `exports: { ".": "./gui/plugin.toml" }` is wrong for
  this layout — use `exports: { "./gui-experimental": "./gui/plugin.toml" }`,
  and `files: ["gui"]`.

- [ ] **Step 2: Write `gui/plugin.toml`** with `id = "github-panel"`,
  `name = "GitHub Panel"`, `version = "0.1.0"`, `contract = "1.22"`,
  `entry = "init.ts"`, `capabilities = ["process"]`.

- [ ] **Step 3: Write `gui/tsconfig.json`** extending
  `@opencode/plugin/gui-experimental/tsconfig.json`.

- [ ] **Step 4: Write `gui/init.ts`** exporting
  `plugin.defineWindow((ctx) => { ctx.AddCommand({ id: "open", title: "GitHub Panel: Open", slash: { name: "github-panel" }, run: () => ctx.GetService("Layout")... }) })`
  — for this task, `run` just calls
  `ctx.ui?.toast?.show?.(...)` equivalent (use whatever toast/notification
  call the fetched `AddCommand`/host API exposes) with message
  `"GitHub Panel loaded"`.

- [ ] **Step 5: Register the plugin** by adding the absolute path to
  `plugins/opencode-github-panel` in the global `opencode.json`'s
  `plugins` array.

- [ ] **Step 6: Manual verification** — launch
  `opencode-desktop --plugin-dir plugins/opencode-github-panel` (or run
  the normal desktop app with the registration from Step 5), run the
  `GitHub Panel: Open` command from the palette, confirm the toast
  appears.

- [ ] **Step 7: Commit**

```bash
git add plugins/opencode-github-panel
git commit -m "feat(github-panel): scaffold GUI plugin"
```

---

### Task 2: Git read parsing (log, status, branches)

**Files:**
- Create: `plugins/opencode-github-panel/gui/types.ts`
- Create: `plugins/opencode-github-panel/gui/git/executor.ts`
- Create: `plugins/opencode-github-panel/gui/git/read.ts`
- Test: `plugins/opencode-github-panel/gui/git/read.test.ts`

**Interfaces:**
- Produces (`types.ts`): `GitCommit { hash: string; parentHashes: string[]; refs: string[]; author: string; date: string; message: string }`,
  `GitBranch { name: string; current: boolean }`,
  `GitStatusEntry { path: string; indexStatus: string; worktreeStatus: string }`,
  `GitStatus { branch: string | null; detached: boolean; ahead: number; behind: number; entries: GitStatusEntry[] }`.
- Produces (`executor.ts`): `type GitExecutor = (args: string[], cwd: string) => Promise<{ stdout: string; stderr: string; code: number }>`.
- Produces (`read.ts`): `parseLog(stdout: string): GitCommit[]`,
  `parseStatus(stdout: string): GitStatus`,
  `parseBranches(stdout: string): GitBranch[]`,
  `getLog(exec: GitExecutor, cwd: string, limit?: number): Promise<GitCommit[]>`,
  `getStatus(exec: GitExecutor, cwd: string): Promise<GitStatus>`,
  `getBranches(exec: GitExecutor, cwd: string): Promise<GitBranch[]>`.
- Consumes: nothing outside this task.

- [ ] **Step 1: Write failing tests** in `read.test.ts` covering:
  `parseLog` on a fixture string built with
  `git log --format="%H|%P|%D|%an|%ad|%s" --date=iso-strict` output for
  (a) a linear 3-commit history, (b) a merge commit with two parents,
  (c) empty stdout (fresh repo) returning `[]`.
  `parseStatus` on `git status --porcelain=v2 --branch` fixture output
  for (a) clean branch with ahead/behind numbers, (b) a few
  staged/unstaged entries, (c) detached HEAD output (no `# branch.head`
  oid line format), asserting `detached: true` and `branch: null`.
  `parseBranches` on `git branch --format="%(refname:short)|%(HEAD)"`
  fixture output, asserting `current: true` only on the `*`-marked line.

- [ ] **Step 2: Run tests, verify they fail** — `bun test git/read.test.ts`,
  expect "parseLog is not defined" (or similar).

- [ ] **Step 3: Implement** `types.ts`, `executor.ts`, and the four
  `parse*`/`get*` functions above. `getLog`/`getStatus`/`getBranches` call
  `exec` with the exact git argv implied by Step 1's fixtures and pipe
  `stdout` through the matching `parse*` function.

- [ ] **Step 4: Run tests, verify they pass** — `bun test git/read.test.ts`.

- [ ] **Step 5: Commit**

```bash
git add plugins/opencode-github-panel/gui/types.ts plugins/opencode-github-panel/gui/git/executor.ts plugins/opencode-github-panel/gui/git/read.ts plugins/opencode-github-panel/gui/git/read.test.ts
git commit -m "feat(github-panel): parse git log/status/branches"
```

---

### Task 3: Git write actions

**Files:**
- Create: `plugins/opencode-github-panel/gui/git/write.ts`
- Test: `plugins/opencode-github-panel/gui/git/write.test.ts`

**Interfaces:**
- Consumes: `GitExecutor` from Task 2's `executor.ts`.
- Produces: `stage(exec, cwd, paths: string[]): Promise<void>`,
  `unstage(exec, cwd, paths: string[]): Promise<void>`,
  `commit(exec, cwd, message: string): Promise<void>`,
  `push(exec, cwd, opts?: { force?: boolean }): Promise<void>`,
  `pull(exec, cwd): Promise<void>`,
  `checkout(exec, cwd, ref: string): Promise<void>`,
  `createBranch(exec, cwd, name: string, from?: string): Promise<void>`,
  `deleteBranch(exec, cwd, name: string, force?: boolean): Promise<void>`.
  Each throws `GitCommandError { args: string[]; stderr: string; code: number }`
  (defined in this file) when `code !== 0`.

- [ ] **Step 1: Write failing tests** in `write.test.ts` using a fake
  `GitExecutor` that records every call's `args`/`cwd` and returns a
  configurable `{ stdout, stderr, code }`. Assert the exact argv each
  function sends, e.g. `commit` sends
  `["commit", "-m", message]`; `push` with `force: true` sends
  `["push", "--force-with-lease"]`; `deleteBranch(force: false)` sends
  `["branch", "-d", name]` and `force: true` sends `["branch", "-D", name]`.
  Add one test per function asserting it throws `GitCommandError` when the
  fake executor returns `code: 1`.

- [ ] **Step 2: Run tests, verify they fail.**

- [ ] **Step 3: Implement** the eight functions and `GitCommandError`
  exactly matching the argv asserted in Step 1.

- [ ] **Step 4: Run tests, verify they pass.**

- [ ] **Step 5: Commit**

```bash
git add plugins/opencode-github-panel/gui/git/write.ts plugins/opencode-github-panel/gui/git/write.test.ts
git commit -m "feat(github-panel): local git write actions"
```

---

### Task 4: Commit graph lane assignment

**Files:**
- Create: `plugins/opencode-github-panel/gui/graph/lanes.ts`
- Test: `plugins/opencode-github-panel/gui/graph/lanes.test.ts`

**Interfaces:**
- Consumes: `GitCommit` from Task 2's `types.ts`.
- Produces: `Lane { hash: string; column: number; colorIndex: number; parentConnections: Array<{ parentHash: string; column: number }> }`,
  `assignLanes(commits: GitCommit[], paletteSize: number): Lane[]`
  — `commits` ordered newest-first (as from `getLog`); `colorIndex` is
  `0..paletteSize-1`, deterministic per branch lineage (same column tends
  to keep the same color until it's freed and reused).

- [ ] **Step 1: Write failing tests** in `lanes.test.ts` for: (a) linear
  3-commit history → all on column 0; (b) one branch + merge (4 commits:
  base, feature, mainline-continue, merge with 2 parents) → feature commit
  gets column 1, merge commit's `parentConnections` has two entries; (c)
  two diverged branches with no merge → two distinct columns, never
  reusing a column while both tips are still open; (d) empty `commits`
  array → returns `[]`.

- [ ] **Step 2: Run tests, verify they fail.**

- [ ] **Step 3: Implement `assignLanes`.** One line on approach: walk
  commits newest-first, keep a list of "open" columns each holding the
  hash they're waiting for (initially the first commit's column 0 waiting
  for itself); when a commit is found matching an open column's waited
  hash, assign that column and replace the wait with its first parent,
  inserting any additional parents (merge) into new columns; when a
  column's wait is never matched by a later commit in this slice, leave
  it open (truncated history case (d) handled by the empty-array check).

- [ ] **Step 4: Run tests, verify they pass.**

- [ ] **Step 5: Commit**

```bash
git add plugins/opencode-github-panel/gui/graph/lanes.ts plugins/opencode-github-panel/gui/graph/lanes.test.ts
git commit -m "feat(github-panel): commit graph lane assignment"
```

---

### Task 5: Host Process adapter + app-half polling

**Files:**
- Create: `plugins/opencode-github-panel/gui/git/host-executor.ts`
- Create: `plugins/opencode-github-panel/gui/app.ts`
- Modify: `plugins/opencode-github-panel/gui/plugin.toml` (add `app = "app.ts"`,
  add `[[stores]]` with `name = "repo-cache"`)

**Interfaces:**
- Consumes: `GitExecutor` type (Task 2), `getLog`/`getStatus`/`getBranches`
  (Task 2), `GitCommandError` (Task 3).
- Produces: `createHostExecutor(ctx): GitExecutor` (wraps the real
  `Process` host service — look up its exact spawn method in the plugin
  API reference before implementing; this task's step 3 is the one place
  that needs it), and from `app.ts`: a `Store.Value`-backed `repo-cache`
  holding `{ status: GitStatus; commits: GitCommit[]; branches: GitBranch[]; updatedAt: number }`
  per watched directory, refreshed every 5s while a window is open,
  reachable by window halves via `Contracts.Provide("github-panel.cache", ...)`.

- [ ] **Step 1: Implement `createHostExecutor`** using `ctx.GetService("Process")`
  (confirm exact method name/signature from the plugin API reference
  doc before writing this) to spawn `git` with given args/cwd and resolve
  `{ stdout, stderr, code }`.

- [ ] **Step 2: Implement `app.ts`** with `plugin.defineApp((ctx) => {...})`:
  on start, read the active workspace directory, poll `getStatus`/`getLog`/
  `getBranches` via the host executor every 5 seconds, write results to
  `Store.Value("repo-cache", ...)`, and provide them through
  `Contracts.Provide("github-panel.cache", () => latestCache)`.

- [ ] **Step 3: Manual verification** — with the Task 1 registration in
  place and `app = "app.ts"` added, launch OpenCode Desktop on a real git
  repo, open `opencode-desktop --plugin-index`, confirm the plugin's app
  half is listed as running; add a log line temporarily (removed after
  verifying) to confirm `Store.Value("repo-cache")` updates every 5s.

- [ ] **Step 4: Commit**

```bash
git add plugins/opencode-github-panel/gui/git/host-executor.ts plugins/opencode-github-panel/gui/app.ts plugins/opencode-github-panel/gui/plugin.toml
git commit -m "feat(github-panel): host git executor and background polling"
```

---

### Task 6: Panel UI — graph, commit list, actions

**Files:**
- Create: `plugins/opencode-github-panel/gui/panel.ts`
- Modify: `plugins/opencode-github-panel/gui/init.ts` (replace the Task 1
  toast command with `ctx.AddPanel({ id: "main", title: "Source Control", render: panelRender })`)

**Interfaces:**
- Consumes: `Lane`/`assignLanes` (Task 4), `Contracts.Use("github-panel.cache")`
  (Task 5), `stage`/`unstage`/`commit`/`push`/`pull`/`checkout`/
  `createBranch`/`deleteBranch` (Task 3), `createHostExecutor` (Task 5).
- Produces: `panelRender(view, props)` matching the `AddPanel.render`
  signature, exported for Task 7 to reuse the same cache subscription
  pattern.

- [ ] **Step 1: Implement the graph** inside `panelRender` using
  `ui.canvas` to draw one line per `Lane.parentConnections` entry and one
  circle per commit, with `stroke`/`fill` colors picked from
  `context.theme`'s accent tokens indexed by `Lane.colorIndex % paletteSize`
  (never a literal hex value).

- [ ] **Step 2: Implement the commit list** next to the graph with
  `ui.table` (or `ui.virtualList` if the repo's log is long): columns for
  message, author, date, and ref badges (`ui.badge`) from `GitCommit.refs`.

- [ ] **Step 3: Implement the action row**: stage/unstage buttons per
  `GitStatusEntry` row, a commit message `ui.field` + "Commit" button
  (disabled when no entries are staged — Review Focus item 2), Push/Pull
  buttons (Push with `force` behind a secondary "Force push" button that
  opens `ui.dialog.confirm` first — Review Focus item 1's error surfaces
  here via a toast on `GitCommandError`), and a branch switcher
  (`ui.select` of `GitBranch[]` calling `checkout`, with "New branch..."
  and delete-with-confirm actions for create/delete).

- [ ] **Step 4: Implement empty and detached-HEAD states** — Review Focus
  items 3 and 5: when `GitStatus.detached` is true, show "Detached HEAD at
  `<short hash>`" instead of a branch name; when `commits.length === 0`,
  render an empty-state message instead of the graph/table.

- [ ] **Step 5: Manual verification** — open the panel in OpenCode
  Desktop on a repo with uncommitted changes and at least one merge
  commit in its history; confirm staging, committing, pushing, pulling,
  checkout, and branch create/delete all work and the graph renders
  correctly colored branch lanes through the merge.

- [ ] **Step 6: Commit**

```bash
git add plugins/opencode-github-panel/gui/panel.ts plugins/opencode-github-panel/gui/init.ts
git commit -m "feat(github-panel): source control panel UI"
```

---

### Task 7: Status pill

**Files:**
- Modify: `plugins/opencode-github-panel/gui/init.ts` (add
  `ctx.AddComposerPill({...})`)

**Interfaces:**
- Consumes: `Contracts.Use("github-panel.cache")` (Task 5).

- [ ] **Step 1: Implement the pill** showing
  `${branch ?? "detached"} · ↑${ahead} ↓${behind}` and, when
  `entries.length > 0`, a dirty-count badge; clicking it opens the Task 6
  panel via `Layout.OpenPanel("main")`.

- [ ] **Step 2: Manual verification** — confirm the pill updates within
  5 seconds of an external `git commit`/`git push` run outside OpenCode,
  and that clicking it opens the panel.

- [ ] **Step 3: Commit**

```bash
git add plugins/opencode-github-panel/gui/init.ts
git commit -m "feat(github-panel): composer status pill"
```
