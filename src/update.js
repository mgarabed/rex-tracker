// Keeps an open board on the newest code: notices that the board's own files have changed, tries the new code, and has the
// board restarted when nothing would be lost by it.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { demo } from "./demo.js";
import { safe } from "./text.js";

export const ROOT = fileURLToPath(new URL("..", import.meta.url)); // the folder this board was started from, and no other
const LOOK_MS = 3000;
const SLOWER = 5; // how many times slower while the board's tab isn't the one showing, or nobody uses the board

// Changes whenever a file the board is made of does. Null when they can't be read, as when the folder is gone.
export function stamp(root = ROOT) {
  try {
    const inside = ["bin", "fonts", "src"].flatMap((dir) => readdirSync(join(root, dir), { recursive: true }).map((name) => join(dir, name)));
    return ["package.json", ...inside].filter((path) => !/(?:^|[\\/])\.|~$/.test(path)).flatMap((path) => {
      const s = statSync(join(root, path));
      return s.isFile() ? [`${path} ${s.mtimeMs} ${s.size}`] : [];
    }).join("\n");
  } catch {
    return null;
  }
}

// Whether a restart now would lose something, or leave a program without the board that started it.
export function occupied({ board, pointer, store, running = 0 }) {
  return Boolean(board.typing || board.panel || pointer.down || pointer.tapped || pointer.mark || store.starting || running);
}

// The line of a failed trial that says what was wrong.
export function reasonIn({ code, stderr }) {
  const lines = String(stderr).split("\n").map((l) => safe(l).trim()).filter(Boolean);
  return lines.find((l) => /^\w*Error\b.*:/.test(l)) ?? lines[0] ?? `It ended with exit code ${code}.`;
}

// The other side of `attempt`: runs a whole board on the demo, in a terminal that isn't there, with a key for each view.
// Whatever it throws ends the process as it would end a real board.
export function rehearse(start, options) {
  const stdin = new PassThrough();
  const stdout = Object.assign(new Writable({ write: (_data, _encoding, done) => done() }), { columns: 156, rows: 50 });
  const narrow = () => Object.assign(stdout, { columns: 60 }).emit("resize");
  const steps = ["\x1b[6;34;16t", "1", "\r", "2", "\r", "3", "\r", narrow, "1", "\r", "\x03"]; // its cells' size first, and Ctrl+C last
  let waiting = null;
  const next = () => {
    waiting = null;
    const step = steps.shift();
    if (typeof step === "function") step();
    else if (step) stdin.write(step);
  };
  const log = () => (waiting ??= setImmediate(next)); // called after each frame, so every step is drawn
  start({ ...options, store: demo(), stdin, stdout, log });
  log();
}

export class Updater {
  // `attempt` tries the new code and resolves to null, or to what to say when it can't be used. `restart` is only called after that.
  constructor({ look = stamp, attempt, occupied, restart, failed, now = Date.now }) {
    Object.assign(this, { look, attempt, occupied, restart, failed, now });
    this.current = this.seen = look();
    this.bad = null; // files that didn't start
    this.good = null; // files that did, waiting for the right moment
    this.trying = false;
    this.last = now();
  }

  // Called every second or so.
  async tick(slow = false) {
    if (this.trying) return;
    if (this.good) {
      if (this.occupied()) return;
      if (this.look() === this.good) return this.restart();
      this.good = null;
    }
    if (this.now() - this.last < LOOK_MS * (slow ? SLOWER : 1)) return;
    this.last = this.now();
    const seen = this.look();
    const settled = seen === this.seen; // a merge writes its files one by one
    this.seen = seen;
    if (!seen || !settled || seen === this.current || seen === this.bad) return;
    this.trying = true;
    const problem = await this.attempt();
    this.trying = false;
    if (this.look() !== seen) return; // changed meanwhile, so that says nothing about what is there now
    if (problem === null) this.good = seen;
    else {
      this.bad = seen;
      this.failed(problem);
    }
  }
}
