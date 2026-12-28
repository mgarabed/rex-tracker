// This repository is public and its backlog is not. These fail before something private is committed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const SETUP = [".beads/.gitignore", ".beads/README.md", ".beads/config.yaml", ".beads/metadata.json"];

test("only bd's setup files are tracked, never items", () => {
  for (const path of git("ls-files", "--cached", ".beads").split("\n").filter(Boolean)) assert.ok(SETUP.includes(path), `${path} must not be committed`);
  for (const path of [".beads/issues.jsonl", ".beads/backup/x", ".beads/embeddeddolt/x", ".worktrees/x"]) {
    assert.equal(spawnSync("git", ["check-ignore", "-q", path], { cwd: root }).status, 0, `${path} isn't ignored`);
  }
});

test("no home folders, addresses or item ids in files or commit messages", () => {
  const check = (text, where) => {
    for (const line of text.split("\n")) {
      assert.doesNotMatch(line, /\/(?:Users|home)\/(?!a\b)\w/, `${where} has a home folder`);
      assert.doesNotMatch(line, /\brt-\w{3}\b/, `${where} has an item id`);
      for (const [address] of line.matchAll(/[\w.-]+@[\w-]+\.[\w.]+/g)) assert.match(address, /^(?:noreply|git)@|example|^u:p@|^p@/, `${where} has an address`);
    }
  };
  for (const path of git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean)) {
    if (!/\.(?:png|gif)$/.test(path) && !path.startsWith(".beads/") && existsSync(join(root, path))) check(readFileSync(join(root, path), "utf8"), path);
  }
  check(git("log", "--format=%B"), "a commit message");
});
