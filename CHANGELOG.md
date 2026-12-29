# Changelog

What changes for people who use the board, newest version first. A version's date is on its
[release](https://github.com/mgarabed/rex-tracker/releases).

## Unreleased

- Some text in an item no longer freezes the board, or closes it: links inside brackets, code after a `**` that isn't closed,
  many marks inside each other, and an address with many brackets or dots after it.
- Text in bold, italics or struck through is drawn that way when there are different numbers of backticks in it.

## 0.1.0

The first release: a board for [beads](https://github.com/gastownhall/beads) (`bd`) issues, in a pane of the
[Rex](https://www.superlogical.com/rex) terminal.

### What it does

- **List** of the items in progress with their agent's live state, finished items whose tab is still open, epics with their
  progress, and what is ready, waiting or for later.
- **Map** of the open items that depend on each other, with epics as boxes that fold.
- **Wall** with the live screen of every item whose tab is open, the ones that need you first.
- **An item's page**, with its text drawn from Markdown, and its worktree, commits, pull request and checks.
- **Build** starts an agent on an item in a new tab, after showing you the command. Claude Code is the default, and a setting
  changes it.
- **Go to an item's tab**, in any session, with `g`. This needs Remote Control turned on in Rex.
- **Two commands in Rex's palette**, Beads Board and Beads Board in a New Tab. On an iPad they ask which tab you mean.
- **Installing** by hand with `git clone`, or with rexpkg once its registry lists the board.
- **Updating** in place: an open board restarts itself on the new version, on the same view and item.

It never changes your items. There is nothing to build, and it uses no npm packages.

### What it needs

Rex, Node 22.2 or later, `bd` and `git`. `gh` is optional, and adds pull requests and checks. It was tested with `bd` 1.3.4 and
1.4.2. The README lists the other [versions and agents it was tested with](README.md#what-it-works-with).

### Known limits

- Windows and iPhones are untested.
- Before Node 22.15 a board can't restart itself after an update. It asks you to quit and open it again.
- Text is drawn as pictures, so the terminal can't find or select it, and `rex capture` doesn't show it. Drag over it to copy it.
- An agent that doesn't report its state to Rex, such as OpenCode 1, shows as "Tab open, no agent".
