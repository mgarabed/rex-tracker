// The map: items in columns by how many steps they are from being able to start, with lines from each to what it unblocks.
import { ROW, Z } from "./frame.js";
import { hintOf, stateOf } from "./model.js";
import { curve } from "./raster.js";
import { wrapped } from "./text.js";
import { mix } from "./theme.js";
import { TYPE } from "./type.js";

const [NODE, HIGH] = [344, 96]; // an item's box
const [COLUMN, STEP] = [452, 120]; // from one box to the next
const PAD = 48;
const LANE = 20; // from an epic's items to its box
const HEAD = 60; // the columns' names

export function map(f, board, { x, w, top, bottom }) {
  const { C } = f;
  const { layout, byId, lit } = board;
  if (!layout.nodes.length && !layout.lanes.length) {
    const lines = wrapped("No open items depend on each other yet. Link two with bd dep add.", w - 64, ({ s }) => f.measure(s));
    lines.forEach(({ s, glue }, i) => f.text(x + 32, top + 44 + i * 42, s, C.muted, { ...TYPE.body, glue }));
    return;
  }
  const column = Math.round(COLUMN / f.cell) * f.cell; // whole cells, so that scrolling needs no new pictures
  const shown = Math.max(1, Math.floor((w - 2 * PAD + column - NODE) / column));
  // Text the terminal draws has to be on a cell, and there is no room here for it to be off by half of one. When there is
  // some, everything goes on cells.
  const grid = [...layout.nodes, ...layout.lanes].some(({ id }) => f.parts(`${byId.get(id)?.title ?? ""}${id}`, TYPE.small).some((p) => p.cells));
  const place = (y) => (grid ? Math.round(y * 4) * ROW : y * STEP);
  const y0 = grid ? Math.ceil((top + 92 + TITLE - ROW / 2) / ROW) * ROW + ROW / 2 - TITLE : top + 92;
  const clip = { from: top + HEAD, to: bottom - 6 };
  const room = clip.to - y0;

  // ---- scrolling: whole columns, and whole cells down
  const selected = board.boxes().find((b) => b.id === board.selected);
  if (selected && board.reveal) {
    board.mapX = Math.max(selected.x - shown + 1, Math.min(selected.x, board.mapX));
    const at = place(selected.y);
    board.mapY = Math.min(board.mapY, Math.floor(Math.max(0, at - 84) / ROW));
    board.mapY = Math.max(board.mapY, Math.ceil((at + HIGH + 14 - room) / ROW));
  }
  board.mapX = Math.max(0, Math.min(layout.columns - shown, board.mapX));
  board.mapY = Math.max(0, Math.min(Math.ceil((place(layout.height) - room) / ROW), board.mapY));
  const X = (c) => x + PAD + (c - board.mapX) * column;
  const Y = (y) => y0 + place(y) - board.mapY * ROW;
  const seen = (c) => c >= board.mapX && c < board.mapX + shown;
  const inside = (y, h) => y >= clip.from && y + h <= clip.to;

  for (let c = board.mapX; c < Math.min(layout.columns, board.mapX + shown); c++) {
    f.text(X(c), top + 32, c === 0 ? "Can start now" : `After ${c} ${c === 1 ? "step" : "steps"}`, C.muted, TYPE.small);
  }
  if (board.mapX > 0) f.text(x + 16, top + 32, "‹", C.fg);
  if (board.mapX + shown < layout.columns) f.right(x + w - 16, top + 32, "›", C.fg);

  // ---- the boxes around epics
  const ends = new Map(); // where the lines to and from each box meet it
  for (const lane of layout.lanes) {
    const y = Y(lane.y);
    const [first, last] = [Math.max(lane.x, board.mapX), Math.min(lane.x + lane.w, board.mapX + shown) - 1];
    // Lines to an epic reach its first column, and lines from it start at its last.
    ends.set(lane.id, { column: lane.x, last: lane.x + lane.w - 1, y: y + (lane.folded ? 40 : 24), out: LANE });
    if (first > last) continue;
    const left = X(first) - LANE;
    const wide = X(last) + NODE + LANE - left;
    const from = Math.max(y - 12, clip.from);
    const to = Math.min(y - 4 + (lane.folded ? HIGH : place(lane.y + lane.h) - place(lane.y)), clip.to);
    if (to - from < 40) continue;
    f.box("lane", left, from, wide, to - from, Z.outer, { fill: C.inset, edge: lane.id === board.selected ? C.accent : C.line, radius: 20 });
    if (!inside(y, 44)) continue;
    const kids = board.data.items.filter((i) => i.parent === lane.id);
    const done = `${kids.filter((i) => i.status === "closed").length}/${kids.length}`;
    const end = left + wide - 20;
    f.arrow(left + 28, y + 24, lane.folded, C.muted);
    const name = f.text(left + 48, y + 24, f.fit(byId.get(lane.id)?.title || lane.id, end - left - 48 - 14 - f.measure(done, TYPE.tiny), TYPE.label), C.fg, TYPE.label);
    f.text(name + 14, y + 24, done, C.muted, TYPE.tiny);
    if (lane.folded && inside(y + 40, 36)) f.text(left + 48, y + 60, "folded", C.dim, TYPE.tiny);
    f.hit(left, y - 12, wide, 60, "fold", lane.id).shape = { x: left + 8, y: y + 2, w: wide - 16, h: 44, radius: 12 };
  }
  for (const n of layout.nodes) ends.set(n.id, { column: n.x, last: n.x, y: Y(n.y) + HIGH / 2, out: 0 });

  // ---- lines. Everything in the gap between two columns is one picture.
  const gaps = new Map();
  for (const { from, to } of layout.edges) {
    const [a, b] = [ends.get(from), ends.get(to)];
    if (!a || !b || b.column <= a.last || !seen(a.last) || !seen(b.column)) continue;
    const near = lit.has(from) && lit.has(to);
    const [start, end] = [{ y: a.y, out: a.out }, { y: b.y, out: b.out }];
    // A line to a column further on would run behind other boxes, so only its two ends are drawn.
    const parts = b.column === a.last + 1 ? [[a.last, start, end]] : [[a.last, start, null], [b.column - 1, null, end]];
    for (const [c, a, b] of parts) gaps.set(c, [...(gaps.get(c) ?? []), { a, b, near }]);
  }
  const between = column - NODE;
  for (const [c, lines] of gaps) {
    const ys = lines.flatMap((l) => [l.a?.y, l.b?.y]).filter((y) => y !== undefined);
    const from = Math.max(clip.from, Math.min(...ys) - 4);
    const to = Math.min(clip.to, Math.max(...ys) + 4);
    if (to <= from) continue;
    const left = X(c) + NODE;
    const key = ["links", ...lines.map(({ a, b, near }) => [a && `${a.y - from}/${a.out}`, b && `${b.y - from}/${b.out}`, near]), C.accent, C.input].join();
    f.shapes.push({ kind: "links", x: left, y: from, w: between, h: to - from });
    f.place(key, left, from, between, to - from, Z.inner, (q, px, py) => {
      for (const { a, b, near } of [...lines].sort((a, b) => a.near - b.near)) {
        const start = a && [px(left + a.out), py(a.y)];
        const end = b && [px(left + between - b.out), py(b.y)];
        const stub = 32 * f.u;
        const points = !b ? [start, [start[0] + stub, start[1]]] : !a ? [[end[0] - stub, end[1]], end] : curve(start, end);
        q.line(points, (near ? 4 : 3) * f.u, near ? C.accent : C.input);
      }
    });
  }

  // ---- items
  for (const n of layout.nodes) {
    const y = Y(n.y);
    if (!seen(n.x) || !inside(y, HIGH)) continue;
    const item = byId.get(n.id);
    const on = n.id === board.selected;
    const far = !lit.has(n.id); // not on a path through the selected item
    const [word, color] = standing(board, item, C);
    const faded = (c) => (far ? mix(C.inset, c, 0.5) : c);
    const [left, right] = [X(n.x), X(n.x) + NODE];
    f.box("node", left, y, NODE, HIGH, Z.row, { fill: on ? C.box : C.bg, edge: on ? C.accent : far || color === C.muted ? C.input : color, stroke: on ? 4 : 2, radius: 16 });
    const id = f.text(left + 18, y + 31, f.fit(item.id, NODE - 36, TYPE.node), faded(C.fg), TYPE.node);
    f.right(right - 18, y + 31, f.fit(word, right - 18 - 12 - id, TYPE.tiny), faded(color), TYPE.tiny);
    f.text(left + 18, y + TITLE, f.fit(item.title, NODE - 36, TYPE.small), faded(C.text), TYPE.small);
    Object.assign(f.hit(left, y, NODE, HIGH, "open", n.id).shape, { radius: 16 });
  }
  if (layout.rest && y0 + place(layout.height) + 40 < bottom) {
    f.text(x + 32, bottom - 34, f.fit(`${layout.rest} more open ${layout.rest === 1 ? "item isn't" : "items aren't"} linked to anything`, w - 64, TYPE.small), C.muted, TYPE.small);
  }
}

const TITLE = 65; // from a box's top to the middle of its title

// One or two words on where an item is, and their colour.
function standing(board, item, C) {
  const work = board.work.get(item.id);
  if (item.status === "in_progress" || work) {
    const state = stateOf(work);
    return [state.text, C[state.kind]];
  }
  const waits = item.blockers.filter((id) => board.byId.has(id) && board.byId.get(id).status !== "closed").length;
  if (waits) return [`waits on ${waits}`, C.muted];
  const hint = hintOf(item, board.data.settings.labels);
  if (hint) return [hint, C[hint]];
  return board.data.ready.has(item.id) ? ["ready", C.done] : [item.status.replaceAll("_", " "), C.muted];
}
