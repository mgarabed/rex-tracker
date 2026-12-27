// Following the board's own files. The last tests run a copy of the board, change its files and watch what it does.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { Pointer } from "../src/select.js";
import { theme } from "../src/theme.js";
import { ROOT, Updater, occupied, reasonIn, stamp } from "../src/update.js";
import { draw } from "../src/view.js";

// An Updater whose files, clock and trial are made up. `pass` lets seconds go by, with a tick in each.
function updater(over = {}) {
  const state = { files: "one", now: 0, busy: false, answer: null, tried: 0, restarts: 0, said: [] };
  const u = new Updater({
    look: () => state.files, now: () => state.now, occupied: () => state.busy,
    attempt: async () => (state.tried++, state.answer), restart: () => state.restarts++, failed: (text) => state.said.push(text), ...over,
  });
  const pass = async (seconds, hidden) => {
    for (let i = 0; i < seconds; i++) state.now += 1000, await u.tick(hidden);
  };
  return Object.assign(state, { u, pass });
}

function copy(t) {
  const root = mkdtempSync(join(tmpdir(), "board-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const part of ["bin", "fonts", "src", "package.json"]) cpSync(join(ROOT, part), join(root, part), { recursive: true });
  return root;
}
const edit = (root, path, change) => writeFileSync(join(root, path), change(readFileSync(join(root, path), "utf8")));

test("a change is tried and then used, but only once the files have stopped changing", async () => {
  const s = updater();
  await s.pass(20);
  assert.equal(s.tried, 0);
  for (let i = 0; i < 10; i++) s.files = `half ${i}`, await s.pass(3);
  assert.equal(s.tried, 0);
  s.files = "two";
  await s.pass(8);
  assert.deepEqual([s.tried, s.restarts > 0], [1, true]);
});

test("files that go back to what is running, or can't be read, change nothing", async () => {
  const s = updater();
  s.files = "two";
  await s.pass(3);
  s.files = "one";
  await s.pass(20);
  s.files = null;
  await s.pass(20);
  assert.deepEqual([s.tried, s.restarts], [0, 0]);
});

test("a hidden board looks five times less often", async () => {
  const count = async (hidden) => {
    let looks = 0;
    await updater({ look: () => (looks++, "one") }).pass(60, hidden);
    return looks - 1;
  };
  assert.deepEqual([await count(false), await count(true)], [20, 4]);
});

test("new code that doesn't start is said once, and tried again only after another change", async () => {
  const s = updater();
  Object.assign(s, { files: "broken", answer: "It broke." });
  await s.pass(60);
  assert.deepEqual([s.tried, s.restarts, s.said], [1, 0, ["It broke."]]);
  Object.assign(s, { files: "fixed", answer: null });
  await s.pass(8);
  assert.deepEqual([s.tried, s.restarts > 0], [2, true]);
});

test("files that change during the trial, or while waiting after it, are tried again", async () => {
  const s = updater({ attempt: async () => (s.tried++ || (s.files = "three"), null) });
  s.files = "two";
  await s.pass(7);
  assert.deepEqual([s.tried, s.restarts], [1, 0]);
  s.busy = true;
  await s.pass(10);
  assert.equal(s.tried, 2);
  s.files = "four";
  s.busy = false;
  await s.pass(1);
  assert.equal(s.restarts, 0);
  await s.pass(8);
  assert.deepEqual([s.tried, s.restarts > 0], [3, true]);
});

test("a restart waits, without another trial, until nothing would be lost", async () => {
  const s = updater();
  Object.assign(s, { files: "two", busy: true });
  await s.pass(60);
  assert.deepEqual([s.tried, s.restarts], [1, 0]);
  s.busy = false;
  await s.pass(1);
  assert.deepEqual([s.tried, s.restarts], [1, 1]);
});

test("what it waits for: typing, a Build panel, the pointer, a build that is starting and running programs", () => {
  const now = () => {
    const board = new Board(demo());
    const frame = draw(board, 156, 68, { cw: 16, ch: 34, colors: theme() });
    return { board, frame, pointer: new Pointer(), store: {} };
  };
  const check = (change, wanted) => {
    const at = now();
    change(at);
    assert.equal(occupied(at), wanted, String(change));
  };
  check(() => {}, false);
  check(({ board }) => board.key("enter"), false);
  check(({ board }) => board.key("/"), true);
  check(({ board }) => (board.key("/"), board.key("a"), board.key("enter")), false); // the filter itself is kept
  check(({ board }) => (board.pick("app-60"), board.key("b")), true);
  check(({ board }) => (board.pick("app-60"), board.key("b"), board.key("enter")), true);
  check(({ pointer, frame }) => pointer.press(frame, 4, 1), true);
  check(({ pointer, frame }) => (pointer.press(frame, 2, 1), pointer.drag(frame, 8, 1), pointer.release(frame)), true); // selected
  check((at) => (at.store.starting = true), true);
  check((at) => (at.running = 1), true);
});

test("a restarted board is on the same view, item and page, even before its items are read", () => {
  const old = new Board(demo());
  for (const k of ["/", "c", "a", "r", "enter"]) old.key(k);
  old.toggle(old.expanded, "later");
  old.show("map");
  old.pick("app-13");
  old.key("enter");
  Object.assign(old, { pageTop: 7, mapY: 5 });
  const data = { ...demo(), loaded: false, items: [], ready: new Set() };
  const board = new Board(data);
  board.restore(JSON.parse(JSON.stringify(old.state())));
  board.update(); // the terminals can be read before the items
  assert.equal(board.view, "map");
  Object.assign(data, demo());
  board.update();
  assert.equal(board.item.id, "app-13");
  assert.deepEqual(board.state(), old.state());
});

test("a page that is still being read keeps where it was scrolled to", () => {
  const board = new Board(demo());
  const look = { cw: 16, ch: 34, colors: theme() };
  const { details } = board.data;
  board.key("enter");
  board.data.details = new Map();
  board.pageTop = 6;
  draw(board, 60, 24, look);
  assert.equal(board.pageTop, 6);
  board.data.details = details;
  draw(board, 60, 24, look);
  assert.equal(board.pageTop, 6);
});

test("a selected item that is gone, and state that makes no sense, leave a board that works", () => {
  const board = new Board(demo());
  board.restore({ selected: "app-999", reading: true });
  assert.ok(board.stops().includes(board.selected));
  assert.equal(board.reading, false);
  for (const state of [null, 7, {}, { view: "x", selected: 4, left: 3, expanded: "no", folded: null, pageTop: "1" }]) board.restore(state);
  assert.equal(board.view, "list");
  draw(board, 156, 68, { cw: 16, ch: 34, colors: theme() });
});

test("stamp: follows bin, fonts, src and package.json of its own folder, and not what editors leave there", (t) => {
  const root = copy(t);
  const seen = [stamp(root)];
  const differs = (yes) => {
    const next = stamp(root);
    assert.equal(next !== seen.at(-1), yes);
    seen.push(next);
  };
  for (const path of ["bin/rex-tracker.js", "fonts/Inter-LICENSE.txt", "src/read.lua", "package.json"]) edit(root, path, (s) => `${s}\n`), differs(true);
  writeFileSync(join(root, "README.md"), "x");
  writeFileSync(join(root, "src/.app.js.swp"), "x");
  differs(false);
  rmSync(join(root, "src/wall.js"));
  differs(true);
  rmSync(join(root, "src"), { recursive: true });
  assert.equal(stamp(root), null);
});

test("the trial passes for this code, and fails for code that can't load, start or draw", (t) => {
  const attempt = (path, change, env = {}) => {
    const root = copy(t);
    if (path) edit(root, path, change);
    const r = spawnSync(process.execPath, [join(root, "bin/rex-tracker.js"), "--demo"], { encoding: "utf8", env: { ...process.env, REX_TRACKER_TRIAL: "1", ...env } });
    return r.status === 0 ? null : reasonIn({ code: r.status, stderr: r.stderr });
  };
  assert.equal(attempt(), null);
  assert.equal(attempt(null, null, { REX_TRACKER_STATE: JSON.stringify({ view: "wall", selected: "gone-1", reading: true }) }), null);
  assert.match(attempt("src/list.js", (s) => `${s}\n<<<<<<< HEAD\n`), /^SyntaxError: /);
  assert.match(attempt("src/app.js", (s) => s.replace("const input = new Input();", "const input = nothing;")), /^ReferenceError: nothing/);
  assert.match(attempt("src/wall.js", (s) => s.replace(/export function wall\(.*\{/, "$& nothing();")), /^ReferenceError: nothing/);
});

// Side by side, because each takes as long as the board takes to notice.
describe("an open board", { concurrency: true, skip: !process.execve && "this Node can't restart it" }, () => {
  // The demo in a process of its own, with pipes that pass for a terminal.
  async function open(t) {
    const root = copy(t);
    const log = join(root, "log");
    const terminal = join(root, "terminal.mjs");
    writeFileSync(terminal, "process.stdin.isTTY = true; Object.assign(process.stdout, { isTTY: true, columns: 120, rows: 40 });");
    const env = { ...process.env, REX_TRACKER_LOG: log };
    const child = spawn(process.execPath, ["--import", terminal, join(root, "bin/rex-tracker.js"), "--demo"], { env, stdio: ["pipe", "pipe", "inherit"] });
    t.after(() => child.kill("SIGKILL"));
    const b = { root, child, out: "", log: () => (existsSync(log) ? readFileSync(log, "utf8") : ""), ended: new Promise((resolve) => child.on("exit", resolve)) };
    child.stdout.setEncoding("utf8").on("data", (s) => (b.out += s));
    b.until = async (what) => {
      while (!what()) assert.equal(child.exitCode ?? child.signalCode, null), await new Promise((r) => setTimeout(r, 50));
    };
    await b.until(() => b.log().startsWith("list ")); // its text is in pictures, so the log says what was drawn
    child.stdin.write("2");
    return b;
  }

  test("keeps running when its new code is broken, and says so", { timeout: 30000 }, async (t) => {
    const b = await open(t);
    edit(b.root, "src/view.js", (s) => `${s}\n<<<<<<< HEAD\n`);
    await b.until(() => /The update doesn't start, so this is still the old version. SyntaxError/.test(b.log()));
    const drawn = b.log().length;
    b.child.stdin.write("1");
    await b.until(() => /^list /m.test(b.log().slice(drawn)));
    assert.doesNotMatch(b.out, /\x1b\[\?1049l/);
    b.child.stdin.write("\x03");
    assert.equal(await b.ended, 0);
  });

  test("lights what is under the pointer, and nothing once the pointer is outside the pane", { timeout: 30000 }, async (t) => {
    const b = await open(t);
    const shapes = () => [...b.out.matchAll(/\x1b\]22;(\w+)/g)].map((m) => m[1]);
    b.child.stdin.write("1\x1b[6;34;16t\x1b[?1016;2$y");
    await b.until(() => b.out.includes("\x1b[?1016h"));
    const move = (x) => { // down the rows of the list
      for (let y = 10; y < 28; y++) b.child.stdin.write(`\x1b[<35;${x};${y * 34 + 9}M`);
    };
    move(1);
    await b.until(() => shapes().at(-1) === "pointer");
    move(0); // the first pixel, where Rex puts a pointer that is to the left of the pane
    await b.until(() => shapes().at(-1) === "default");
    const drawn = b.log().length;
    move(0);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(shapes().at(-1), "default");
    assert.equal(b.log().length, drawn);
    b.child.stdin.write("\x03");
    assert.equal(await b.ended, 0);
    assert.match(b.out, /\x1b\[\?1016l/);
  });

  test("restarts into code that works, as the same process and on the same view", { timeout: 30000 }, async (t) => {
    const b = await open(t);
    edit(b.root, "src/app.js", (s) => s.replace("log(`${board.view}", "log(`${board.note?.text} ${board.view}"));
    await b.until(() => /^Updated\. /m.test(b.log()));
    const [before, after] = b.out.split("\x1b[?1049l"); // the old board put the terminal back first
    assert.match(before, /\x1b_Ga=d,d=A.*\x1b\[\?1003l.*\x1b\[\?25h$/s);
    assert.match(after, /^\x1b\[\?1049h/);
    assert.doesNotMatch(b.out, /\x1b\[2J/);
    assert.match(b.log().trim().split("\n").at(-1), /^Updated\. map /);
    b.child.stdin.write("\x03");
    assert.equal(await b.ended, 0);
  });
});
