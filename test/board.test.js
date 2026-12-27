import { test } from "node:test";
import assert from "node:assert/strict";
import { Board, WIDE } from "../src/board.js";
import { demo } from "../src/demo.js";

function board({ W = WIDE, view = "list", ...options } = {}) {
  const calls = [];
  const act = Object.fromEntries(["start", "go", "pull", "copy", "refresh"].map((name) => [name, (x) => calls.push([name, x?.id ?? x])]));
  const b = new Board(demo(options), act);
  b.W = W;
  if (view !== "list") b.show(view);
  return Object.assign(b, { calls });
}
const press = (b, keys) => keys.split(" ").map((k) => b.key(k)).at(-1);
const row = (id, over = {}) => ({ id, title: `Title ${id}`, status: "open", priority: 2, created_at: "2026-01-01T00:00:00Z", dependencies: [], ...over });

test("a narrow pane: Enter opens the item over the list, Esc and q go back, then q quits", () => {
  const b = board({ W: 60 });
  press(b, "down enter");
  assert.equal(b.covered, true);
  assert.equal(b.item.id, "app-21");
  press(b, "down");
  assert.equal(b.item.id, "app-41");
  press(b, "esc");
  assert.equal(b.covered, false);
  assert.equal(b.selected, "app-41");
  press(b, "enter");
  assert.equal(press(b, "q"), undefined);
  assert.equal(press(b, "q"), "quit");
});

test("a wide pane shows the item beside the list and the map, and over the wall", () => {
  for (const [view, covered] of [["list", false], ["map", false], ["wall", true]]) {
    const b = board({ view });
    press(b, "enter");
    assert.equal(b.covered, covered, view);
  }
});

test("keys only reach what each view draws", () => {
  for (const view of ["list", "map", "wall"]) {
    const b = board({ view });
    for (const k of ["down", "right", "down", "up", "right", "left"].flatMap((x) => Array(9).fill(x))) {
      press(b, k);
      assert.ok(b.stops().includes(b.selected), `${view}: ${b.selected}`);
    }
  }
});

test("map: arrows go to the nearest box, and folding keeps the selection on something drawn", () => {
  const b = board({ view: "map" });
  press(b, "right");
  assert.equal(b.selected, "app-12");
  press(b, "right right");
  assert.equal(b.selected, "app-13");
  press(b, "f");
  assert.equal(b.selected, "app-1");
  assert.ok(!b.stops().includes("app-13"));
  press(b, "f");
  assert.equal(b.selected, "app-13");
  b.click(["fold", "app-2"]); // another epic: the selection stays
  assert.equal(b.selected, "app-13");
  b.pick("app-2");
  press(b, "f");
  assert.equal(b.laneOf(b.selected).id, "app-2");
});

test("scrolling: the item's page and the build panel scroll, and a hidden page doesn't", () => {
  const b = board({ W: 60 });
  press(b, "space space");
  assert.equal(b.pageTop, 0);
  b.open("app-60");
  press(b, "space b");
  assert.equal(b.pageTop, 0);
  press(b, "space");
  assert.equal(b.pageTop, 8);
  press(b, "esc esc enter");
  assert.equal(b.pageTop, 0);
});

test("filter: the selection moves to a match, and Enter can't open what is hidden", () => {
  const b = board();
  press(b, "/ r e t r y");
  assert.equal(b.selected, "app-60");
  press(b, "z z enter");
  assert.equal(b.reading, false);
  press(b, "b enter");
  assert.deepEqual(b.calls, []);
  press(b, "esc");
  assert.equal(b.filter, "");
  assert.ok(b.stops().includes(b.selected));
});

test("pasted text is never taken as keys", () => {
  const b = board();
  b.paste("b\r");
  assert.equal(b.panel, null);
  press(b, "/");
  b.paste("pay");
  assert.equal(b.filter, "pay");
});

test("Show more opens a section in place", () => {
  const b = board();
  b.click(["open", "more:ready"]);
  assert.ok(b.stops().includes("app-71"));
  assert.ok(b.stops().includes(b.selected));
});

test("each view remembers its item", () => {
  const b = board();
  b.open("app-60");
  press(b, "2");
  assert.ok(b.stops().includes(b.selected));
  press(b, "1");
  assert.equal(b.selected, "app-60");
});

test("new data: the selection stays, or goes to the row that took its place", () => {
  const b = board({ rows: ["a-1", "a-2", "a-3"].map((id) => row(id)) });
  press(b, "down");
  b.data = demo({ rows: ["a-0", "a-1", "a-2", "a-3"].map((id) => row(id)) });
  b.update();
  assert.equal(b.selected, "a-2");
  b.reveal = false;
  b.update();
  assert.equal(b.reveal, false); // a refresh doesn't undo scrolling
  b.data = demo({ rows: ["a-0", "a-1", "a-3"].map((id) => row(id)) });
  b.update();
  assert.equal(b.selected, "a-3");
  b.data = demo({ rows: [] });
  b.update();
  assert.equal(b.item, null);
  press(b, "enter");
  press(b, "b");
  b.data = demo({ rows: [row("a-9")] });
  b.update();
  assert.equal(b.selected, "a-9");
});

test("wall: a closed item keeps its tile and the selection, after those in progress, until its tab closes", () => {
  const b = board({ view: "wall" });
  assert.deepEqual(b.stops(), ["app-11", "app-21", "app-42", "app-31"], "app-41 is in progress without a tab");
  press(b, "down");
  assert.equal(b.selected, "app-21");
  const closed = new Date().toISOString();
  b.data = { ...b.data, items: b.data.items.map((i) => (i.id === "app-21" ? { ...i, status: "closed", closed } : i)) };
  b.update();
  assert.deepEqual(b.stops(), ["app-11", "app-42", "app-21", "app-31"], "last closed first");
  assert.deepEqual([b.selected, b.tiles()[2].state.text, b.can("go")], ["app-21", "Complete", true]);
  press(b, "g down");
  assert.deepEqual([b.calls, b.selected], [[["go", "app-21"]], "app-31"]);
  press(b, "up");
  b.data = { ...b.data, panes: b.data.panes.filter((p) => p.pane !== "block-1") };
  b.update();
  assert.deepEqual([b.stops(), b.selected], [["app-11", "app-42", "app-31"], "app-31"]);
  press(b, "up");
  b.data = { ...b.data, panes: b.data.panes.filter((p) => p.pane !== "block-2") };
  b.update();
  assert.deepEqual([b.stops(), b.selected], [["app-11", "app-31"], "app-31"], "one in progress goes with its tab too");
});

test("an item opened from a link stays open though the list doesn't have it", () => {
  const b = board();
  b.click(["open", "app-30"]);
  b.update();
  assert.equal(b.item.id, "app-30");
  assert.equal(b.can("build"), false);
});

test("build: asks first, starts once, and says why when it couldn't", () => {
  const b = board();
  b.open("app-60");
  press(b, "b");
  assert.equal(b.panel.kind, "confirm");
  assert.equal(b.panel.plan.argv.at(-1).includes("app-60"), true);
  press(b, "enter enter esc");
  assert.deepEqual(b.calls, [["start", "app-60"]]);
  assert.equal(b.panel.starting, true);
  b.started(b.panel.plan, "No such command.");
  assert.deepEqual([b.panel.kind, b.panel.reason], ["command", "No such command."]);
  press(b, "enter");
  assert.equal(b.calls[1][0], "copy");
  assert.equal(b.panel, null);
});

test("build: not for an item with a tab, a closed one, or one that isn't on the screen", () => {
  const b = board();
  press(b, "b");
  assert.equal(b.panel, null); // app-11 has a tab
  press(b, "g");
  assert.deepEqual(b.calls, [["go", "app-11"]]);
  b.open("app-31");
  press(b, "b");
  assert.equal(b.panel, null);
});

test("build: without asking, or by hand, when the settings say so", () => {
  const now = board({ settings: { confirm: false } });
  now.open("app-60");
  press(now, "b");
  assert.deepEqual(now.calls, [["start", "app-60"]]);
  const copy = board({ settings: { target: "copy" } });
  copy.open("app-60");
  press(copy, "b");
  assert.equal(copy.panel.kind, "command");
  assert.deepEqual(copy.calls, []);
});

test("build: an item that still waits on others is always asked about, and says so", () => {
  const b = board({ settings: { confirm: false } });
  b.open("app-13");
  press(b, "b");
  assert.deepEqual([b.panel.kind, b.panel.plan.waits, b.calls], ["confirm", ["app-11", "app-12", "app-50"], []]);
});

test("build: a title can't put escape sequences in the command", () => {
  const b = board({ rows: [row("a-1", { title: "x\x1b[201~\nrm -rf y" })], settings: { prompt: "Do {title}" } });
  press(b, "b");
  assert.doesNotMatch(JSON.stringify(b.panel.plan), /\\u001b|\\n/);
});

test("epics: the keys reach their rows, and Enter opens one", () => {
  const b = board({ W: 60 });
  press(b, "down down down down down down");
  assert.equal(b.selected, "app-1");
  press(b, "down down enter");
  assert.deepEqual([b.item.id, b.covered], ["app-3", true]);
  press(b, "esc / s e a r c h");
  assert.deepEqual(b.stops(), ["app-2", "app-22"]);
  press(b, "enter");
  assert.equal(b.item.id, "app-2");
});
