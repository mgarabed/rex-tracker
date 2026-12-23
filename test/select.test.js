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
const frame = (texts, W = 40, H = 10) => {
  const f = new Frame(W, H, look);
  for (const [x, y, s, glue] of texts) f.text(x, y, s, undefined, { glue });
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

test("text: lines the board wrapped are one line again", () => {
  const f = frame([[2, 0, "say it"], [2, 1, "again, inter", " "], [2, 2, "nationally", ""], [2, 3, "next"]]);
  assert.equal(pull(f, 0, 0, 39, 3), "say it again, internationally\nnext");
  assert.equal(pull(f, 9, 1, 39, 2), "internationally");
});

test("wrapping says how each line goes on", () => {
  const all = "a few words and averyveryverylongone, `x`";
  for (let room = 3; room < 50; room++) assert.equal(flow([{ s: all }], room).map((l) => (l.glue ?? "") + l.map((p) => p.s).join("")).join(""), all);
});

test("text: a wide character is taken from either half, once", () => {
  const f = frame([[0, 0, "a日本b"]]);
  assert.equal(pull(f, 2, 0, 3, 0), "日本");
  assert.equal(pull(f, 0, 0, 1, 0), "a日");
});

test("a selection stays in the part it began in", () => {
  const board = new Board(demo());
  draw(board, 140, 46, look);
  const f = draw(board, 140, 46, look);
  const right = pull(f, board.split, 3, 0, 45);
  assert.match(right, /Payment form/);
  assert.doesNotMatch(right, /In progress|views/);
  assert.doesNotMatch(pull(f, 2, 3, 139, 45), /Waits on/);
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

test("drawing a selection adds one picture for each row with text in it", () => {
  const f = frame([[2, 0, "one"], [2, 2, "two  "]]);
  show(f, markOf(f, { x: 0, y: 0 }, { x: 39, y: 5 }));
  assert.deepEqual(f.pics.map((p) => [p.x, p.y, p.c, p.r]), [[2, 0, 3, 1], [2, 2, 3, 1]]);
  const g = frame([]);
  g.text(2, 0, " code ", undefined, { bg: "#000000" });
  const before = textIn(g, markOf(g, { x: 3, y: 0 }, { x: 4, y: 0 }));
  const mark = markOf(g, { x: 3, y: 0 }, { x: 4, y: 0 });
  show(g, mark);
  assert.deepEqual(g.texts.map((t) => t.bg === g.C.marked), [false, true, true, false, false, false]);
  assert.equal(textIn(g, mark), before);
});

test("pointer: a click, a slip of the hand, a drag, and a drag from a button", () => {
  const f = frame([[2, 0, "Go to tab"], [2, 2, "some words"]]);
  f.hit(2, 0, 9, 1, "go");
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
  f.hit(2, 0, 9, 1, "go");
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
