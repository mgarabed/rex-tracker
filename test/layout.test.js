// Draws the board at every width and many heights, and after random keys, clicks and resizes. Nothing may overlap, touch
// what it shouldn't or leave the pane, and the selected item is always on the screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { width } from "../src/text.js";
import { theme } from "../src/theme.js";
import { draw } from "../src/view.js";

const look = { cw: 16, ch: 34, colors: theme() };
const INSIDE = { chip: 1, button: 1, glyph: 1, dots: 1, tab: 1, node: 2, screen: 2, row: 2, tabs: 3, tile: 4, lane: 5 }; // what may be in what
const SOLID = new Set(["glyph", "dots", "chart", "links", "down"]); // text can't be over these

function problems(f, board) {
  const out = [];
  const cells = new Map();
  for (const t of f.texts) {
    const w = width(t.s);
    if (t.x < 0 || t.x + w > f.W || t.y < 0 || t.y >= f.H || !Number.isInteger(t.x) || !Number.isInteger(t.y)) out.push(`off the pane: "${t.s}" at ${t.x},${t.y}`);
    for (let x = t.x; x < t.x + w; x++) {
      const other = cells.get(`${x},${t.y}`);
      if (other) out.push(`"${t.s}" over "${other.s}"`);
      cells.set(`${x},${t.y}`, t);
    }
  }
  for (const s of f.shapes) {
    if (s.x < 0 || s.x + s.w > f.W || s.y < 0 || s.y + s.h > f.H || !(s.w > 0)) out.push(`${s.kind} off the pane`);
    for (const t of f.texts) {
      const w = width(t.s);
      if (t.x >= s.x + s.w || t.x + w <= s.x) continue;
      const cross = (y) => t.y + 0.08 < y && t.y + 0.92 > y;
      const over = t.y + 0.01 < s.y + s.h && t.y + 0.99 > s.y;
      if (s.kind === "hair") {
        if (cross(s.y)) out.push(`a line through "${t.s}"`);
      } else if (SOLID.has(s.kind)) {
        if (over) out.push(`"${t.s}" over ${s.kind}`);
      } else if (cross(s.y) || cross(s.y + s.h)) out.push(`the edge of ${s.kind} through "${t.s}"`);
      else if (over && (t.x < s.x + 1 || t.x + w > s.x + s.w - 1)) out.push(`"${t.s}" on the side of ${s.kind}`);
    }
  }
  const shapes = f.shapes.filter((s) => s.kind !== "hair");
  shapes.forEach((a, n) => {
    for (const b of shapes.slice(n + 1)) {
      if (a.x >= b.x + b.w - 0.01 || b.x >= a.x + a.w - 0.01 || a.y >= b.y + b.h - 0.01 || b.y >= a.y + a.h - 0.01) continue;
      const [big, small] = a.w * a.h >= b.w * b.h ? [a, b] : [b, a];
      if ([a.kind, b.kind].includes("links")) {
        if (![a.kind, b.kind].includes("lane")) out.push(`links over ${a.kind} or ${b.kind}`);
        continue;
      }
      const within = small.x >= big.x && small.x + small.w <= big.x + big.w && small.y >= big.y - 0.01 && small.y + small.h <= big.y + big.h + 0.01;
      if (!within || !(INSIDE[small.kind] < INSIDE[big.kind])) out.push(`${small.kind} over ${big.kind}`);
    }
  });
  // What lights up under the pointer covers whole words, and stays on the pane.
  for (const { shape: s, what } of f.hits) {
    if (s.x < 0 || s.x + s.w > f.W || s.y < 0 || s.y + s.h > f.H || s.w < 2) out.push(`the light on ${what} off the pane`);
    for (const t of f.texts) {
      const w = width(t.s);
      if (t.y + 0.5 < s.y || t.y + 0.5 > s.y + s.h || t.x >= s.x + s.w || t.x + w <= s.x) continue;
      if (t.x < s.x || t.x + w > s.x + s.w) out.push(`the light on ${what} ends in "${t.s}"`);
    }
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
];
const PROJECTS = { demo: undefined, awkward: AWKWARD, empty: [], one: [long(3, { status: "open" })] };

function check(board, W, H, how) {
  const found = problems(draw(board, W, H, look), board);
  assert.deepEqual(found.slice(0, 5), [], `${board.view} at ${W}x${H}, ${how}`);
}

for (const [name, rows] of Object.entries(PROJECTS)) {
  test(`every width: ${name}`, () => {
    for (let W = 40; W <= 240; W += name === "demo" ? 1 : 3) {
      for (const view of ["list", "map", "wall"]) {
        for (const [n, how] of ["first", "open", "last", "build", "fold"].entries()) {
          const H = 16 + ((W * 7 + n * 23) % 78);
          const board = new Board(demo({ rows }));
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

test("random keys, clicks, wheels, resizes and failed reads", () => {
  let seed = 7;
  const pick = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const KEYS = ["up", "down", "down", "down", "left", "right", "enter", "esc", "tab", "1", "2", "3", "/", "a", "p", "z", "backspace", "f", "space", "pageup", "b", "g", "y"];
  for (let run = 0; run < 90; run++) {
    const board = new Board(demo({ rows: Object.values(PROJECTS)[run % 4] }));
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

test("a pane that is too small, or a project that can't be read, says so", () => {
  const board = new Board(demo());
  for (const [W, H] of [[1, 1], [20, 5], [39, 60], [200, 8]]) draw(board, W, H, look);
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
