# rex-tracker

[![Tests](https://github.com/mgarabed/rex-tracker/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/mgarabed/rex-tracker/actions/workflows/test.yml)

A [beads](https://github.com/gastownhall/beads) (`bd`) issue board for the [Rex](https://www.superlogical.com/rex) terminal.
See which coding agent needs you, what's ready to start, and what's blocking the rest.

It sits in a pane next to your agents, and shows which of them is on which issue.

![The list: items in progress, finished ones, epics with their progress and ready items, with the selected item beside them](docs/list.png)

## What it works with

| | Tested with |
|---|---|
| Rex | Server 1.1.0-preview.2 in daily use, with Rex for Mac 1.0.2. Stable Server 1.0.1 and 1.1.0-preview.4 on Linux only |
| beads | `bd` 1.3.4 |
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

With [rexpkg](https://github.com/bedirhangull/rexpkg), a community tool that installs Rex plugins, once the board is listed in
its [registry](https://github.com/bedirhangull/rex-plugin-registry), which it isn't yet (soon!):

```sh
rexpkg install rex-tracker
```

If you don't have rexpkg, first run `brew install bedirhangull/tap/rexpkg` and `rexpkg init`, which adds a line to your
`init.lua`. If you installed the board by hand before, first delete its folder and its lines in `init.lua`, or it loads twice.

Or by hand, which works now:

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

## How it finds an item's agent

The board keeps no record of tabs. It compares what Rex, git and beads report:

- A worktree belongs to an item when its branch or folder name contains the item's id, such as `app-12-login`.
- A terminal belongs to an item when it is inside that worktree.
- Before there is a worktree, a tab in the project belongs to the item its name mentions. Build names its tabs this way.
- A tab left in a removed worktree still belongs to a closed item when its folder's path contains the item's id.

An agent's state is what it tells Rex. "Needs you" means it has asked for permission or an answer. "Finished" means it
ended its turn, not that anyone has read it.

The four dots are worktree, commits, pull request and checks. A filled dot is done, or failed when it is red. A ring is
running or still to come.

## How it finds an item's pull request

1. The link in the item's `pr_url` metadata. It must be an `https` link to a pull request.
2. Otherwise, a pull request from the branch the item's worktree is on.
3. Without a worktree, or when it isn't on a branch, a pull request whose branch name contains the item's id. Only the
   newest 100 open and 100 merged ones are searched.

An open pull request wins over a merged one, then the newest wins. One closed without merging doesn't count, and one from
a fork only counts when you opened it, unless `pr_url` names it. After the merge, an item still in progress says "Merged".
It doesn't say it is complete until you close it.

## How it counts an epic's items

Items at every depth count, those with children too, but the epics inside an epic don't: only their items do. An epic is
ready to close when all of those are closed, so is every epic inside it, and it isn't deferred or waiting on another item.
The list, the map and an item's page have the same count.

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

| Command | When |
|---|---|
| `bd --readonly list`, `ready` | Within about 2 seconds of a change to the backlog, and every 5 minutes. Every 10 seconds when the board can't tell whether it changed |
| `bd --readonly show` | When you select an item, and when it changes |
| `git worktree list`, `git rev-list --count` | Every 10 seconds, and with each read of the items |
| `rex do` with `src/read.lua` | Every 2 seconds: the folder and agent state of every terminal. On the wall, also the screens of the tabs it shows |
| `git for-each-ref` | Just after those, while something is in progress: whether its branches were pushed |
| `gh repo view` | Before the first question to GitHub, and again after one that failed: which repository this is |
| `gh api graphql`, for the branches of the items in progress | Every minute while checks run and for 10 minutes after a push; every 5 minutes while a pull request is open or expected; every 15 minutes when nothing was pushed or all is merged |
| `gh api graphql`, for the newest pull requests | Every 5 minutes while an item in progress has no worktree and no pull request; every 15 minutes once that is merged |
| `gh pr view` | For a `pr_url` that isn't among those, on github.com or the project's own site only: every minute while its checks run, otherwise every 5 minutes until it is merged |
| `rex window new`, with your agent's command | When you build, in an interactive shell, so that your `~/.zshrc` or `~/.bashrc` is read. If it couldn't start, its tab is closed and its error is shown |
| `rex client ls`, `rex -C APP do session.select`, `rex focus` | When you go to a tab: finds the app you are using the board from, has it show the tab, then picks the item's pane. `src/read.lua` also runs before and after, to see that it did |
| Node, on the board itself | When the board's own files have changed: a trial of the new version, on the demo |

GitHub isn't asked anything while no item is in progress. A push, a new branch or `r` makes the board ask on its next read.
When you come back to the board, what is asked every 5 minutes is asked again, unless that was less than a minute ago.

To tell whether the backlog has changed, the board looks every 2 seconds at a small file that bd's database changes with
every write, in `.beads/embeddeddolt`. It can't with a Dolt server, or a bd that keeps its files elsewhere. `r` always reads
everything.

While the board's tab isn't the one showing, it reads five times less often, but still notices a changed backlog as soon.

A board that nobody has used for 10 minutes rests, on the wall too. It then reads five times less often as well, and no less
when its tab isn't showing either. It asks GitHub at most every 5 minutes, and its spinner turns one step a second. It still
notices a changed backlog as soon. A key, a click, scrolling, moving the mouse over it, pasting, resizing, giving it the focus
or going back to its tab wakes it, and it catches up at once. Rex doesn't always say that you are back, as when you switch
session, or tab on an iPad. Until you use the board, agent states can then be 10 seconds old and the wall's screens 15.

`bd --readonly` doesn't change items, but bd still updates files of its own in `.beads`. Nothing is sent anywhere except by
`gh`.

## Limits

- Going to a tab needs Remote Control turned on in Rex. Without it, the board says so and stays where it is.
- Its text is drawn as pictures, so the terminal can't find or select it, and `rex capture` doesn't show it. Drag over it to
  copy it. What the fonts lack, such as emoji and Japanese, and the live screens on the wall are in the terminal's own font.
- It needs a terminal with Kitty graphics, and is only tested in Rex. [What it works with](#what-it-works-with) has the versions.

## Development

`node --test` runs the tests, and GitHub runs them on every pull request, on Linux and macOS, with Node 22.2 and 26.
[CONTRIBUTING.md](CONTRIBUTING.md) says how to report a problem or send a change, and `CLAUDE.md` has the conventions.

MIT licensed. The fonts are under the SIL Open Font License, which is beside them in `fonts`.
