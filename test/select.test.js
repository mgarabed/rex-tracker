import { test } from "node:test";
import assert from "node:assert/strict";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { Frame } from "../src/frame.js";
import { Pointer, markOf, show, textIn } from "../src/select.js";
import { flow } from "../src/text.js";
import { theme } from "../src/theme.js";
import { draw } from "../src/view.js";

const look = { cw: 16, ch: 34, colors: theme() };
// Text on lines 34 apart, in a font whose letters are as wide as a cell, so that a cell is a letter.
const LETTER = { font: "mono", size: 16 / 0.6 };
const frame = (texts, W = 40, H = 10) => {
  const f = new Frame(W, H, look);
  for (const [x, y, s, style] of texts) f.text(x * 16, y * 34 + 17, s, undefined, { ...LETTER, ...style });
  return f;
};
const pull = (f, x0, y0, x1, y1) => textIn(f, markOf(f, { x: x0, y: y0 }, { x: x1, y: y1 }));

test("text: part of a line, several lines, and either way round", () => {
  const f = frame([[2, 0, "one two"], [12, 0, "three"], [2, 1, "four"], [4, 3, "five"]]);
  assert.equal(pull(f, 6, 0, 8, 0), "two");
  assert.equal(pull(f, 8, 0, 6, 0), "two");
  assert.equal(pull(f, 0, 0, 39, 3), "one two   three\nfour\n\n  five");
  assert.equal(pull(f, 39, 3, 0, 0), pull(f, 0, 0, 39, 3));
  assert.equal(pull(f, 20, 5, 30, 8), "");
});

test("text: narrow and wide letters are taken by where they are", () => {
  const f = new Frame(40, 4, look);
  const end = f.text(32, 51, "illicit WWW"); // a cell holds two or three of the first letters, and less than one of the last
  const all = f.spread(f.texts[0]);
  assert.ok(Math.abs(all.at(-1)[1] + all.at(-1)[2] - end) < 0.001);
  assert.equal(pull(f, 0, 1, 39, 1), "illicit WWW");
  for (let x = 2; x * 16 < end; x++) {
    const here = all.filter(([, at, w]) => at + w / 2 >= x * 16 && at + w / 2 <= x * 16 + 16).map(([g]) => g).join("");
    assert.equal(pull(f, x, 1, x, 1), here.trimEnd());
  }
});

test("text: lines the board wrapped are one line again", () => {
  const f = frame([[2, 0, "say it"], [2, 1, "again, inter", { glue: " " }], [2, 2, "nationally", { glue: "" }], [2, 3, "next"]]);
  assert.equal(pull(f, 0, 0, 39, 3), "say it again, internationally\nnext");
  assert.equal(pull(f, 9, 1, 39, 2), "internationally");
});

test("wrapping says how each line goes on", () => {
  const all = "a few words and averyveryverylongone, `x`";
  for (let room = 3; room < 50; room++) assert.equal(flow([{ s: all }], room).map((l) => (l.glue ?? "") + l.map((p) => p.s).join("")).join(""), all);
  const f = new Frame(10, 10, look);
  const mixed = "ミルク and `x` 👍🏽 naïve";
  for (let room = 90; room < 700; room += 7) {
    const lines = flow([{ s: mixed }], room, ({ s }) => f.measure(s));
    for (const l of lines) assert.ok(f.measure(l[0].s) <= room);
    assert.equal(lines.map((l) => (l.glue ?? "") + l[0].s).join(""), mixed);
  }
});

test("text: a wide character is taken from either half, once", () => {
  const f = frame([]);
  f.print(0, 0, "a日本b", "#ffffff");
  assert.equal(pull(f, 2, 0, 3, 0), "日本");
  assert.equal(pull(f, 0, 0, 1, 0), "a日");
});

test("text: what a font lacks is drawn by the terminal, on its cells, and copied with the rest", () => {
  const f = new Frame(40, 4, look);
  const end = f.text(37, 60, "Café ミルク 👍🏽 done");
  assert.deepEqual(f.cells.map(({ y, s }) => [y, s]), [[1, "ミルク 👍🏽"]]);
  assert.deepEqual(f.pics.map((p) => /sans 26 #\w+ (.*?) -?\d+ \d+ \d+ \d+$/.exec(p.key)[1]), ["Café ", " done"]);
  assert.ok(Math.abs(end - 37 - f.measure("Café ミルク 👍🏽 done")) < 1);
  assert.equal(pull(f, 0, 1, 39, 1), "Café ミルク 👍🏽 done");
});

test("a selection stays in the part it began in", () => {
  const board = new Board(demo());
  draw(board, 140, 46, look);
  const f = draw(board, 140, 46, look);
  const right = pull(f, board.split, 3, 0, 45);
  assert.match(right, /Payment form/);
  assert.doesNotMatch(right, /In progress|views/);
  assert.doesNotMatch(pull(f, 2, 3, 139, 45), /Waits on/);
  assert.match(right, /• A saved card is picked by default\n ?• PaymentForm works with the keyboard alone\n/); // as they are read
  assert.match(right, /leave on this page\.\n\nOutcome\n/);
});

// A page with this text, at each size. `on` gets the frame and all that can be copied from it.
const pages = (text, sizes, on) => {
  for (const W of sizes) {
    const data = demo();
    data.details.set("app-60", { data: { description: text } });
    const board = new Board(data);
    board.W = W;
    board.open("app-60");
    const f = draw(board, W, 90, look);
    on(f, pull(f, board.split ?? 0, 3, W - 1, 87), W);
  }
};

test("a table is copied by its cells, wrapped or not", () => {
  const long = "some words that have to be wrapped, and `code` with them, until this is far too long for any of the panes here";
  const text = `Before\n\n| Name | What *it* is | n |\n|---|---|--:|\n| one | ${long} | 1 |\n| | short | |\n| two \\| 2 | **x** | [3](https://example.com) |\n\nAfter`;
  pages(text, [40, 104, 160, 240], (f, all, W) => {
    const rows = ["Name | What it is | n", `one | ${long.replaceAll("`", "")} | 1`, " | short", "two | 2 | x | 3"].join("\n");
    assert.ok(all.includes(`Before\n\n${rows}\n\nAfter`), `${W}: ${all}`);
  });
const many = `| ${"Rather long | ".repeat(6)}\n|${"---|".repeat(6)}\n| ${"several words here | ".repeat(6)}`;
  pages(many, [40], (f, all) => assert.ok(all.includes("Rather long: several words here\n".repeat(5)), all)); // too narrow for columns
});

test("part of a table is copied from where the drag began", () => {
  pages("| a | b | c |\n|---|---|---|\n| one | two | three |\n| four | five | six |", [100], (f) => {
    const at = (s) => {
      const t = f.texts.find((x) => x.s === s);
      return [Math.floor((t.x + 2) / f.cell), Math.floor(t.y / 34)];
    };
    const [[x0, y0], [x1, y1]] = [at("two"), at("five")];
    assert.equal(pull(f, x0, y0, x1 + 3, y1), "two | three\nfour | five");
    assert.equal(pull(f, x0, y0, x0 + 2, y0), "two");
  });
});

test("long lines of code are copied whole, with their spaces, and checkboxes as they were written", () => {
  const code = `  if (a)  { ${"call(one,  two); ".repeat(12)}}`;
  pages(`- [x] done\n- [ ] not done\n\n\`\`\`\nfirst\n${code}\n\`\`\``, [40, 104, 200], (f, all, W) => {
    assert.match(all, /\[x\] +done\n *\[ \] +not done\n/);
    assert.ok(all.includes(code.trim()), `${W}: ${all}`);
  });
});

test("the build panel's error and command can be copied whole", () => {
  const board = new Board(demo());
  board.open("app-60");
  const plan = { id: "app-60", title: "Retry", waits: [], line: `cd /r && claude 'Work on ${"beads item app-60, ".repeat(8)}now'`, folder: "/r" };
  board.panel = { kind: "command", plan, reason: "zsh:1: command not found: claude" };
  for (const W of [40, 60, 140]) {
    const f = draw(board, W, 46, look);
    const all = pull(f, board.split ?? 0, 3, W - 1, 42);
    assert.ok(all.split("\n").includes(board.panel.reason), all);
    assert.ok(all.split("\n").some((l) => l.trim() === plan.line), all);
  }
});

test("drawing a selection adds a box for each line with text in it, as wide as the text", () => {
  const f = frame([[2, 0, "one"], [2, 2, "two  "]]);
  show(f, markOf(f, { x: 0, y: 0 }, { x: 39, y: 5 }));
  const boxes = f.shapes.filter((s) => s.kind === "marked").map((s) => [s.x, s.y, s.w, s.h].map((v) => Math.round(v) + 0));
  assert.deepEqual(boxes, [[32, 0, 48, 35], [32, 68, 48, 35]]);
});

test("every cell of every line on a page can be dragged over", () => {
  const board = new Board(demo());
  const f = draw(board, 140, 46, look);
  for (const t of f.texts) {
    const y = Math.round(t.y / 34 - 0.5);
    const x = Math.floor((t.x + t.w / 2) / f.cell);
    assert.ok(textIn(f, markOf(f, { x: x - 1, y }, { x: x + 1, y })), t.s);
  }
});

test("pointer: a click, a slip of the hand, a drag, and a drag from a button", () => {
  const f = frame([[2, 0, "Go to tab"], [2, 2, "some words"]]);
  f.hit(32, 0, 144, 34, "go");
  const p = new Pointer();
  const doing = (...at) => {
    p.press(f, ...at[0]);
    at.slice(1).forEach((to) => p.drag(f, ...to));
    return p.release(f);
  };
  assert.deepEqual(doing([3, 0]), { click: ["go"] });
  assert.deepEqual(doing([3, 0], [4, 0]), { click: ["go"] });
  assert.deepEqual(doing([2, 0], [6, 0], [3, 0]), { text: "Go" });
  assert.deepEqual(doing([2, 2], [3, 2]), { text: "so" });
  assert.equal(p.clear(), true);
  assert.equal(p.clear(), false);
  assert.equal(doing([30, 8]), null);
  assert.equal(doing([30, 8], [35, 9]), null);
  assert.equal(p.mark, null);
  assert.equal(p.release(f), null);
});

test("pointer: what is under it is lit, more while pressed and until the click is done, and not while selecting", () => {
  const f = frame([[2, 0, "Go to tab"], [2, 2, "some words"]]);
  f.hit(32, 0, 144, 34, "go");
  const p = new Pointer();
  const lit = () => p.hot(f) && [p.hot(f).hit.what[0], p.hot(f).pressed];
  assert.equal(lit(), null);
  p.at = { x: 3, y: 0 };
  assert.deepEqual(lit(), ["go", false]);
  p.press(f, 3, 0);
  assert.deepEqual(lit(), ["go", true]);
  p.release(f);
  assert.deepEqual(lit(), ["go", true]);
  p.tapped = null;
  assert.deepEqual(lit(), ["go", false]);
  p.press(f, 3, 0);
  p.drag(f, 8, 0);
  assert.equal(lit(), null);
  p.clear();
  p.at = { x: 3, y: 2 };
  assert.equal(lit(), null);
});
