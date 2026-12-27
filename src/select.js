// The pointer: what it is over, clicks, and selecting text. The board takes the mouse, so the terminal can't do this itself,
// and most of the text is pictures. A selection stays in the part of the board it began in.
//
// The pointer is in cells and text is in units. A mark is { from, to, area }: the middles of two cells, and the part they
// are in.
import { ROW, Z } from "./frame.js";

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const BLANK = 61; // lines further apart than this have a blank line between them when they are copied
const GAP = 5; // text this close to the text before it goes on from it

export function markOf(frame, a, b) {
  const area = frame.areaAt(a.x, a.y);
  const [from, end] = [frame.point(a), frame.point(b)];
  const to = { x: clamp(end.x, area.x, area.x + area.w), y: clamp(end.y, area.y, area.y + area.h) };
  const back = to.y < from.y || (to.y === from.y && to.x < from.x);
  return { area, from: back ? to : from, to: back ? from : to };
}

// The lines in a mark: { y, high, x, end, text, glue }, where `x` and `end` are around the marked text, and `high` is how far
// a line reaches from its middle. `glue` is what joins a wrapped line to the one before it, and undefined for a line of its own.
// A line of a table has its `row`, and what is marked in each of its columns in `cells`: { text, glue }.
function linesOf(frame, { from, to, area }) {
  const lines = new Map();
  for (const t of frame.texts) {
    if (t.x < area.x || t.x >= area.x + area.w || t.y < area.y || t.y >= area.y + area.h) continue;
    const line = lines.get(Math.round(t.y)) ?? { y: t.y, high: ROW / 2, all: [] };
    line.high = Math.max(line.high, t.size * 0.65);
    line.all.push(t);
    lines.set(Math.round(t.y), line);
  }
  const out = [];
  for (const { y, high, all } of [...lines.values()].sort((a, b) => a.y - b.y)) {
    if (from.y > y + high || to.y < y - high) continue;
    const first = from.y < y - high ? -Infinity : from.x - frame.cell / 2;
    const last = to.y > y + high ? Infinity : to.x + frame.cell / 2;
    const line = { y, high, x: 0, end: 0, text: "", glue: undefined };
    for (const t of all.sort((a, b) => a.x - b.x)) {
      if (t.glue !== undefined) line.glue = t.glue;
      if (t.cell) line.row = t.cell.row;
      let [begun, marked] = [false, ""];
      for (const [g, x, w] of frame.spread(t)) {
        if (x + w / 2 < first || x + w / 2 > last) continue;
        const gap = x - line.end;
        if (!line.text) line.x = x;
        else if (!begun && !t.on && gap > GAP) line.text += " ".repeat(Math.max(1, Math.round(gap / frame.cell)));
        begun = true;
        line.text += g;
        marked += g;
        if (g.trim()) line.end = x + w;
      }
      if (!t.cell || !begun) continue;
      ((line.cells ??= [])[t.cell.col] ??= { text: "", glue: t.glue }).text += marked;
    }
    line.text = line.text.trimEnd();
    if (line.text) out.push(line);
  }
  return out;
}

// Lines of the same table row as one, with a | between its cells. What was wrapped in each cell is joined again.
function rowsOf(lines) {
  const out = [];
  for (const l of lines) {
    const row = l.row && out.at(-1)?.row === l.row ? out.pop() : { ...l, cells: [] };
    l.cells?.forEach(({ text, glue = " " }, col) => (row.cells[col] = row.cells[col] === undefined ? text : row.cells[col] + glue + text));
    out.push({ ...row, y: l.y });
  }
  return out.map((l, n) => {
    if (!l.row) return l;
    const from = n ? 0 : l.cells.findIndex((c) => c !== undefined); // the first can be marked from the middle
    return { ...l, text: Array.from(l.cells, (c) => (c ?? "").trim()).slice(from).join(" | ") };
  });
}

// The text a mark covers. Lines the board wrapped are one line again, and the margin is left out.
export function textIn(frame, mark) {
  const lines = rowsOf(linesOf(frame, mark));
  const margin = Math.min(...lines.slice(1).map((l) => l.x));
  return lines.reduce((out, l, n) => {
    if (!n) return l.text;
    if (l.row) return `${out}${lines[n - 1].row ? "\n" : "\n\n"}${l.text}`;
    if (l.glue !== undefined) return out + l.glue + l.text;
    return `${out}${l.y - lines[n - 1].y > BLANK ? "\n\n" : "\n"}${" ".repeat(Math.round((l.x - margin) / frame.cell))}${l.text}`;
  }, "");
}

// Draws a mark: a box under each line's text, over the other boxes there.
export function show(frame, mark) {
  for (const { x, y, high, end } of linesOf(frame, mark)) frame.box("marked", x, y - high, end - x, 2 * high, Z.marked, { fill: frame.C.marked, radius: 0 });
}

// Tells a click from a drag. A hand that slips by one cell on a button has still clicked it.
export class Pointer {
  at = null; // { x, y }, or null when it has been still or away
  down = null; // { x, y, what } while the button is held
  tapped = null; // the same, from letting go until the click is done
  mark = null;

  press(frame, x, y) {
    this.mark = null;
    this.at = { x, y };
    this.down = { x, y, what: frame.hitAt(x, y)?.what ?? null };
  }
  // What to light: { hit, pressed }, or null.
  hot(frame) {
    if (this.mark) return null;
    const from = this.down ?? this.tapped;
    const at = from ?? this.at;
    const hit = at && frame.hitAt(at.x, at.y);
    return hit ? { hit, pressed: Boolean(from) } : null;
  }
  drag(frame, x, y) {
    if (!this.down) return;
    const far = Math.max(Math.abs(x - this.down.x), Math.abs(y - this.down.y));
    if (this.mark || far > (this.down.what ? 1 : 0)) this.mark = markOf(frame, this.down, { x, y });
  }
  // Returns { click } or { text }, or null when it was neither.
  release(frame) {
    const { down, mark } = this;
    this.down = null;
    if (!down) return null;
    if (!mark) {
      if (down.what) this.tapped = down;
      return down.what && { click: down.what };
    }
    const text = textIn(frame, mark);
    if (text) return { text };
    this.mark = null;
    return null;
  }
  // Forgets the selection. True when there was one.
  clear() {
    const had = Boolean(this.mark);
    this.mark = this.down = null;
    return had;
  }
}
