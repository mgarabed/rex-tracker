// Runs the drawing engine against a stand-in for Rex's terminal, with the behaviour that was measured there: clearing the
// screen destroys all pictures, and past a limit the oldest are dropped.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { Input } from "../src/input.js";
import { Screen } from "../src/screen.js";
import { glyphs, safe } from "../src/text.js";
import { theme } from "../src/theme.js";
import { draw } from "../src/view.js";

class Terminal {
  constructor(limit = 120e6) {
    Object.assign(this, { limit, images: new Map(), placed: new Map(), cells: new Map(), replies: "", clears: 0, x: 0, y: 0 });
  }
  write(s) {
    for (const [t] of s.matchAll(/\x1b_G[^\x1b]*\x1b\\|\x1b\[[0-9;?]*[A-Za-z]|[^\x1b]/gu)) {
      if (t.startsWith("\x1b_G")) this.graphics(t.slice(3, -2));
      else if (/^\x1b\[\d+;\d+H$/.test(t)) [this.y, this.x] = t.slice(2, -1).split(";").map((n) => n - 1);
      else if (/^\x1b\[[0-3]?J$/.test(t)) this.lose(true);
      else if (!t.startsWith("\x1b")) this.cells.set(`${this.x++},${this.y}`, t);
    }
  }
  lose(cleared = false) {
    if (cleared) this.clears++, this.cells.clear();
    this.images.clear();
    this.placed.clear();
  }
  graphics(t) {
    const [head, data = ""] = t.split(";");
    const k = Object.fromEntries(head.split(",").map((p) => p.split("=")));
    if (this.sending) {
      this.sending.data += data;
      if (k.m !== "1") this.keep();
    } else if (k.a === "t") {
      this.sending = { id: k.i, data };
      if (k.m !== "1") this.keep();
    } else if (k.a === "p") {
      const ok = this.images.has(k.i);
      if (ok) this.placed.set(`${k.i}/${k.p}`, { x: this.x, y: this.y, c: k.c, r: k.r, z: k.z });
      if (k.q !== "2" && !(ok && k.q === "1")) this.replies += `\x1b_Gi=${k.i},p=${k.p};${ok ? "OK" : "ENOENT:no such image"}\x1b\\`;
    } else if (k.d === "I") {
      this.images.delete(k.i);
      for (const key of this.placed.keys()) if (key.startsWith(`${k.i}/`)) this.placed.delete(key);
    } else if (k.d === "i") this.placed.delete(`${k.i}/${k.p}`);
    else assert.fail(`an unexpected command: ${head}`);
  }
  keep() {
    const png = Buffer.from(this.sending.data, "base64");
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.equal(zlib.inflateSync(png.subarray(41, 41 + png.readUInt32BE(33))).length, (w * 4 + 1) * h);
    this.images.set(this.sending.id, w * h * 4);
    this.sending = null;
    for (const [id] of this.images) {
      if ([...this.images.values()].reduce((a, b) => a + b, 0) <= this.limit) break;
      this.images.delete(id);
      for (const key of this.placed.keys()) if (key.startsWith(`${id}/`)) this.placed.delete(key);
    }
  }
}

const look = { cw: 16, ch: 34, colors: theme() };
function setup(limit, options) {
  const terminal = new Terminal(limit);
  const screen = new Screen((s) => terminal.write(s), options);
  const board = new Board(demo());
  const input = new Input();
  const frame = (W, H, spin = 0) => {
    const f = draw(board, W, H, { ...look, spin });
    screen.draw(f);
    for (let i = 0; terminal.replies && i < 5; i++) { // as app.js does
      const said = input.feed(terminal.replies);
      terminal.replies = "";
      if (said.map((e) => screen.reply(e.image, e.ok)).some(Boolean)) screen.draw(f);
    }
    return f;
  };
  return { terminal, screen, board, frame };
}

// What is on the terminal is what the frame says, no more and no less.
function same(terminal, f, where) {
  const pics = (list) => [...new Set(list.map((p) => [p.x, p.y, p.c, p.r, p.z].join()))].sort();
  assert.deepEqual(pics([...terminal.placed.values()]), pics(f.pics), `pictures ${where}`);
  const cells = new Map();
  for (const t of f.cells) {
    let { x } = t;
    for (const [g, w] of glyphs(safe(t.s))) cells.set(`${x},${t.y}`, g), x += w;
  }
  for (let y = 0; y < f.H; y++) for (let x = 0; x < f.W; x++) {
    assert.equal(terminal.cells.get(`${x},${y}`) ?? " ", cells.get(`${x},${y}`) ?? " ", `the cell at ${x},${y} ${where}`);
  }
}

test("after many resizes in every view, everything is on the screen and nothing is left over", () => {
  const { terminal, screen, board, frame } = setup();
  for (const view of ["list", "map", "wall"]) {
    board.show(view);
    for (let i = 0; i < 40; i++) {
      screen.reset();
      const [W, H] = [44 + ((i * 37) % 190), 20 + ((i * 13) % 60)];
      const f = frame(W, H);
      same(terminal, f, `${view} ${W}x${H}`);
      board.key(["down", "enter", "right", "esc"][i % 4]);
      same(terminal, frame(W, H, i), `${view} ${W}x${H} after a key`);
    }
  }
  assert.equal(terminal.clears, 0);
  assert.equal(screen.retries, 0);
});

test("pictures the terminal lost are sent again", () => {
  const { terminal, screen, frame } = setup();
  frame(150, 60);
  terminal.lose();
  screen.reset();
  same(terminal, frame(150, 60), "after a loss");
  assert.ok(screen.retries > 0);
});

test("a terminal that keeps no pictures doesn't make it draw forever", () => {
  const { screen, frame } = setup(0);
  for (let i = 0; i < 30; i++) screen.reset(), frame(150, 60);
  assert.ok(screen.retries <= 500);
});

test("a board that is open for long keeps repairing its pictures", () => {
  const clock = { now: 0 };
  const { terminal, screen, frame } = setup(undefined, { now: () => clock.now });
  for (let i = 0; i < 20; i++) {
    clock.now += 60000;
    terminal.lose();
    screen.reset();
    same(terminal, frame(150, 60), `loss ${i}`);
  }
});

test("memory stays in the budget, and what is on the screen is never dropped", () => {
  const { terminal, screen, board, frame } = setup(120e6, { budget: 1e6 });
  for (let i = 0; i < 60; i++) {
    board.show(["list", "map", "wall"][i % 3]);
    screen.reset();
    same(terminal, frame(80 + i * 2, 60, i), `step ${i}`);
    const shown = new Set([...screen.placed.values()].map((p) => p.id));
    assert.ok(screen.bytes <= 1e6 || [...screen.images.values()].every((v) => shown.has(v.id)));
  }
  assert.equal([...terminal.images.values()].reduce((a, b) => a + b, 0), screen.bytes);
});

test("only what is new is sent: nothing for the same frame, and little for what was seen before, wherever it is scrolled to", () => {
  const { screen, board } = setup();
  const send = () => screen.draw(draw(board, 156, 40, look));
  const key = (k) => (board.key(k), send());
  assert.ok(send() < 1e6);
  assert.ok(send() < 100);
  assert.ok(key("down") < 250e3); // a page of text
  assert.ok(key("up") < 20e3);
  key("space");
  for (let i = 0; i < 6; i++) assert.ok((board.pageTop--, send()) < 20e3);
  for (let i = 0; i < 9; i++) board.wheel(1, 0), send();
  for (let i = 0; i < 9; i++) assert.ok((board.wheel(-1, 0), send()) < 20e3);
  assert.ok(screen.bytes < 48e6 / 2);
});

test("text from outside can't reach the terminal as a command", () => {
  let sent = "";
  const screen = new Screen((s) => (sent += s));
  screen.draw({ pics: [], cells: [{ x: 0, y: 0, s: "a\x1b]52;c;aGk=\x07b\x1b[2Jc", c: "#ffffff" }], W: 20, H: 2 });
  assert.doesNotMatch(sent, /\x1b\]|\x07|2J/);
  assert.match(sent, /abc/);
});
