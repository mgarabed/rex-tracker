# rex-tracker

A beads board for the Rex terminal: a Node program, without dependencies, that draws with Kitty graphics, text included.
`README.md` says what it does, and `docs/reference.md` how it matches agents and pull requests to items, and what it runs.

## This repository is public
Everything committed here can be read by anyone: code, comments, tests, screenshots and commit messages.
- No private project names, home folders, addresses or real backlog text. Made-up ids look like `app-12`.
- Leave this project's own item ids out of files and commit messages. `test/privacy.test.js` checks for them.

## Contributing
The beads backlog is the maintainer's and isn't in the repo, so a fresh clone has no items.
- Without that backlog, skip the Backlog section below: don't run `bd init` or create beads items here.
- Use GitHub issues to find work and report problems, and send changes as a pull request that links its issue.

## Backlog
Work items are in beads (`bd`, tested with 1.3.4 and 1.4.2), on the maintainer's machine only.
- Find work with `bd ready`; read an item with `bd show <id>`; start one with `bd update <id> --status in_progress`.
- Make every change in a git worktree on a branch named `<id>-<slug>`, in `.worktrees/` inside this folder. Never commit
  straight to `main`.
- Send it as a pull request: `main` on GitHub takes nothing else. First take the id out of the branch's name with
  `git branch -m <slug>`, then push it and run `gh pr create`. Leave the id out of the title and the text too.
- The maintainer merges it on GitHub, with a merge commit and never a squash or rebase. Agents don't merge. Afterwards run
  `git pull --ff-only` in the main checkout, which open boards run from.
- File a new problem with `bd create "<problem>" -d "<why it matters, and what done looks like>"`.
- Label what an item needs next: `build` (ready for an agent), `shape` (needs more thought) or `you` (needs a person).
- Close with `bd close <id> --reason "<why>"` once the work is merged.
- Never run `bd dolt remote add`, `bd dolt push`, `bd sync` or `bd export`: they can publish the backlog.

## Releasing
Release only when asked. The steps are in `CONTRIBUTING.md`, and the maintainer does the ones from the tag on.

## Code
- Data comes in through `store.js` (bd, git, gh) and `rex.js` (Rex). `model.js` and `pulls.js` make sense of it.
  `board.js` holds what is selected, open and scrolled. `view.js`, `list.js`, `map.js`, `wall.js` and `detail.js` draw it
  on a `frame.js`, and `screen.js` sends that to the terminal. `select.js` is the pointer: what it is over, clicks, and
  dragging over text to copy it. `markdown.js` reads an item's text, and `detail.js` draws what it found. `type.js` has
  the fonts and the sizes of text, and `font.js` reads and draws them. `update.js` notices that the board's own files have
  changed. `app.js` joins them. Only `store.js`, `rex.js`, `run.js`, `update.js` and `app.js` do I/O, and `type.js`, which
  reads the fonts when it is loaded.
- An open board restarts itself when `bin/`, `fonts/`, `src/` or `package.json` have changed and then stayed the same for
  two looks. It first runs its own command with `REX_TRACKER_TRIAL=1`, which draws the demo in a terminal that isn't there
  (`rehearse`). Then `process.execve` puts the new code in its place, in the same process, with `Board.state()` in
  `REX_TRACKER_STATE`.
  - New state on `Board` that a user would miss after a restart goes in `state()` and `restore()`.
  - Anything a restart would lose or leave behind goes in `occupied()`. Programs started with `run` are already counted.
- A board rests when `used()` in `app.js` hasn't been called for 10 minutes. Call it for anything that shows someone is there,
  and never for what the terminal answers by itself.
- `model.js` and `pulls.js` are shared with herdr-tracker. Fix a bug there in both.
- Keys only reach what is drawn: `Board.stops()` is the one list of what can be selected in each view.
- Start commands as a list of arguments, never as a shell string. Text from outside goes through `text.js`'s `safe`; `frame.js`
  and `screen.js` do that for everything they draw.
- Never clear the screen: in Rex that destroys every picture. The top of `screen.js` has the rest of what was measured.
- `frame.hit` makes something clickable, and what is clickable lights up under the pointer. Set its `shape` when that isn't the
  same as where it can be clicked.
- Everything is placed in units, 34 to a cell's height and two to a herdr-tracker point, so it grows with the terminal's font.
  Only `Frame` turns them into cells and pixels. The pointer, `Board`'s scrolling and the wall's screens are in cells.
- Text is a picture: `Frame.text`, with a style from `TYPE` and `y` in the middle of the line. Measure it with `Frame.measure`
  and cut it with `Frame.fit`, never by counting characters. What the fonts lack goes to the terminal, on the nearest cell, so
  leave lines at least 34 apart, and 46 where that can be in several in a row.
- Scroll by whole cells. Pictures then keep their place in their cell, and nothing has to be sent again.
- Wrapped text carries `glue`, so that copying joins it again. `Page.words` does that; use it for anything that can wrap.
- Text in a table carries `cell`, so that copying joins each cell's lines and puts a `|` between cells.
- Links come from an item's text, so `link` in `markdown.js` decides which can be opened. Keep it to web addresses.
- A picture's key must name everything that changes how it looks. `Frame.place` adds its offset in its first cell.
- The look follows herdr-tracker: its sizes, flat rows and thin lines, Medium instead of bold, and colour only for what
  something means.
- Rex is documented. Use its docs and changelog, not its binaries.

## Checks
`node --test` must pass before work is done. `node scripts/preview.js 156x68 "down enter" out.png` draws the demo without a
terminal, and the pictures in the README. `REX_TRACKER_LOG=FILE` writes a line about each frame.
`node scripts/stage.js /tmp/stage` sets the demo's project up for real, in a Rex session with stand-ins for agents, to record
the board or to try what the demo can't: going to a tab, and Build.
