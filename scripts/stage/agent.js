// A stand-in for an agent, in the project that scripts/stage.js sets up. It shows what the demo has for its item and tells
// Rex its state, as a real one does. `node agent.js app-11` has a tab from the start; Build gives a whole prompt instead.
// Enter makes the one that has a question ask it, and Enter again answers it.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { demo } from "../../src/demo.js";

const run = promisify(execFile);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SPIN = "✢✳✶✻✽✻✶✳";

const id = /app-\d+/.exec(process.argv.slice(2).join(" "))[0];
const { spaces, screens, agents, items } = demo();
const tab = spaces[0].tabs.find((t) => t.name.startsWith(`${id} `));
const block = tab?.id.replace("window", "block");
const shown = screens.get(block) ?? [];
const asks = agents.find((a) => a.pane === block)?.status === "blocked";
const question = asks ? shown.findIndex((l) => l.startsWith("● The design")) : shown.length;

let state = asks || !tab ? "working" : agents.find((a) => a.pane === block).status;
let lines = shown.slice(0, question);
let turn = 0;

function draw() {
  const rows = [`❯ Work on beads item ${id}.`, "", ...lines, ...(state === "working" ? ["", `${SPIN[turn++ % SPIN.length]} Working…`] : [])];
  process.stdout.write(`\x1b[H${rows.map((r) => `  ${r}\x1b[K`).join("\r\n")}\x1b[J`);
}
function become(next, more = lines) {
  [state, lines] = [next, more];
  process.stdout.write(`\x1b]7501;state=${state}${state === "blocked" ? ":kind=question" : ""}:app=claude-code\x1b\\`);
  draw();
}

process.stdin.setRawMode(true);
process.stdin.on("data", (keys) => {
  if (keys.includes(3)) return process.stdout.write("\x1b[?25h\x1b[?1049l", () => process.exit());
  if (!asks || !keys.includes(13)) return;
  if (state === "working") become("blocked", shown);
  else become("working", [...shown.slice(0, question + 1), "", "❯ Hide expired cards"]);
});
process.stdout.on("resize", draw);
process.stdout.write("\x1b[?1049h\x1b[?25l");
become(state);
setInterval(() => state === "working" && draw(), 150);

// Built from the board: what the prompt asks for, so that the board has something to show.
if (!tab) {
  const title = items.find((i) => i.id === id).title;
  const branch = `${id}-${title.toLowerCase().replaceAll(" ", "-")}`;
  await wait(1000);
  become("working", [`● Bash(bd show ${id})`, `  └ ${title}`]);
  await run("bd", ["update", id, "--status", "in_progress"]);
  await run("git", ["worktree", "add", "-b", branch, `.worktrees/${branch}`]);
  become("working", [...lines, "", `● Bash(git worktree add .worktrees/${branch})`, `  └ On branch ${branch}`]);
}
