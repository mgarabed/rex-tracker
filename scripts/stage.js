// Sets up the demo's made-up project for real, to record the board in Rex: a repository with a backlog and worktrees, and a
// session with the board and an agent's tab for each worktree. The agents are stand-ins (stage/agent.js).
//   node scripts/stage.js /tmp/stage     then press Enter here, and an agent asks its question 10 seconds later
// To start again: rex kill orchard; rm -rf /tmp/stage
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { demo } from "../src/demo.js";

const ASKS = "app-11";
const CUE_MS = 10000; // time to switch to the board

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const fail = (text) => (console.error(text), process.exit(1));
if (!process.argv[2]) fail("Usage: node scripts/stage.js FOLDER, a new one");
const parent = resolve(process.argv[2]);
if (existsSync(parent)) fail(`${parent} is already there. Remove it, or give another folder.`);

const { project: { name }, details, worktrees, ahead, spaces } = demo();
mkdirSync(parent, { recursive: true });
const main = join(realpathSync(parent), name); // as Rex and git will say it
mkdirSync(main);
const run = (command, args, cwd = main) => execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const git = (args, cwd) => run("git", ["-c", "user.name=Orchard", "-c", "user.email=orchard@example.com", "-c", "commit.gpgsign=false", ...args], cwd);

console.log(`Setting up ${main}`);
git(["init", "-q", "-b", "main"]);
git(["commit", "-q", "--allow-empty", "-m", "Start"]);
run("bd", ["init", "--prefix", "app", "--quiet", "--non-interactive", "--skip-agents", "--skip-hooks"]);
// The one that asks starts below the other, so that it is seen to move to the top.
const rows = [...details.values()].map(({ data }) => (data.id === ASKS ? { ...data, priority: 2 } : data));
const parents = rows.filter((r) => r.parent).map((r) => ({ issue_id: r.id, depends_on_id: r.parent, type: "parent-child" }));
const lines = rows.map(({ parent: _, ...r }) => JSON.stringify({ ...r, dependencies: [...r.dependencies, ...parents.filter((p) => p.issue_id === r.id)] }));
writeFileSync(join(parent, "items.jsonl"), lines.join("\n"));
run("bd", ["import", join(parent, "items.jsonl"), "--quiet"]);

const folders = worktrees.slice(1).map(({ branch }) => {
  const folder = join(main, ".worktrees", branch);
  git(["worktree", "add", "-q", "-b", branch, folder]);
  for (let n = 0; n < ahead.get(branch); n++) git(["commit", "-q", "--allow-empty", "-m", `Step ${n + 1}`], folder);
  return folder;
});

// The programs are started directly, so no shell's prompt shows whose computer it is.
const rex = (...args) => JSON.parse(run("rex", args));
const real = run("/bin/sh", ["-c", "command -v rex"]).trim();
// With `env`, because Rex puts a PATH of its own in place of one given with --env. Build would then start the real claude.
const env = [`PATH=${here("stage")}${delimiter}${process.env.PATH}`, `STAGE_REX=${real}`, `STAGE_NODE=${process.execPath}`, `STAGE_AGENT=${here("stage/agent.js")}`];
const { session_id: session } = rex("new", name, "--json", "--window", "Beads", "-c", main, "--shell=none", "--", "/usr/bin/env", ...env, process.execPath, here("../bin/rex-tracker.js"));
const blocks = new Map(spaces[0].tabs.map((tab, n) => {
  const made = rex("window", "new", tab.name, "--json", "-s", session, "-c", folders[n], "--focus=false", "--shell=none", "--", process.execPath, here("stage/agent.js"), tab.name);
  return [tab.name.split(" ")[0], made.block_ids[0]];
}));

console.log(`The board is in the session "${name}".`);
const input = createInterface({ input: process.stdin, output: process.stdout });
await input.question(`Press Enter, then switch to it: ${ASKS} asks its question ${CUE_MS / 1000} seconds later. `);
input.close();
setTimeout(() => run("rex", ["send-key", "-s", session, "-b", blocks.get(ASKS), "enter"]), CUE_MS);
