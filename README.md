# rex-tracker

A [beads](https://github.com/gastownhall/beads) board for the [Rex](https://www.superlogical.com/rex) terminal. It shows
what is being worked on, what is ready and what is waiting, in a pane next to the agents doing the work.

```
 shop                                                                            1 needs you

 In progress  1                            │ Sign in with a passkey
▌! app-11  Sign in with a passkey          │ app-11 · feature · P1 · in progress · build
▌  Needs you 2m                       ●●○○ │
                                           │ State      ! Needs you 2m  ●●○○
 Ready  3                                  │            approve Bash: npm test
   app-14  Cart total is wrong…  build  P0 │ Tab        app-11 Sign in with a passkey
   app-13  Choose the wording f…  you  P1  │ Worktree   app-11-passkey  1 commit
   app-15  Speed up product s…  shape  P3  │ Unblocks   app-12  Offer a passkey after sign-in
```

- **List.** Items in progress with their agent's live state, then finished items whose tab is still open, then ready,
  waiting and later items. `/` filters them by id or title.
- **Item.** Its text, tab, worktree and pull request, what it waits on and what it unblocks. From 88 columns it is beside
  the list.
- **Build.** Starts an agent on an item in a new background tab, after showing you the command.
- **Wall.** The current screen of every item with a tab, with the ones that need you first.

It is text in your terminal's own colours, and works from about 44 columns up. It never changes your items.

## Install

You need Rex Server 1.1 or later, which is a preview release for now, and `bd` on your PATH. `git` adds worktrees, and `gh`
adds pull requests and checks; both are optional. Blocks written in Lua are an experimental part of Rex, so an update to
Rex can break the board.

```sh
git clone https://github.com/mgarabed/rex-tracker ~/.config/rex/rex-tracker
```

Add this to `~/.config/rex/init.lua`, then run `rex config reload`:

```lua
package.path = os.getenv("HOME") .. "/.config/rex/rex-tracker/lua/?.lua;" .. package.path
require("rex_tracker.setup"){}
```

## Open a board

From a pane in your project, open the command palette and choose **Beads Board Beside This Pane** or **Beads Board in a
New Tab**.

| Key | Does |
|---|---|
| `↑` `↓` or `j` `k` | Move, or scroll an open item |
| `↵` | Open the item; on the wall, go to its tab |
| `b` | Build |
| `g` | Go to the item's tab |
| `w` | Wall |
| `/` | Filter |
| `c` | Copy the item's id |
| `r` | Refresh |
| `esc` or `q` | Back |

A click selects an item and a second click opens it.

## How it finds an item's agent

The board keeps no record of tabs. It compares what Rex, git and beads report:

- A worktree belongs to an item when its branch or folder name contains the item's id, such as `app-12-login`.
- A terminal belongs to an item when it is inside that worktree.
- Before there is a worktree, a tab in the project belongs to the item its name mentions. Build names its tabs this way.
- A tab left in a removed worktree still belongs to a closed item when its folder's path contains the item's id.

The four dots on each item in progress are worktree, commits, pull request and checks.

An agent's state is what it tells Rex. "Needs you" means it has asked for permission or an answer. "Finished" means it
ended its turn, not that anyone has read it.

## How it finds an item's pull request

1. The link in the item's `pr_url` metadata. It must be an `https` link to a pull request.
2. Otherwise, a pull request from the branch the item's worktree is on.
3. Without a worktree, or when it isn't on a branch, a pull request whose branch name contains the item's id.

An open pull request wins over a merged one, then the newest wins. One closed without merging doesn't count. After the
merge, an item still in progress says "Merged". It doesn't say it is complete until you close it.

## Hints

Give an item one of these beads labels to show what it needs next: `build` (ready for an agent), `shape` (needs more
thought) or `you` (needs a person).

## Settings

Pass them to `setup`. Every one is optional; these are the defaults:

```lua
require("rex_tracker.setup"){
  command = "claude",     -- the agent, with any arguments
  prompt = "Work on beads item {id}. …", -- its last argument; {id} and {title} are filled in
  target = "tab",         -- or "copy", to copy the command instead of starting it
  confirm = true,         -- show the command before starting it
  github = true,          -- look up pull requests
  labels = { build = "build", shape = "shape", you = "you" },
  projects = {            -- the same settings for one project, by the folder of its main checkout
    ["~/src/shop"] = { command = "claude --model opus" },
  },
}
```

## What it runs

| Command | When |
|---|---|
| `bd --readonly list`, `ready` | Every 10 seconds, or every minute while no board on the project is showing |
| `bd --readonly show` | When you select an item, and when it changes |
| `git worktree list`, `git rev-list --count` | With each read of the items |
| `gh pr list` | Every minute while something is in progress; merged ones at most every 5 minutes, or when an open one goes |
| `gh pr view` | For a `pr_url` that isn't in those lists, on github.com or the project's own site only |
| Your agent's command | When you build |

`bd --readonly` doesn't change items, but bd still updates files of its own in `.beads`. The board also reads the folder
and state of every terminal in Rex, and on the wall the screens of the tabs it shows. A tab whose agent couldn't start is
closed, and its error is shown on the board.

Commands run in two hidden Rex blocks, so the board never waits for them. They close about 20 seconds after the last board.
Nothing is sent anywhere except by `gh`.

## Development

`rex do test/run.lua` runs the tests. `CLAUDE.md` has the conventions.

MIT licensed.
