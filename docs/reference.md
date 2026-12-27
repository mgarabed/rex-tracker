# Reference

How the board matches agents and pull requests to items, how it counts epics, and what it runs. The [README](../README.md) says
what it is for and how to use it.

## How it finds an item's agent

The board keeps no record of tabs. It compares what Rex, git and beads report:

- A worktree belongs to an item when its branch or folder name contains the item's id, such as `app-12-login`.
- A terminal belongs to an item when it is inside that worktree.
- Before there is a worktree, a tab in the project belongs to the item its name mentions. Build names its tabs this way.
- A tab left in a removed worktree still belongs to a closed item when its folder's path contains the item's id.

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
| `open`, or `xdg-open` on Linux | When you open a link or a pull request: hands its address to your browser |
| `pbcopy`, on a Mac | When you copy something |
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

## What it changes and sends

The board never changes your items. It runs `bd` with `--readonly`, which doesn't change them either, but bd still updates
files of its own in `.beads`.

The board sends nothing anywhere itself. What it runs can:

- `gh` asks GitHub, or the site your project is on, about pull requests. `"github": false` in the
  [settings](../README.md#settings) stops that.
- `bd` and `gh` can send usage metrics to their makers, for the commands the board runs too. `bd metrics` says what bd sends and
  whether that is on, and `bd metrics off` stops it. `GH_TELEMETRY=false` in your environment stops gh's.
- Your browser opens a link or a pull request when you click it or press `o`, and never by itself. Only `http` and `https`
  links open.
- An agent you start with Build does what that agent does.

