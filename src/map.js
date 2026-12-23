// The map: items in columns by how many steps they are from being able to start, with lines from each to what it unblocks.
import { hintOf, stateOf } from "./model.js";
import { curve } from "./raster.js";
import { cut, width, wrap } from "./text.js";
import { mix } from "./theme.js";

const NODE = 28; // columns
const GAP = 7;
const ROWS = 4; // from one box to the next

export function map(f, board, { x, w, top: first, bottom }) {
  const { C } = f;
  const top = first + f.pad;
  const { layout, byId, lit } = board;
  if (!layout.nodes.length && !layout.lanes.length) {
    wrap("No open items depend on each other yet. Link two with bd dep add.", w - 4).forEach((s, i) => f.text(x + 2, top + 1 + i, s, C.muted));
    return;
  }
  const node = Math.min(NODE, w - 10);
  const column = node + GAP;
  const y0 = top + 2; // under the columns' names
  const room = bottom - y0 - 1;
  const shown = Math.max(1, Math.floor((w + 1) / column));
  const row = (y) => Math.round(y * ROWS);

  // ---- scrolling: whole columns, and rows
  const selected = board.boxes().find((b) => b.id === board.selected);
  if (selected && board.reveal) {
    board.mapX = Math.max(selected.x - shown + 1, Math.min(selected.x, board.mapX));
    const at = row(selected.y);
    if (at - 2 < board.mapY) board.mapY = at - 3;
    if (at + 5 > board.mapY + room) board.mapY = at + 5 - room;
  }
  board.mapX = Math.max(0, Math.min(layout.columns - shown, board.mapX));
  board.mapY = Math.max(0, Math.min(row(layout.height) + 1 - room, board.mapY));
  const X = (c) => x + 3 + (c - board.mapX) * column;
  const Y = (y) => y0 + row(y) - board.mapY;
  const seen = (c) => c >= board.mapX && c < board.mapX + shown;
  const inside = (y, h) => y >= y0 && y + h <= bottom;

  for (let c = board.mapX; c < Math.min(layout.columns, board.mapX + shown); c++) {
    f.text(X(c), top, c === 0 ? "Can start now" : `After ${c} ${c === 1 ? "step" : "steps"}`, C.muted);
  }
  if (board.mapX > 0) f.text(x + 1, top, "‹", C.fg);
  if (board.mapX + shown < layout.columns) f.right(x + w - 1, top, "›", C.fg);

  // ---- the boxes around epics
  const ends = new Map(); // where the lines to and from each box meet it
  for (const lane of layout.lanes) {
    const [first, last] = [Math.max(lane.x, board.mapX), Math.min(lane.x + lane.w, board.mapX + shown) - 1];
    // Lines to an epic reach its first column, and lines from it start at its last.
    ends.set(lane.id, { column: lane.x, last: lane.x + lane.w - 1, y: Y(lane.y) + (lane.folded ? 1 : 0.5) });
    if (first > last) continue;
    const at = Y(lane.y);
    const left = X(first) - 2;
    const wide = X(last) + node + 2 - left;
    const from = Math.max(at - 0.5, y0 - 0.5);
    const to = Math.min(at - 1 + (lane.folded ? 3.5 : row(lane.y + lane.h) - row(lane.y)), bottom - 0.5);
    if (to - from < 2) continue;
    f.box("lane", left, from, wide, to - from, -5, { fill: C.inset, edge: lane.id === board.selected ? C.accent : C.line, radius: 11 });
    if (!inside(at, 1)) continue;
    const kids = board.data.items.filter((i) => i.parent === lane.id);
    const done = `${kids.filter((i) => i.status === "closed").length}/${kids.length}`;
    const mark = f.text(left + 2, at, lane.folded ? "▸" : "▾", C.muted) + 1;
    const name = f.text(mark, at, cut(byId.get(lane.id)?.title ?? lane.id, wide - 8 - width(done)), C.fg, { bold: true });
    f.text(name + 2, at, done, C.muted);
    if (lane.folded && inside(at + 1, 1)) f.text(mark, at + 1, "folded", C.dim);
    f.hit(left, at, wide, 1, "fold", lane.id).shape = { x: left + 1, y: at, w: wide - 2, h: 1 };
  }
  for (const n of layout.nodes) ends.set(n.id, { column: n.x, last: n.x, y: Y(n.y) + 1 });

  // ---- lines. Everything in the gap between two columns is one picture.
  const gaps = new Map();
  for (const { from, to } of layout.edges) {
    const [a, b] = [ends.get(from), ends.get(to)];
    if (!a || !b || b.column <= a.last || !seen(a.last) || !seen(b.column)) continue;
    const near = lit.has(from) && lit.has(to);
    // A line to a column further on would run behind other boxes, so only its two ends are drawn.
    const parts = b.column === a.last + 1 ? [[a.last, a.y, b.y]] : [[a.last, a.y, null], [b.column - 1, null, b.y]];
    for (const [c, ay, by] of parts) gaps.set(c, [...(gaps.get(c) ?? []), { ay, by, near }]);
  }
  for (const [c, lines] of gaps) {
    const ys = lines.flatMap((l) => [l.ay, l.by]).filter((y) => y !== null);
    const from = Math.max(y0, Math.floor(Math.min(...ys)) - 1);
    const to = Math.min(bottom, Math.ceil(Math.max(...ys)) + 1);
    if (to <= from) continue;
    const key = [...lines.map((l) => `${l.ay === null ? "" : l.ay - from}>${l.by === null ? "" : l.by - from}${l.near}`), C.accent, C.line].join();
    f.picture("links", X(c) + node, from, GAP, to - from, -4, key, (q, px, py) => {
      const [x0, x1] = [px(X(c) + node), px(X(c) + node + GAP)];
      for (const l of [...lines].sort((a, b) => a.near - b.near)) {
        const points = l.by === null ? [[x0, py(l.ay)], [x0 + f.cw * 2, py(l.ay)]] : l.ay === null ? [[x1 - f.cw * 2, py(l.by)], [x1, py(l.by)]]
          : curve([x0, py(l.ay)], [x1, py(l.by)]);
        q.line(points, (l.near ? 3 : 2) * f.u, l.near ? C.accent : C.input);
      }
    });
  }

  // ---- items
  for (const n of layout.nodes) {
    const y = Y(n.y);
    if (!seen(n.x) || !inside(y - 0.5, 3)) continue;
    const item = byId.get(n.id);
    const on = n.id === board.selected;
    const far = !lit.has(n.id); // not on a path through the selected item
    const [word, color] = standing(board, item, C);
    const faded = (c) => (far ? mix(C.inset, c, 0.5) : c);
    const left = X(n.x);
    f.box("node", left, y - 0.5, node, 3, -3, { fill: on ? C.box : C.bg, edge: on ? C.accent : far || color === C.muted ? C.input : color, stroke: on ? 3 : 1.6 });
    const id = f.text(left + 2, y, cut(item.id, node - 4), faded(C.fg));
    f.right(left + node - 2, y, cut(word, left + node - 3 - id), faded(color));
    f.text(left + 2, y + 1, cut(item.title, node - 4), faded(C.text));
    f.hit(left, y, node, 2, "open", n.id).shape = { x: left, y: y - 0.5, w: node, h: 3 };
  }
  if (layout.rest && y0 + row(layout.height) + 2 < bottom) {
    f.text(x + 2, bottom - 1, cut(`${layout.rest} more open ${layout.rest === 1 ? "item isn't" : "items aren't"} linked to anything`, w - 4), C.dim);
  }
}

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
