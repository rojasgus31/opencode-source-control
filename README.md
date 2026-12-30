# Source Control for OpenCode

A Source Control panel for the OpenCode Desktop app: the commit graph, the working
tree and the git actions you reach for, drawn in your own theme rather than a
second window's.

> Status: local git and pull-request review work. Issues are next.

## What it does

**The graph.** Every branch gets a lane, every lane a colour from your theme's
own palette, and a legend above the table names each lane after the branch at its
tip — so a commit in the middle of the list still says which branch it is on. The
lines are squared rather than curved, as VS Code's graph draws them.

**A commit.** Click one and its row becomes its detail: the subject, the
description, the author's face and the refs it carries. Its files are listed with
their status, their type icon and their `+N −M`, and a file's diff loads only when
you open it — never the whole commit upfront. Hovering a row gives the same thing
as a card, for when you only want to look.

**The working tree.** Stage and unstage a file or everything, discard, and commit
through a dialog that takes a **title and a description** — assembled into the
shape `git log` reads back. It tells you what it will commit before it does: the
staged count, or that it will stage everything first, and which branch it lands
on.

**A message written for you.** Press **Generate** in the commit dialog (or the
sparkle beside Commit in the pill's popover) and the title and description are
written from the diff — whatever is staged, or everything when nothing is, which
is the same choice committing itself makes. It goes through `opencode run`, so it
uses whichever model and credentials the app is already set to and this plugin
never holds a key. Both fields stay editable; nothing commits until you say so.

**Branches and remotes.** Switch, create, delete, pull, push, force-push with a
confirmation, and cherry-pick, revert or reset from a commit's context menu.

**.gitignore.** An untracked file offers to be ignored, with the rules that would
cover it — the file, every file of its kind, the folder holding it — each
anchored to the repository root. The panel shows the file as it reads, comments
in place, and any rule can be removed on its own.

**Pull requests**, in a panel of their own. Every open one with its author's
face, its branches, its review decision and its checks, each reading as what it
is rather than as GitHub's constants. Open one and you get its description, its
changed files — the same rows, the same lazy per-file diffs — and the whole
conversation: every review and comment, with who left it and what they decided.

Then review it without leaving the editor: **Approve**, **Request changes**,
**Review comment** (a review that neither approves nor blocks) or a plain
**Comment** on the conversation. Requesting changes asks first, since it blocks
the pull request. A draft takes no review and says so rather than failing.

**A pill above the composer** with the branch, what there is to pull and push,
and a popover grouping the changes as Staged, Changed and Untracked, with the
latest commit beneath them.

## Install

Add the package to your `opencode.json`:

```json
{
  "plugins": [
    "opencode-source-control@git+https://github.com/rojasgus31/opencode-source-control.git"
  ]
}
```

Then restart OpenCode Desktop. The panel appears as **Source Control** in the
session's side region, and a branch pill above the composer.

To work on it instead, clone it anywhere and point at the folder:

```json
{
  "plugins": ["/absolute/path/to/opencode-source-control"]
}
```

### Options

Generated messages use the app's current model. To spend a cheaper one on them,
or to run them through a leaner agent, give the plugin entry its options:

```json
{
  "plugins": [
    {
      "package": "opencode-source-control@git+https://github.com/rojasgus31/opencode-source-control.git",
      "options": { "model": "anthropic/claude-haiku-5-5", "agent": "build" }
    }
  ]
}
```

### What it needs

- **OpenCode Desktop** — the panel is a GUI plugin and does nothing in the TUI.
- **git** on your `PATH`. Every read is a plain `git` invocation; nothing is
  reimplemented.
- **`opencode` on your `PATH`** — only for generated commit messages. Each one is
  one `opencode run --archived` with the diff; the app's cached system prompt is
  re-read per press, so it is cheap but not free.
- **Two capabilities**, which the app will ask you to grant: `process`, to run
  git at all, and `workspace-write`, to write `.gitignore`.
- **[`gh`](https://cli.github.com), signed in** (`gh auth login`) — for the Pull
  Requests panel, and to resolve commit authors' avatars. Without it the panel
  says so, and commit authors fall back to an initials circle in a colour of
  your theme. No token is stored by this plugin; every GitHub call goes through
  your own `gh`.

## Privacy

Everything runs locally. The one network call is `gh api
repos/{owner}/{repo}/commits` to resolve avatars, through your own signed-in
`gh`; each commit is looked up once and remembered, so polling does not repeat
it. No token is stored by this plugin, and nothing is sent anywhere else.

## Development

```sh
bun test gui          # 382 tests
```

Types come from the host, so `tsc` reports errors for the injected globals; a
transpile check is the useful one:

```sh
bun -e 'new Bun.Transpiler({loader:"ts"}).transformSync(await Bun.file("gui/panel.ts").text())'
```

The pure logic — parsing git's output, laying out lanes, wording, formatting — is
tested; the rendering is not, since it takes a running host to see. `gui/git/`
runs and parses git and `gh`, `gui/graph/` lays out the lanes, `gui/panel.ts`
draws the graph and `gui/pulls.ts` the pull requests.

## Licence

MIT.
