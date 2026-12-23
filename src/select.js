// The pointer: what it is over, clicks, and selecting text. The board takes the mouse, so the terminal can't do this itself, and here a selection can
// stay in the part of the board it began in.
//
// A mark is { from, to, area }: two cells, and the part they are in.
import { glyphs, safe, width } from "./text.js";

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

export function markOf(frame, a, b) {
  const area = frame.areaAt(a.x, a.y);
  const to = { x: clamp(b.x, area.x, area.x + area.w - 1), y: clamp(b.y, area.y, area.y + area.h - 1) };
  const back = to.y < a.y || (to.y === a.y && to.x < a.x);
  return { area, from: back ? to : a, to: back ? a : to };
}

// What a mark covers: for each row { y, x, end, text, glue }, where `x` and `end` are around the text in it. `glue` is what
// joins a wrapped line to the one before it, and undefined for a line of its own.
function rowsOf(frame, { from, to, area }) {
  const rows = [];
  for (let y = from.y; y <= to.y; y++) {
    const [first, last] = [y === from.y ? from.x : area.x, y === to.y ? to.x : area.x + area.w - 1];
    const row = { y, x: first, end: first, text: "", glue: undefined };
    const here = frame.texts.filter((t) => t.y === y && t.x >= area.x && t.x < area.x + area.w).sort((a, b) => a.x - b.x);
    for (const t of here) {
      if (t.glue !== undefined) row.glue = t.glue;
      let x = t.x;
      for (const [g, w] of glyphs(safe(t.s))) {
        if (x + w > first && x <= last) {
          if (!row.text) row.x = row.end = x;
          row.text += " ".repeat(Math.max(0, x - row.end)) + g;
          row.end = x + w;
        }
        x += w;
      }
    }
    const trimmed = row.text.trimEnd();
    row.end -= width(row.text) - width(trimmed);
    row.text = trimmed.trimStart();
    row.x = Math.min(row.end, row.x + width(trimmed) - width(row.text));
    rows.push(row);
  }
  return rows;
}

// The text a mark covers. Lines the board wrapped are one line again, and the margin is left out.
export function textIn(frame, mark) {
  const rows = rowsOf(frame, mark);
  const margin = Math.min(...rows.slice(1).filter((r) => r.text).map((r) => r.x));
  let out = "";
  rows.forEach((r, n) => {
    if (n && r.glue !== undefined) out += r.glue + r.text;
    else out += (n ? "\n" : "") + (n && r.text ? " ".repeat(r.x - margin) : "") + r.text;
  });
  return out.replace(/^\n+|\n+$/g, "");
}

// Draws a mark: a picture under the text, over the boxes there. Text with a background of its own gets the mark's instead.
export function show(frame, mark) {
  const color = frame.C.marked;
  const rows = new Map(rowsOf(frame, mark).map((r) => [r.y, r]));
  const { area } = mark;
  frame.texts = frame.texts.flatMap((t) => {
    const row = rows.get(t.y);
    if (!t.bg || !row || t.x < area.x || t.x >= area.x + area.w) return [t];
    let x = t.x;
    return glyphs(safe(t.s)).map(([s, w]) => {
      const part = { ...t, s, x, bg: x >= row.x && x < row.end ? color : t.bg };
      x += w;
      return part;
    });
  });
  for (const { x, y, end } of rows.values()) frame.place(`marked ${color}`, x, y, end - x, 1, -1, 1, 1, (q) => q.rect(-2, -2, 5, 5, { fill: color }));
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
