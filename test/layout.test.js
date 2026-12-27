// Draws the board at every width and many heights, and after random keys, clicks and resizes. Nothing may overlap, touch
// what it shouldn't or leave the pane, and the selected item is always on the screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { ROW } from "../src/frame.js";
import { terminalsOf } from "../src/rex.js";
import { width } from "../src/text.js";
import { theme } from "../src/theme.js";
import { draw } from "../src/view.js";

const look = { cw: 16, ch: 34, colors: theme() };
const INSIDE = { bar: 0, track: 1, code: 1, button: 1, glyph: 1, dots: 1, caret: 1, tab: 1, node: 2, screen: 2, row: 2, sheet: 2, field: 2, tabs: 3, tile: 4, lane: 5 }; // what may be in what
const SOLID = new Set(["glyph", "dots", "links", "down", "hair", "scrollbar", "caret", "track", "bar"]); // text can't be over these
// Text starts on a whole pixel, so it can be off by half of one, which is up to 0.7 units.
const SIDE = 4; // the least between text and the side of its box

const overlap = (a, b, by = 0.7) => a.x < b.x + b.w - by && b.x < a.x + a.w - by && a.y < b.y + b.h - by && b.y < a.y + a.h - by;
const within = (a, b, side = 0, by = 0.1) => a.x >= b.x + side - by && a.x + a.w <= b.x + b.w - side + by && a.y >= b.y - by && a.y + a.h <= b.y + b.h + by;

// Where the letters of each part of a text are, from the top of a capital to the bottom of a "g". In the terminal's font
// they don't fill their cell either.
const inks = (f) => f.texts.filter((t) => !t.drawn).flatMap((t) => t.parts.map((p) => (p.cells
  ? { t, s: p.s, x: p.x, w: p.cells * f.cell, y: p.y - 13, h: 26, cells: true }
  : { t, s: p.s, x: p.x, w: p.w, y: p.y - 0.38 * t.size, h: 0.95 * t.size })));

function problems(f, board) {
  const out = [];
  const pane = { x: 0, y: 0, w: f.w, h: f.h };
  const ink = inks(f);
  ink.forEach((a, n) => {
    if (!within(a, pane)) out.push(`off the pane: "${a.s}" at ${a.x},${a.y}`);
    for (const b of ink.slice(n + 1)) if (overlap(a, b)) out.push(`"${a.s}" over "${b.s}"`);
  });
  for (const { x, y, s } of f.cells) if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || y >= f.H || x + width(s) > f.W) out.push(`not on the cells: "${s}" at ${x},${y}`);
  for (const p of f.pics) {
    if (![p.x, p.y, p.c, p.r].every(Number.isInteger) || p.x < 0 || p.y < 0 || p.x + p.c > f.W || p.y + p.r > f.H) out.push(`a picture off the pane: ${p.key}`);
  }
  for (const s of f.shapes) {
    if (!within(s, pane) || !(s.w > 0) || !(s.h > 0)) out.push(`${s.kind} off the pane`);
    for (const t of ink) {
      if (!overlap(t, s)) continue;
      if (SOLID.has(s.kind)) out.push(`"${t.s}" over ${s.kind}`);
      else if (!within(t, s, SIDE, t.cells ? 1.5 : 0.1)) out.push(`"${t.s}" over the edge of ${s.kind}`);
    }
  }
  f.shapes.forEach((a, n) => {
    for (const b of f.shapes.slice(n + 1)) {
      if (!overlap(a, b, 0.1)) continue;
      const kinds = [a.kind, b.kind];
      if (kinds.includes("links")) {
        if (!kinds.includes("lane")) out.push(`links over ${kinds.join(" or ")}`);
        continue;
      }
      const [big, small] = a.w * a.h >= b.w * b.h ? [a, b] : [b, a];
      if (!within(small, big) || !(INSIDE[small.kind] < INSIDE[big.kind])) out.push(`${small.kind} over ${big.kind}`);
    }
  });
  // What lights up under the pointer covers whole words, and stays on the pane. Text the terminal draws can be half a cell off
  // its line, and so a little over or under the light.
  for (const { shape: s, what } of f.hits) {
    // A link is lit as far as its text goes, because more text can follow it at once.
    if (what[0] === "link") {
      if (!within(s, pane)) out.push(`the light on ${what} off the pane`);
      for (const t of ink) if (overlap(t, s) && !within(t.cells ? { ...t, y: s.y, h: 1 } : t, s, 0, 0.7)) out.push(`the light on ${what} ends in "${t.s}"`);
      continue;
    }
    if (!within(s, pane) || s.w < 2 * f.cell || s.h < ROW) out.push(`the light on ${what} off the pane, or too small`);
    for (const t of ink) if (overlap(t, s) && !within(t.cells ? { ...t, y: s.y, h: 1 } : t, s, SIDE)) out.push(`the light on ${what} ends in "${t.s}"`);
  }
  const stops = board.stops();
  if (stops.length && !stops.includes(board.selected) && !board.reading) out.push(`${board.selected} is selected, and not in this view`);
  const seen = f.hits.some(({ what: [does, id] }) => id === board.selected && (does === "open" || does === "fold"));
  if (stops.includes(board.selected) && !board.covered && board.reveal && f.H >= 24 && !seen) out.push(`${board.selected} is selected, and not on the screen`);
  return out;
}

// Awkward data: long and strange titles, long ids, a loop, a deep chain, an epic in an epic, and no work at all.
const at = "2026-01-01T00:00:00Z";
const long = (n, over = {}) => ({
  id: `a-rather-long-project-name-${n}`, title: ["日本語のとても長いタイトル ".repeat(9), "👍🏽 \x1b[31mred\x1b]0;x\x07 ".repeat(20), "x".repeat(300), ""][n % 4], status: ["open", "in_progress", "blocked"][n % 3],
  priority: n % 5, issue_type: "feature", labels: ["you"], created_at: at, dependencies: [], ...over,
});
const on = (id, ...deps) => ({ dependencies: deps.map((n) => ({ issue_id: `a-rather-long-project-name-${id}`, depends_on_id: `a-rather-long-project-name-${n}`, type: "blocks" })) });
const AWKWARD = [
  long(0, { issue_type: "epic", status: "open" }), long(1, { issue_type: "epic", status: "open", parent: "a-rather-long-project-name-0" }),
  ...Array.from({ length: 30 }, (_, i) => long(i + 2, { ...on(i + 2, i < 20 ? i + 3 : 2, 25), parent: i % 3 ? "a-rather-long-project-name-1" : undefined })),
  ...Array.from({ length: 30 }, (_, i) => long(i + 40, { status: "in_progress" })),
  ...Array.from({ length: 5 }, (_, i) => long(i + 70, { status: "closed", closed_at: at })),
];
const PROJECTS = { demo: undefined, awkward: AWKWARD, empty: [], one: [long(3, { status: "open" })] };

// The awkward items from 40 on have a tab each, so that the wall is full of them too. Some screens aren't read, or can't be.
function project(rows) {
  const data = demo({ rows });
  if (rows !== AWKWARD) return data;
  const tabs = rows.slice(-35).map(({ id }, n) => ({
    block: `block-${n}`, window: `window-${n}`, session: "session", name: id, cwd: data.project.main,
    records: n % 6 ? [{ state: ["blocked", "error", "working", "done", "idle"][n % 5], updated_at: at }] : [],
  }));
  const screens = new Map(tabs.filter((_, n) => n % 4).map(({ block }, n) => [block, n % 5 ? Array(n).fill("日本語 and a long line ".repeat(n)) : null]));
  return Object.assign(data, terminalsOf(tabs, null), { screens });
}

// Every kind of Markdown, with long words, the terminal's own characters, and tables of all shapes.
const word = "averyveryverylongwordwithoutanyspaces".repeat(3);
const MARKDOWN = `# Title with [a link](https://example.com) and \`code\`
Some **bold**, *italic*, ~~struck~~, ***both*** and [a rather long link, with \`code\` and **bold** and 日本語 in it](https://example.com/a), [x](https://example.com).
Then https://example.com/${word}, and [local](docs/a.md).

| Name | What it is | Notes | n |
|---|:-:|---|--:|
| one | ${"some words to wrap ".repeat(12)} | \`${word}\` | 1 |
| 日本語のとても長いテキスト | 👍🏽 **ミルク** and \`x | y\` | [link](https://example.com), \`code\`. | 1000 |
| | | | |
| too | many | cells | in | this | row |

| ${Array.from({ length: 14 }, (_, i) => `column ${i}`).join(" | ")} |
|${"---|".repeat(14)}
| ${Array.from({ length: 14 }, (_, i) => `${i} `.repeat(i)).join(" | ")} |

| only a heading | ${word} |
|---|---|

> A quote, long enough to need a second line in most panes, with **bold** in it.
> - [ ] a box
> > | a | b |
> > |---|---|
> > | \`${word}\` | 日本語 |
>
> \`\`\`
> ${word}
> \`\`\`
>
---
1. [x] done
        - [ ] ${"deep and long ".repeat(9)}
- 日本語 ${word}

\`\`\`
${" ".repeat(90)}far in ${word}
\t日本語 ${"some code ".repeat(20)}
\`\`\`
>`;

const CELLS = [look, { ...look, cw: 15, ch: 36 }, { ...look, cw: 21, ch: 43 }, { ...look, cw: 13, ch: 27 }];

function check(board, W, H, how, look = CELLS[(W + H) % CELLS.length]) {
  const found = problems(draw(board, W, H, look), board);
  assert.deepEqual(found.slice(0, 5), [], `${board.view} at ${W}x${H}, cells of ${look.cw}x${look.ch}, ${how}`);
}

for (const [name, rows] of Object.entries(PROJECTS)) {
  test(`every width: ${name}`, () => {
    for (let W = 40; W <= 240; W += name === "demo" ? 1 : 3) {
      for (const view of ["list", "map", "wall"]) {
        for (const [n, how] of ["first", "open", "last", "build", "fold"].entries()) {
          const H = 16 + ((W * 7 + n * 23) % 78);
          const board = new Board(project(rows));
          draw(board, W, H, look);
          board.show(view);
          if (how === "open") board.key("enter");
          if (how === "last") for (let i = 0; i < 40; i++) board.key(view === "map" && i % 2 ? "right" : "down");
          if (how === "build" && board.item && board.can("build")) board.run("build", true);
          if (how === "fold") view === "map" ? board.key("f") : board.open("more:ready");
          check(board, W, H, how);
        }
      }
    }
  });
}

test("every width: all kinds of Markdown, scrolled from top to bottom", () => {
  for (let W = 40; W <= 240; W += 7) {
    const data = demo({ rows: [long(3, { status: "open", title: "Text", description: MARKDOWN })] });
    const board = new Board(data);
    const H = 24 + (W % 40);
    draw(board, W, H, look);
    board.key("enter");
    for (let top = -1; top !== board.pageTop;) {
      top = board.pageTop;
      check(board, W, H, `scrolled to ${top}`);
      board.pageTop += 5;
      check(board, W, H, `scrolled past ${top}`);
    }
  }
});

test("a link says where it goes while the pointer is on it, and opens that", () => {
  const board = new Board(demo(), { link: (to) => opened.push(to) });
  const opened = [];
  draw(board, 140, 80, look);
  board.open("app-61");
  const [link] = draw(board, 140, 80, look).hits.filter((h) => h.what[0] === "link");
  const says = (over) => draw(board, 140, 80, { ...look, over }).texts.some((t) => t.s === "https://example.com/docs/refusals");
  assert.equal(says(() => null), false);
  assert.equal(says((f) => f.hits.find((h) => h.what[0] === "link").what), true);
  board.click(link.what);
  assert.deepEqual(opened, ["https://example.com/docs/refusals"]);
});

test("random keys, clicks, wheels, resizes and failed reads", () => {
  let seed = 7;
  const pick = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const KEYS = ["up", "down", "down", "down", "left", "right", "enter", "esc", "tab", "1", "2", "3", "/", "a", "p", "z", "backspace", "f", "space", "pageup", "b", "g", "y"];
  for (let run = 0; run < 90; run++) {
    const board = new Board(project(Object.values(PROJECTS)[run % 4]));
    let [W, H] = [40 + pick(200), 16 + pick(70)];
    const trail = [];
    for (let i = 0; i < 40; i++) {
      const what = pick(12);
      if (what === 0) [W, H] = [40 + pick(200), 16 + pick(70)];
      else if (what === 1) board.wheel(pick(2) ? 1 : -1, pick(W));
      else if (what === 2) {
        const { hits } = draw(board, W, H, look);
        if (hits.length) board.click(hits[pick(hits.length)].what);
      } else if (what === 3) board.data.problem = pick(2) ? { kind: "error", text: "bd took too long to answer. ".repeat(9) } : null;
      else if (what === 4 && board.panel?.starting) board.started(board.panel.plan, pick(2) ? "It ended straight away." : null);
      else board.key(KEYS[pick(KEYS.length)]);
      trail.push(what);
      check(board, W, H, `run ${run}, step ${i}`);
    }
  }
});

test("wall: finished tiles don't change the size of the others, and can be scrolled to", () => {
  const tiles = (board, W, H) => draw(board, W, H, look).shapes.filter((s) => s.kind === "tile").map(({ w, h }) => `${w}x${h}`);
  const shows = (board, W, H, id) => draw(board, W, H, look).hits.some(({ what }) => what[0] === "open" && what[1] === id);
  for (const [W, H] of [[60, 30], [140, 44], [150, 24], [200, 50]]) {
    const [board, without] = [new Board(demo()), new Board(demo())];
    without.data.panes = without.data.panes.filter((p) => p.pane !== "block-3");
    without.update();
    for (const b of [board, without]) b.show("wall");
    assert.equal(tiles(board, W, H)[0], tiles(without, W, H)[0], `${W}x${H}`);
    for (let i = 0; i < 9; i++) board.wheel(1, 0), draw(board, W, H, look);
    assert.ok(shows(board, W, H, "app-31"), `${W}x${H}`);
  }
});

test("wall: an item in progress without a tab has no tile, and takes no room", () => {
  const [board, without] = [new Board(demo()), new Board(demo())];
  without.data.items = without.data.items.filter((i) => i.id !== "app-41");
  without.update();
  for (const b of [board, without]) b.show("wall");
  const [f, g] = [board, without].map((b) => draw(b, 140, 44, look).shapes.filter((s) => s.kind === "tile"));
  assert.equal(f.length, 4);
  assert.deepEqual(f, g);
});

test("wall: only finished items is not an empty wall", () => {
  const board = new Board(demo());
  const says = () => draw(board, 140, 44, look).texts.some((t) => t.s.startsWith("No item has a tab open"));
  board.data.items = board.data.items.filter((i) => i.status === "closed");
  board.update();
  board.show("wall");
  assert.equal(says(), false);
  check(board, 140, 44, "only finished");
  board.data.panes = [];
  board.update();
  assert.equal(says(), true);
});

test("a pane that is too small, or a project that can't be read, says so", () => {
  const board = new Board(demo());
  for (const [W, H] of [[1, 1], [20, 5], [39, 60], [200, 8]]) assert.ok(draw(board, W, H, look).cells.length);
  const data = Object.assign(demo({ rows: [] }), { loaded: false, problem: { kind: "no-beads", text: "No beads database here." } });
  const f = draw(new Board(data), 60, 30, look);
  assert.ok(f.texts.some((t) => t.s === "No beads database here."));
});

test("map: a dependency on an epic has a line, folded or not", () => {
  const row = (id, over) => ({ id, title: id, status: "open", priority: 2, created_at: at, dependencies: [], ...over });
  const rows = [row("a-1", { issue_type: "epic" }), row("a-2", { parent: "a-1" }), row("a-3", { dependencies: [{ issue_id: "a-3", depends_on_id: "a-1", type: "blocks" }] })];
  const board = new Board(demo({ rows }));
  board.show("map");
  for (const how of ["unfolded", "folded"]) {
    assert.equal(draw(board, 120, 40, look).shapes.filter((s) => s.kind === "links").length, 1, how);
    check(board, 120, 40, how);
    board.fold("a-1");
  }
});

// What a drawing says, line by line.
const linesOf = (f) => [...Map.groupBy(f.texts, (t) => Math.round(t.y)).entries()].sort(([a], [b]) => a - b).map(([, all]) => all.sort((a, b) => a.x - b.x).map((t) => t.s).join(" "));
const under = (id, parent, over) => ({ id, title: `Title ${id}`, status: "open", priority: 2, created_at: at, dependencies: [], parent, ...over });

test("list: an epic's row gives up its counts, then its bar, and never how much is closed", () => {
  const seen = new Set();
  for (let W = 40; W <= 240; W++) {
    for (const title of ["Search", "A title that is much too long for its row ".repeat(4)]) {
      const board = new Board(demo({ rows: [under("a-1", null, { issue_type: "epic", title }), under("a-2", "a-1"), under("a-3", "a-1", { status: "closed", closed_at: at })] }));
      const list = (f) => ({ ...f, texts: f.texts.filter((t) => !board.split || t.x < board.split * f.cell) });
      board.selected = "a-2"; // its page has no bar
      const f = draw(board, W, 40, look);
      const row = linesOf(list(f)).find((s) => s.startsWith("a-1 "));
      const [counts, bar] = [row.includes("1 ready"), f.shapes.some((s) => s.kind === "track")];
      assert.match(row, /\b1\/2\b/, `${W}`);
      assert.ok(bar || !counts, `${W}`);
      seen.add(`${bar} ${counts}`);
    }
  }
  assert.ok(seen.has("true true") && seen.has("true false"), [...seen].join());
});

test("an item's page: what is under it, and its parent, open with a click", () => {
  const rows = [
    under("a-1", null, { issue_type: "epic", status: "in_progress" }), under("a-2", "a-1", { issue_type: "feature" }), under("a-3", "a-2", { status: "closed", closed_at: at }),
    under("a-4", "a-2"), under("a-5", "a-1", { status: "closed", closed_at: at }), under("a-6", null, { issue_type: "epic" }), under("a-7", "a-1", { status: "in_progress" }),
  ];
  const board = new Board(demo({ rows }));
  const page = (id) => (board.open(id), draw(board, 60, 60, look));
  const opens = (f) => f.hits.filter((h) => h.what[0] === "open").map((h) => h.what[1]);
  let f = page("a-1");
  assert.deepEqual(opens(f), ["a-7", "a-2", "a-5"]);
  const lines = linesOf(f);
  assert.ok(lines.some((s) => s.startsWith("2/5 1 in progress")), lines.join("\n"));
  assert.ok(lines.includes("a-2 Title a-2 1/2"), lines.join("\n"));
  board.click(f.hits.find((h) => h.what[1] === "a-2").what);
  assert.equal(board.item.id, "a-2");
  f = page("a-2"); // not an epic
  assert.deepEqual(opens(f), ["a-1", "a-4", "a-3"]);
  assert.ok(linesOf(f).includes("Parent"));
  assert.ok(linesOf(page("a-6")).includes("0/0 no items yet"));
  assert.ok(!linesOf(page("a-4")).includes("Items"));
});

test("an item's page: Build is a quiet button for an epic, or another item with children", () => {
  const board = new Board(demo());
  const solid = (id) => (board.open(id), draw(board, 60, 60, look).hits.find((h) => h.what[1]?.[0] === "build").shape.solid);
  assert.deepEqual([solid("app-60"), solid("app-1"), solid("app-5")], [true, false, false]);
});

test("map: an epic's box has the same count as the list, with what is deeper in it", () => {
  const rows = [under("a-1", null, { issue_type: "epic" }), under("a-2", "a-1", { issue_type: "epic" }), under("a-3", "a-2"), under("a-4", "a-2", { status: "closed", closed_at: at }), under("a-5", "a-1")];
  const board = new Board(demo({ rows }));
  const says = () => draw(board, 60, 40, look).texts.some((t) => t.s === "1/3");
  assert.ok(says());
  board.show("map");
  assert.ok(says());
});

test("list: a row says what its item's parent is, and in progress how much under it is closed, as far as there is room", () => {
  const rows = [
    under("a-1", null, { issue_type: "feature", title: "Big plan" }), under("b-1", "a-1", { status: "in_progress" }), under("b-2", "b-1"),
    under("b-3", "b-1", { status: "closed", closed_at: at }), under("b-4", "b-4"), under("b-5", "gone"),
  ];
  const board = new Board(demo({ rows }));
  board.selected = "b-4";
  const lines = linesOf(draw(board, 90, 40, look));
  for (const line of ["No worktree or tab 1/2 · Big plan", "a-1 Big plan 1/3 1 in progress · 1 ready", "P2 b-2 Title b-2 Title b-1", "P2 b-4 Title b-4", "P2 b-5 Title b-5"]) {
    assert.ok(lines.includes(line), `${line}\n\n${lines.join("\n")}`);
  }
  for (const r of rows) if (r.id !== "a-1") r.title = "A title that is much too long for its row ".repeat(4);
  const full = linesOf(draw(new Board(demo({ rows })), 60, 40, look));
  assert.ok(full.some((s) => /^P2 b-2 A title that is [^…]*…$/.test(s)), full.join("\n")); // the item's own title comes first
});

test("list: an epic's row says what it needs or waits on itself, also without room for its counts", () => {
  const rows = [
    under("a-1", null, { issue_type: "feature", labels: ["you"] }), under("a-2", "a-1"),
    under("c-1", null, { issue_type: "feature", labels: ["you"], dependencies: [{ issue_id: "c-1", depends_on_id: "a-2", type: "blocks" }] }), under("c-2", "c-1", { status: "closed", closed_at: at }),
    under("d-1", null, { issue_type: "epic", status: "deferred" }), under("d-2", "d-1"),
  ];
  const board = new Board(demo({ rows }));
  const row = (W, id) => linesOf(draw(board, W, 40, look)).find((s) => s.startsWith(`${id} `));
  board.selected = "a-2";
  assert.deepEqual(["a-1", "c-1", "d-1"].map((id) => row(90, id)), [
    "a-1 Title a-1 0/1 you · 1 ready", "c-1 Title c-1 1/1 all done, waiting on a-2", "d-1 Title d-1 0/1 deferred · 1 ready"]);
  assert.deepEqual(["a-1", "c-1", "d-1"].map((id) => row(40, id)), ["a-1 Title a-1 0/1 you", "c-1 Title c-1 1/1 waiting on a-2", "d-1 Title d-1 0/1 deferred"]);
  // Green is only for what can be closed.
  const green = () => draw(board, 90, 40, look).pics.some((p) => p.key.includes(`${look.colors.done} 1/1`));
  assert.equal(green(), false);
  board.data.items.find((i) => i.id === "a-2").status = "closed";
  board.update();
  assert.equal(green(), true);
});

test("a label says what an item needs only once it can be started, on the page and on the map", () => {
  const rows = [under("a-1", null, { issue_type: "epic" }), under("a-2", "a-1", { status: "deferred", labels: ["build"] }), under("a-3", "a-1", { labels: ["build"] })];
  const board = new Board(demo({ rows }));
  board.open("a-1");
  const lines = linesOf(draw(board, 60, 60, look));
  for (const line of ["a-2 Title a-2 deferred", "a-3 Title a-3 build"]) assert.ok(lines.includes(line), lines.join("\n"));
  board.show("map");
  const words = draw(board, 120, 40, look).texts.map((t) => t.s);
  assert.ok(words.includes("deferred") && words.includes("build"), words.join());
});

test("an item's page: one that is its own parent has none", () => {
  const board = new Board(demo({ rows: [under("a-1", "a-1")] }));
  board.open("a-1");
  const f = draw(board, 60, 60, look);
  assert.ok(!linesOf(f).includes("Parent"));
  assert.ok(!f.hits.some((h) => h.what[0] === "open"));
});

test("list: a parent's title in the terminal's font keeps clear of the title over it", () => {
  // Rows are at every height a line can have in its cell, which takes 17 of them.
  const rows = [under("a-1", null, { issue_type: "epic", title: "日本語のとても長いタイトル ".repeat(4) }),
    ...Array.from({ length: 34 }, (_, n) => under(`b-${n}`, "a-1", { status: "in_progress", title: ["👍🏽 emoji, then a title that goes on", "a jumpy title that goes on and on, ÅÉ"][n % 2] }))];
  for (let W = 40; W <= 200; W += 23) {
    const board = new Board(demo({ rows }));
    board.open("more:progress");
    for (let n = 0; n < 34; n++) {
      board.key("down");
      check(board, W, 30, `a parent in Japanese, row ${n}`);
    }
  }
});
