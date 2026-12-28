# rex-tracker

[![Tests](https://github.com/mgarabed/rex-tracker/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/mgarabed/rex-tracker/actions/workflows/test.yml)

A [beads](https://github.com/gastownhall/beads) (`bd`) issue board for the [Rex](https://www.superlogical.com/rex) terminal.
Kick off agents in new tabs, and see which one needs you, what's ready, and what's blocked.

It sits in a pane next to your agents, and shows which of them is on which issue.

![An agent's item turns to "Needs you" and moves to the top of the list. A click goes to the agent's tab, where its question is answered. Back on the board, Build shows its command and starts an agent on a ready item in a new tab. The wall then shows the agents' screens, the new one included](docs/board.gif)

![The list: items in progress, finished ones, epics with their progress and ready items, with the selected item beside them](docs/list.png)

## What it works with

| | Tested with |
|---|---|
| Rex | Stable: Rex for Mac 1.0.2 with Server 1.0.1, and that server on Linux. Preview: Server 1.1.0-preview.2 in daily use on a Mac, and 1.1.0-preview.4 on Linux |
| beads | `bd` 1.3.4 and 1.4.2 |
| Node | 22.2, the oldest it supports, 24 and 26 |
| Systems | macOS, and Linux in containers. Windows is untested |
| iPad | Rex for iOS 1.0.4, showing a board that runs on a Mac. iPhones are untested |

It shows the state of any agent that reports it to Rex. All but Claude Code were tried on Linux, with a stand-in for the model:

| Agent | Tested |
|---|---|
| Claude Code 2.1.358 | In daily use |
| Codex 0.180.0 | Working, needs you and finished all show |
| OpenCode 2.6.7 | Working and needs you show, but it goes idle instead of finished. To Build with it, set [`command`](#settings) to `opencode --prompt` |
| Pi 1.12.0 | Working and finished show. It never asked for anything in the test, so "needs you" is untested |
| Crush 1.2.1 | Working, needs you and finished all show. Its help lists no way to start with a prompt, so Build probably doesn't suit it |

OpenCode 1 reports nothing, so its items say "Tab open, no agent" even when it is waiting for you. Gemini CLI, Copilot CLI,
Cursor and Antigravity CLI haven't been tried.

## What it shows

- **List.** Items in progress with their agent's live state, then finished items whose tab is still open, then epics, then
  ready, waiting and later items. From 104 columns the selected item is beside it; in a narrower pane it opens over the list.
- **Epics.** Each open epic, and any other open item with children, has a row with how many of its items are closed, and
  says when it is ready to close. One in progress is with the other items in progress. Its page lists its children and how
  far they have come. An item with a parent has the parent's title in grey on its row, and names it on its page. Click one
  to open it.
- **Map.** Open items that depend on each other, in columns by how many steps they are from being able to start. Epics are
  boxes that fold. The selected item's whole path is lit.
- **Wall.** The live screen of every item whose tab is open: those in progress, with the ones that need you first, then
  finished ones. Claude Code's input box is left out, to make room for what it says.
- **Build.** Starts an agent on an item in a new background tab, after showing you the command.

![The map: items in columns, joined by lines](docs/map.png)
![The wall: tiles with the live screen of each agent, the finished item last](docs/wall.png)

<img src="docs/narrow.png" width="384" alt="One item in a narrow pane">

It works from 40 columns up, in softer shades of your terminal's own colours, and grows with its font size. Its text is
in [Inter](https://rsms.me/inter/) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), which come with it. It
never changes your items. The pictures here show a made-up project. Once it is [installed](#install), this opens it:
`node ~/.config/rex/plugins/rex-tracker/bin/rex-tracker.js --demo`.

## Install

You need Rex, Node 22.2 or later, and `bd` on your PATH. Installing takes `git`, which the board also uses to find worktrees.
`gh` is optional, and adds pull requests and checks. There is nothing to build.

With [rexpkg](https://github.com/bedirhangull/rexpkg), a community tool that installs Rex plugins from the
[Rex plugin marketplace](https://rexpluginmarketplace.com/plugins/rex-tracker):

```sh
rexpkg install rex-tracker
```

If you don't have rexpkg, first run `brew install bedirhangull/tap/rexpkg` and `rexpkg init`, which adds a line to your
`init.lua`. If you installed the board by hand before, first delete its folder and its lines in `init.lua`, or it loads twice.

Or by hand:

```sh
git clone https://github.com/mgarabed/rex-tracker ~/.config/rex/plugins/rex-tracker
```

Then add this to `~/.config/rex/init.lua` and run `rex config reload`:

```lua
require("plugins.rex-tracker").setup()
```

Either way, the command palette now has two more commands. From a pane in your project, choose **Beads Board** to open it
beside that pane, or **Beads Board in a New Tab**. No keys are bound.

To go to an item's tab from the board, turn on Remote Control in Rex's settings, under General. It is off by default, and lets
anything that can run `rex` control the app. The board never changes it, and says so when it is off.

If Rex can't find Node, give its full path, then run `rex config reload`. It is the only option here; the others are in
[Settings](#settings).

- With rexpkg, in `~/.config/rex/rexpkg/options.lua`: `["rex-tracker"] = { node = "/opt/homebrew/bin/node" },`
- By hand, in `init.lua`: `require("plugins.rex-tracker").setup{ node = "/opt/homebrew/bin/node" }`

On an iPad or iPhone, the two commands ask which tab you mean, because Rex for iOS doesn't say which one you are looking at.
Rex shows the question in all its apps, and the first answer counts. With one tab, they don't ask.

You can also run it yourself in any Rex pane:
`node ~/.config/rex/plugins/rex-tracker/bin/rex-tracker.js [FOLDER] [--view list|map|wall]`.

## Keys

| Key | Does |
|---|---|
| `↑` `↓` or `j` `k` | Move. On the map, `←` `→` go between columns |
| `↵` | Open the item |
| `esc` | Back |
| `1` `2` `3`, `⇥` | List, map, wall, or the next one |
| `space`, `page up` | Scroll the item |
| `/` | Filter the list by id or title |
| `b` | Build. `↵` then runs the command shown |
| `g` | Go to the item's tab, in any session. Needs [Remote Control](#install) |
| `o` | Open its pull request in the browser |
| `y` | Copy its id |
| `f` | On the map: fold or unfold an epic |
| `r` | Refresh everything now, GitHub too |
| `q` | Back, then quit |

The mouse works too: click an item, a button or a view, and scroll with the wheel. What a click would act on lights up under
the pointer. Drag over text to copy it. A selection
stays in its pane, and lines the board wrapped are copied as one. A table is copied with a `|` between its cells.

An item's text is drawn from its Markdown: headings, lists, checkboxes, tables, quotes, code and links. A table that is too
wide has its cells wrapped, or in a narrow pane each row becomes a list. Click a link to open it in the browser; the bottom
line shows its address while the pointer is on it. Only `http` and `https` links open, and others have their address after
them.

## What the signs mean

An agent's state is what it tells Rex. "Needs you" means it has asked for permission or an answer. "Finished" means it
ended its turn, not that anyone has read it.

The four dots are worktree, commits, pull request and checks. A filled dot is done, or failed when it is red. A ring is
running or still to come.

The [reference](docs/reference.md) says how the board finds an item's agent and pull request, and how it counts an epic's items.

## Hints

Give an item one of these beads labels to show what it needs next: `build` (ready for an agent), `shape` (needs more
thought) or `you` (needs a person).

## Settings

They go in `~/.config/rex-tracker/settings.json`. Every one is optional, and these are the defaults:

```json
{
  "command": "claude",
  "prompt": "Work on beads item {id}. Run `bd show {id}` to read it, then work in a git worktree on a branch that starts with {id}.",
  "target": "tab",
  "confirm": true,
  "github": true,
  "labels": { "build": "build", "shape": "shape", "you": "you" },
  "projects": {}
}
```

- `command` is the agent, with any arguments. `prompt` is its last argument, with `{id}` and `{title}` filled in.
- `target` is `tab`, or `copy` to be shown the command instead of starting it.
- `confirm` shows the command before starting it. An item that still waits on others is always asked about.
- `projects` holds the same settings for one project, by the folder of its main checkout:
  `{ "~/src/shop": { "command": "claude --model opus" } }`.

Open boards read the file when they start.

## Updating

The [changelog](CHANGELOG.md) says what is new in each version.

- With rexpkg: `rexpkg update rex-tracker`.
- By hand: `git pull` in the folder you cloned. If that changed its `init.lua` or `lua`, also run `rex config reload`, because
  Rex loads the palette's commands from them. rexpkg does that by itself.

Open boards notice within about ten seconds, or half a minute in a tab that isn't showing or when unused, and restart
themselves in the same pane, on the same view and item. They say "Updated." at the bottom.

- A board waits while you type a filter, select text or have a Build open.
- It tries the new version first. If that doesn't start, the old one keeps running and says why at the bottom.
- It only follows the folder it was started from: `bin`, `fonts`, `src` and `package.json`.
- Before Node 22.15 a board can't restart itself. It asks you to quit and open it again.

## Uninstalling

- With rexpkg: `rexpkg remove rex-tracker`. It leaves the board's options in `rexpkg/options.lua`, which you can delete.
- By hand: delete what you added to `~/.config/rex/init.lua`, run `rex config reload`, then delete the folder you cloned.

An open board keeps running until you quit it. If you made `~/.config/rex-tracker/settings.json`, delete it too. The
board keeps no other files, and your items stay as they are.

## What it runs

The board never changes your items, and nothing is sent anywhere except by `gh`, by `bd` if its usage metrics are on, and by
your browser when you open a link. The reference lists [every command and when it runs](docs/reference.md#what-it-runs).

## Limits

- Going to a tab needs Remote Control turned on in Rex. Without it, the board says so and stays where it is.
- Its text is drawn as pictures, so the terminal can't find or select it, and `rex capture` doesn't show it. Drag over it to
  copy it. What the fonts lack, such as emoji and Japanese, and the live screens on the wall are in the terminal's own font.
- It needs a terminal with Kitty graphics, and is only tested in Rex. [What it works with](#what-it-works-with) has the versions.

## Development

`node --test` runs the tests, and GitHub runs them on every pull request, on Linux and macOS, with Node 22.2 and 26.
[CONTRIBUTING.md](CONTRIBUTING.md) says how to report a problem or send a change, and `CLAUDE.md` has the conventions.

MIT licensed. The fonts are under the SIL Open Font License, which is beside them in `fonts`.
