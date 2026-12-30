# OpenCode GitHub/Source-Control Panel — Design

## Intent

A Desktop GUI plugin for OpenCode that gives a VS Code-like Source Control
experience: a themeable commit graph (colors, lanes, branches) plus full
local git actions, plus the GitHub layer (PRs, issues, checks) that VS
Code's "GitHub Pull Requests and Issues" extension provides. Built because
no existing community plugin does this; the closest (`oc-git`) only shows
branch/ahead-behind counts.

## Goals

- Commit graph view matching VS Code's Source Control Graph/Git Graph look:
  colored branch lanes, commit dots, ref badges — themed via OpenCode's
  semantic color tokens, not hardcoded hex values.
- Full local git actions: stage/unstage, commit, push/pull, checkout
  branch or commit, create/delete branch.
- GitHub layer: OAuth device-flow sign-in; PR tree (mine/assigned/repo);
  PR detail with file diffs, inline review comments, approve/request
  changes/merge; commit/PR check status badges; issues list with
  commit/PR linking; "create PR from this branch"; branch decoration for
  PR membership.
- Background polling so status/checks/PRs stay fresh without manual
  refresh, shared across open windows.

## Non-goals (v1)

- Interactive rebase UI, merge-conflict resolution UI, submodules.
- Multi-remote support beyond `origin`.
- GitHub Enterprise custom domains (stretch, not v1).

## Anti-goals

- Don't become a general-purpose code editor — reuse the platform's
  built-in `ui.diffView`/`ui.codeView`/`ui.fileTree`, don't build our own.
- Never store a GitHub token outside the OS keychain.
- Never force-push, delete a branch, or rewrite history without an
  explicit confirm dialog.

## Constraints

- GUI plugins can't load native binaries, so all git access goes through
  spawning the system `git` CLI (`process` capability) and parsing its
  output — not a native git library.
- GitHub API access needs `network` (HTTPS calls) and `secrets` (keychain
  token storage) capabilities.
- The GUI plugin API is "experimental" (contract `1.22`) per OpenCode's
  own docs — expect to track contract bumps.

## Approaches considered

| Approach | Tradeoff |
|---|---|
| A. Window-half only | Simplest, but background polling only runs while a window is open, and multiple windows on the same repo would double-poll GitHub. |
| **B. Window half + app half (chosen)** | App half (one per process) owns polling + shared cache; window halves render and dispatch actions. Slightly more wiring, but correct behavior with multiple windows and friendlier to GitHub rate limits. |
| C. Separate server plugin + RPC | Most "proper" separation and reusable by a future TUI version, but adds a second runtime and capability surface not needed for a GUI-only plugin today. |

Decision: **B**, confirmed with the user. If a TUI version is ever wanted,
migrate the app-half logic into a server part behind an RPC contract.

## Decided design

- **Package**: `opencode-github-panel`, GUI-only (`./gui-experimental`
  pointing at `gui/plugin.toml`), no server part for v1.
- **Capabilities**: `process`, `network`, `secrets`.
- **State**: `Store.Value`/`App.*DataFileAsync` for the shared cache (repo
  status, PR/issue/check snapshots); app half polls on an interval with
  backoff; window halves subscribe via a signal and re-render.
- **Graph rendering**: custom lane-assignment algorithm (one lane per
  active branch at each commit, like `git log --graph`), drawn with
  `ui.canvas` (lines for lanes, circles for commits), colors pulled from a
  rotating set of theme accent tokens so the palette matches whatever
  OpenCode theme is active. Commit list rendered with `ui.table`/
  `ui.virtualList` alongside it (message, author, date, ref badges).
- **Local git actions**: parsed `git` CLI output (porcelain/log formats),
  destructive actions (push --force, branch delete, hard reset) gated
  behind `ui.dialog.confirm`.
- **GitHub auth**: OAuth device-flow (no client secret required), token
  in OS keychain via the `secrets` capability.
- **GitHub data**: REST calls for PRs/issues/checks; diffs reuse
  `ui.diffView`.
- **Surfaces**: an `AddPanel` side-tab for the full graph + PR/issue views,
  plus a small status pill (branch, ahead/behind, dirty count) via
  `AddSlot`/`AddComposerPill`, similar in spirit to `oc-git` but feeding
  the same shared cache.
- **Theming**: every custom-drawn element (lanes, badges, status colors)
  uses `context.theme`/semantic tokens exclusively.

## Left to the builder

- Exact polling intervals/backoff curve and pagination limits for large
  repos or PR lists.
- Exact keybindings and command/palette naming.
- Icon choices (custom SVGs under `icons/`).
- Exact color-cycle mapping from theme tokens to graph lanes.

## Phasing (since "all six" GitHub features were requested at once)

1. Scaffold the plugin, register it, local git actions + graph view
   working end-to-end.
2. GitHub auth + PR tree + PR detail + checks badges.
3. Issues list + commit/PR-issue linking + "create PR from branch" +
   branch decoration.
