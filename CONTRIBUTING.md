# Contributing

Bugs, ideas and pull requests are welcome. This is a small project with one maintainer, so for anything bigger than a fix,
open an issue before you build it.

## Issues

Work is found and discussed in [GitHub issues](https://github.com/mgarabed/rex-tracker/issues). The maintainer also keeps a
beads backlog, which isn't in this repository: a fresh clone has no items, and you don't need any. Don't run `bd init` here.

The board shows which agent is on which item and what needs a person. It never changes items, so editing, commenting, triage
and merging are out of scope.

## Running it

You need Node 22.2 or later. There is nothing to install or build.

```sh
git clone https://github.com/mgarabed/rex-tracker
cd rex-tracker
node bin/rex-tracker.js --demo                             # a made-up project, in a Rex pane
node scripts/preview.js 156x68 "down enter" preview.png    # the same as a picture, without a terminal
node --test
```

To see it with real items, run `node bin/rex-tracker.js FOLDER` in a Rex pane, on a project that uses beads. An open board
restarts itself when you change its code. The test of the command palette needs Lua, and is skipped without it.

## Changing it

`CLAUDE.md` says what each file does, and the conventions. It is written for coding agents, and holds for people too. The
ones that matter most:

- No dependencies.
- Only `store.js`, `rex.js`, `run.js`, `update.js`, `app.js` and `type.js` read files or start programs. Commands are lists
  of arguments, never shell strings.
- Everything here is public. Use made-up names and ids such as `app-12` in code, tests and pictures.

## Sending it

1. Work on a branch, and add a test for what you changed.
2. Run `node --test`. It must pass. It also fails on home folders and email addresses in files and commit messages, which
   includes lines such as `Signed-off-by`.
3. If people who use the board will notice the change, add a line to `CHANGELOG.md`, under `## Unreleased` at the top. Add that
   heading if it isn't there.
4. Open a pull request that links its issue and says what changed and why. If it changes how the board looks, add a picture
   from `scripts/preview.js`.

Pull requests are merged with a merge commit, so your commits stay as you wrote them. What you send is under the project's
[MIT license](LICENSE).

## Releasing

This part is for the maintainer. A plain `git pull` and `rexpkg update` take the newest `main`, so a change reaches people when
it is merged. A release says what is new, and is the only way that people who pin a version get it, so release soon after a
fix that matters.

1. Choose the version, `X.Y.Z`. While it starts with 0, raise the last number for fixes only, and the middle one for anything
   new or anything that works differently.
2. In a pull request, rename `## Unreleased` in `CHANGELOG.md` to `## X.Y.Z`, and set the same `version` in `package.json`. Check
   that the changelog has everything people will notice since the last tag: `git log --first-parent vLAST..main`.
3. Write the release's notes: what is new, how to update, and a link to the changelog. Links and pictures in them point at the
   tag, `vX.Y.Z`, and not at `main`, so they stay right. They work once the tag exists.
4. Merge the pull request, once its tests pass. Then tag the merge, and publish the release:

   ```sh
   git switch main && git pull --ff-only
   git tag -a vX.Y.Z -m vX.Y.Z
   git push origin vX.Y.Z
   gh release create vX.Y.Z --verify-tag --title "vX.Y.Z: WHAT IS NEW" --notes-file NOTES.md
   ```

There is nothing to build or upload, and the board isn't on npm. The Rex plugin marketplace needs no new entry.
