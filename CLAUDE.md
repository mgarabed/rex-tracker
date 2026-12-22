# rex-tracker

A beads board for the Rex terminal, as a native Rex block written in Lua. `README.md` says what it does and what it runs.

## This repository is public
Everything committed here can be read by anyone: code, comments, tests, screenshots and commit messages.
- No private project names, home folders, addresses or real backlog text. Made-up ids look like `app-12`.
- Leave this project's own item ids out of files and commit messages. `test/privacy_test.lua` checks for them.

## Contributing
The beads backlog is the maintainer's and isn't in the repo, so a fresh clone has no items.
- Without that backlog, skip the Backlog section below: don't run `bd init` or create beads items here.
- Use GitHub issues to find work and report problems, and send changes as a pull request that links its issue.

## Backlog
Work items are in beads (`bd`, tested with 1.3.4), on the maintainer's machine only.
- Find work with `bd ready`; read an item with `bd show <id>`; start one with `bd update <id> --status in_progress`.
- Work in a git worktree on a branch named `<id>-<slug>`, in `.worktrees/` inside this folder. Never commit straight to
  `main`. Rename the branch without the id before pushing it.
- File a new problem with `bd create "<problem>" -d "<why it matters, and what done looks like>"`.
- Label what an item needs next: `build` (ready for an agent), `shape` (needs more thought) or `you` (needs a person).
- Close with `bd close <id> --reason "<why>"` once the work is merged.
- Never run `bd dolt remote add`, `bd dolt push`, `bd sync` or `bd export`: they can publish the backlog.

## Code
- `lua/rex_tracker/model.lua`, `pulls.lua`, `text.lua` and `view.lua` are plain data in, plain data out, and tested.
- `board.lua` and `store.lua` are the only files that use Rex's block API. It is experimental and undocumented, so keep it there.
- A block runs one callback at a time, and `rex.exec` holds up its keys until the command ends. Other blocks carry on. So bd,
  git and gh run in hidden helper blocks (`store.lua`), never in a board's own callbacks.
- Start commands as a list of arguments, never as a shell string. Pass anything printed through `text.clean`.

## Checks
`rex do test/run.lua` must pass before work is done. It needs Rex 1.1 or later.
