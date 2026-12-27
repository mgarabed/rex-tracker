// One frame of the board, as it is being drawn: pictures, the text in them, and what a click on each part does. Nothing here
// touches the terminal.
//
// Everything is placed in units: a cell is 34 of them high, whatever its size in pixels, so the board grows with the
// terminal's font. They are half the points herdr-tracker is laid out in. The terminal can only put a picture on a cell, so
// each one is drawn with its offset in the first cell it covers.
//
// A picture's `key` says everything about how it looks, so screen.js draws and sends each one once. Boxes are built from
// their corners and stretched edges, so a box of a new size needs no new picture.
import { glyphs, safe } from "./text.js";
import { FONTS, TYPE, split } from "./type.js";

export const ROW = 34; // the units in a cell's height
const BASELINE = 0.36; // how far under the middle of a line its letters stand, for each unit of their size
const LEAN = 0.18; // how far italic text leans: the fonts have no italic of their own
const FAR = 4000; // pixels to an edge that isn't in the picture

// What is over what. Text in the terminal's own font is over all of them.
export const Z = { text: -1, marked: -2, glow: -3, mark: -4, line: -5, row: -6, inner: -7, outer: -8 };

export class Frame {
  constructor(W, H, { cw, ch, colors, spin = 0 }) {
    Object.assign(this, { W, H, cw, ch, C: colors, spin });
    this.u = ch / ROW; // pixels
    this.cell = cw / this.u; // units in a cell's width
    this.w = W * this.cell;
    this.h = H * ROW;
    this.pics = [];
    this.cells = []; // { x, y, s, c }, in cells: text the terminal draws
    this.texts = []; // all text, for copying: { x, y, w, s, size, font, parts, glue, on, cell }. `y` is the middle of the line
    this.hits = []; // { x, y, w, h, what, shape }
    this.areas = [{ x: 0, y: 0, w: this.w, h: this.h }]; // the parts that text is selected in, the innermost last
    this.shapes = []; // what each picture is, for test/layout.test.js
    this.animated = false;
    this.hair = Math.max(1, Math.round(2 * this.u)) / this.u; // a thin line
  }

  // ---- text. A style is one of TYPE, and can have `glue`, on a line that goes on from the one above it: what was between
  // them. `on` is for text that goes on from the one before it on the same line, though there is a gap. `cell` is for text in a
  // table: { row, col }, where `row` is the same object for all of a row. `em` leans, and `strike` has a line through it.

  parts(text, { font }) {
    const all = split(text, font);
    // On the terminal's grid text can start up to a cell later than asked, so it always takes that cell.
    for (const p of all) p.w = p.cells ? (p.cells + 1) * this.cell : 0;
    return all;
  }
  measure(text, style = TYPE.body) {
    return this.parts(safe(text), style).reduce((sum, p) => sum + (p.w || FONTS[style.font].width(p.s, style.size)), 0);
  }
  // As much of a text as fits, ending in "…" when some is missing.
  fit(text, room, style = TYPE.body) {
    const s = safe(text);
    if (this.measure(s, style) <= room) return s;
    const all = glyphs(s).map(([g]) => g);
    const start = (n) => `${all.slice(0, n).join("").trimEnd()}…`;
    let [low, high] = [-1, all.length]; // `low` fits, `high` doesn't
    while (high - low > 1) {
      const n = (low + high) >> 1;
      if (this.measure(start(n), style) <= room) low = n;
      else high = n;
    }
    return low < 0 ? "" : start(low);
  }

  // Returns where the text ends. `y` is the middle of its line.
  text(x, y, text, color = this.C.fg, style = TYPE.body) {
    const s = safe(text);
    if (!s) return x;
    const { font, size, glue, on = false, cell } = style;
    const from = Math.round(x * this.u) / this.u;
    let at = from;
    const parts = this.parts(s, style);
    for (const p of parts) {
      if (p.cells) {
        const [col, row] = [Math.ceil(at / this.cell - 1e-6), Math.max(0, Math.min(this.H - 1, Math.round(y / ROW - 0.5)))];
        this.cells.push({ x: col, y: row, s: p.s, c: color });
        Object.assign(p, { x: col * this.cell, y: (row + 0.5) * ROW });
      } else {
        p.w = FONTS[font].width(p.s, size);
        Object.assign(p, { x: at, y });
        if (p.s.trim()) this.letters(at, y, p, color, style);
      }
      at += p.w;
    }
    this.texts.push({ x: from, y, w: at - from, s, size, font, parts, glue, on, cell });
    return at;
  }
  letters(x, y, { s, w }, color, { font, size, em, strike }) {
    const { u } = this;
    const [base, above] = [Math.round((y + size * BASELINE) * u), Math.ceil(size * 1.02 * u)]; // on whole pixels, to be sharp
    // A little more than the text is wide, for letters that lean out.
    const [lean, over] = em ? [LEAN, size * LEAN] : [0, 0];
    this.place(`text${em ? " em" : ""}${strike ? " strike" : ""} ${font} ${size} ${color} ${s}`, x - 1 / u - over / 2, (base - above) / u, w + 2 / u + (over * 3) / 2, size * 1.32, Z.text, (q, X, Y) => {
      const [left, line] = [Math.round(X(x)), Math.round(Y(base / u))];
      FONTS[font].draw(q, left, line, s, size * u, color, lean);
      if (strike) q.rect(left, line - Math.round(size * 0.28 * u), w * u, Math.max(1, Math.round(2 * u)), { fill: color });
    });
  }
  // What a copy has in place of something that is drawn and isn't text, from `x` and `w` wide.
  stands(x, y, w, s) {
    const size = w / FONTS.mono.width(s, 1);
    this.texts.push({ x, y, w, s, size, font: "mono", parts: [{ s, x, y, w }], on: false, drawn: true });
  }
  // Text that ends at `x`. Returns where it starts.
  right(x, y, text, color, style = TYPE.body) {
    const at = x - this.measure(text, style);
    this.text(at, y, text, color, style);
    return at;
  }
  // Text on the terminal's own grid, in its own font: `col` and `row` are cells.
  print(col, row, text, color) {
    const s = safe(text);
    if (!s) return;
    const cells = glyphs(s).reduce((sum, [, w]) => sum + w, 0);
    const at = { x: col * this.cell, y: (row + 0.5) * ROW, w: cells * this.cell, s };
    this.cells.push({ x: col, y: row, s, c: color });
    this.texts.push({ ...at, size: 26, font: "mono", parts: [{ ...at, cells }], on: false });
  }
  // Each character of a text, with where it is: [character, x, width].
  spread({ parts, font, size }) {
    return parts.flatMap((p) => {
      let { x } = p;
      return glyphs(p.s).map(([g, n]) => {
        const w = p.cells ? n * this.cell : FONTS[font].width(g, size);
        x += w;
        return [g, x - w, w];
      });
    });
  }

  // ---- clicks. The pointer is somewhere in a cell, and is taken to be in the middle of it.

  point({ x, y }) {
    return { x: (x + 0.5) * this.cell, y: (y + 0.5) * ROW };
  }
  // Returns the hit. Its `shape` is what lights up under the pointer, when that isn't all of it.
  hit(x, y, w, h, ...what) {
    const hit = { x, y, w, h, what, shape: { x, y, w, h } };
    this.hits.push(hit);
    return hit;
  }
  hitAt(x, y) {
    return under(this.hits, this.point({ x, y })) ?? null;
  }
  // Lights what is under the pointer, and more so while it is pressed. The outline sets it apart from the selected row.
  glow({ shape: { x, y, w, h, solid, radius } }, pressed) {
    const alpha = (pressed ? 0.28 : 0.13) * (solid ? 1.6 : 1);
    this.box("glow", x, y, w, h, Z.glow, { fill: solid ? this.C.bg : this.C.fg, alpha, radius, edge: solid ? undefined : this.C.dim });
  }

  area(x, y, w, h) {
    this.areas.push({ x, y, w, h });
  }
  areaAt(x, y) {
    return under(this.areas, this.point({ x, y })) ?? this.areas[0];
  }

  // ---- pictures

  // A picture of its own size. `draw` gets a raster, and two functions from units to its pixels.
  place(key, x, y, w, h, z, draw) {
    const { u, cw, ch } = this;
    const [px, py] = [Math.round(x * u), Math.round(y * u)];
    const [left, top] = [Math.max(0, Math.floor(px / cw)), Math.max(0, Math.floor(py / ch))];
    const c = Math.min(this.W, Math.ceil((px + w * u) / cw)) - left;
    const r = Math.min(this.H, Math.ceil((py + h * u) / ch)) - top;
    const [dx, dy] = [px - left * cw, py - top * ch];
    this.add(`${key} ${dx} ${dy} ${c} ${r}`, left, top, c, r, z, c * cw, r * ch, (q) => draw(q, (v) => (v - x) * u + dx, (v) => (v - y) * u + dy));
  }
  // `pw` by `ph` pixels, stretched over whole cells.
  add(key, x, y, c, r, z, pw, ph, draw) {
    if (c > 0 && r > 0) this.pics.push({ key: `${this.cw}x${this.ch} ${key}`, x, y, c, r, z, pw, ph, draw });
  }

  // A box, with round corners unless `radius` is 0.
  box(kind, x, y, w, h, z, { fill, edge, stroke = 2, radius = 14, alpha = 1 }) {
    this.shapes.push({ kind, x, y, w, h });
    const { cw, ch, u } = this;
    const px = (v) => Math.round(v * u);
    const style = { fill, edge, stroke: Math.max(1, stroke * u), radius: radius * u, alpha };
    const need = Math.ceil(Math.max(style.radius, edge ? style.stroke : 0)); // what a corner has to have in it
    const look = [fill, edge, stroke, radius, alpha].join();
    for (const v of slices(px(y), px(y + h), ch, need)) {
      for (const s of slices(px(x), px(x + w), cw, need)) {
        if (!fill && v.key === "mid" && s.key === "mid") continue;
        this.add(`box ${look} ${s.key} ${v.key}`, s.at, v.at, s.cells, v.cells, z, s.size, v.size, (q) => q.rect(s.from, v.from, s.to - s.from, v.to - v.from, style));
      }
    }
  }
  // Thin lines: `y`, or `x`, is their first edge.
  across(x, y, w) {
    this.box("hair", x, y, w, this.hair, Z.line, { fill: this.C.line, radius: 0 });
  }
  down(x, y, h) {
    this.box("down", x, y, this.hair, h, Z.line, { fill: this.C.line, radius: 0 });
  }

  // ---- parts

  // Returns where the next button goes. `y` is its top.
  button(x, y, text, what, solid = false) {
    const { C } = this;
    const style = solid ? TYPE.label : TYPE.small;
    const w = this.buttonWidth(text, solid);
    this.box("button", x, y, w, BUTTON, Z.mark, solid ? { fill: C.fg } : { edge: C.input });
    this.text(x + 24, y + BUTTON / 2, text, solid ? C.bg : C.fg, style);
    Object.assign(this.hit(x, y, w, BUTTON, ...what).shape, { solid });
    return x + w + 16;
  }
  buttonWidth(text, solid = false) {
    return this.measure(text, solid ? TYPE.label : TYPE.small) + 48;
  }

  // An item's state, around a point: a turning ring, a tick, or a ring with a mark in it.
  glyph(cx, cy, kind, scale = 1) {
    const { C } = this;
    if (kind === "run") this.animated = true;
    const turn = kind === "run" ? this.spin % 16 : 0;
    const size = GLYPH * scale;
    const [x, y] = [cx - size / 2, cy - size / 2];
    this.shapes.push({ kind: "glyph", x, y, w: size, h: size });
    this.place(["glyph", kind, scale, turn, C[kind], C.line].join(), x, y, size, size, Z.mark, (q, X, Y) => {
      const k = scale * this.u;
      const [px, py, color] = [X(cx), Y(cy), C[kind]];
      if (kind === "done") return q.line([[px - 8 * k, py + k], [px - 3 * k, py + 6 * k], [px + 9 * k, py - 6 * k]], 2.8 * k, color);
      if (kind === "run") {
        q.ring(px, py, 9 * k, 2.6 * k, C.line);
        const from = turn / 16;
        q.ring(px, py, 9 * k, 2.6 * k, color, from, Math.min(1, from + 0.35));
        if (from > 0.65) q.ring(px, py, 9 * k, 2.6 * k, color, 0, from - 0.65);
        return;
      }
      q.ring(px, py, 9 * k, 2.4 * k, color);
      if (kind === "you") {
        q.line([[px, py - 4.5 * k], [px, py + 0.5 * k]], 2.5 * k, color);
        q.disc(px, py + 4.6 * k, 1.6 * k, color);
      } else if (kind === "fail") {
        const g = 3.4 * k;
        q.line([[px - g, py - g], [px + g, py + g]], 2.4 * k, color);
        q.line([[px + g, py - g], [px - g, py + g]], 2.4 * k, color);
      }
    });
  }

  // A dot for each stage, `gap` apart: filled when it is over, a ring when it is running or still to come. `x` is the middle
  // of the first.
  dots(x, y, gap, stages) {
    const { C, u } = this;
    const R = 9;
    const w = gap * (stages.length - 1) + 2 * R;
    this.shapes.push({ kind: "dots", x: x - R, y: y - R, w, h: 2 * R });
    this.place(["dots", stages, gap, C.line, C.passed, C.running, C.failed, C.dim].join(), x - R, y - R, w, 2 * R, Z.mark, (q, X, Y) => {
      const at = stages.map((_, i) => X(x + gap * i));
      const cy = Y(y);
      for (let i = 1; i < stages.length; i++) q.rect(at[i - 1] + R * u, cy - 2 * u, (gap - 2 * R) * u, 4 * u, { fill: stages[i] === "none" ? C.line : C.passed });
      stages.forEach((s, i) => {
        if (s === "done" || s === "fail") q.disc(at[i], cy, R * u, s === "done" ? C.passed : C.failed);
        else q.ring(at[i], cy, 7.6 * u, 2.8 * u, s === "run" ? C.running : C.dim);
      });
    });
  }

  // How much of something is done, from 0 to 1. `y` is its middle.
  bar(x, y, w, share) {
    const [h, radius] = [BAR, BAR / 2];
    this.box("track", x, y - h / 2, w, h, Z.line, { fill: this.C.input, radius });
    if (share > 0) this.box("bar", x, y - h / 2, Math.max(h, w * Math.min(1, share)), h, Z.mark, { fill: this.C.passed, radius });
  }

  // A triangle that points down, or right when what it is for is folded.
  arrow(cx, cy, folded, color) {
    this.shapes.push({ kind: "glyph", x: cx - 8, y: cy - 8, w: 16, h: 16 });
    this.place(["arrow", folded, color].join(), cx - 8, cy - 8, 16, 16, Z.mark, (q, X, Y) => {
      const points = folded ? [[-3, -6], [4, 0], [-3, 6]] : [[-6, -3], [0, 4], [6, -3]];
      q.line(points.map(([dx, dy]) => [X(cx + dx), Y(cy + dy)]), 2.4 * this.u, color);
    });
  }

  // How far a part is scrolled, at its right edge `x`. `from` and `to` are the shares of it that show.
  scrollbar(x, y, h, from, to) {
    const size = Math.max(40, h * (to - from));
    const at = to >= 1 ? h - size : Math.min(h - size, from * h);
    this.box("scrollbar", x - 9, y + at + 4, 6, size - 8, Z.line, { fill: this.C.input, radius: 3 });
  }
}

export const BUTTON = 56; // a button's height
export const GLYPH = 26;
const BAR = 8;

const under = (list, { x, y }) => list.findLast((a) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h);

// How one side of a box is made from pictures: its two ends, and one pixel stretched between them. `from` and `to` are the
// box's edges in each picture's own pixels.
function slices(from, to, cell, need) {
  if (to <= from) return [];
  const [first, last] = [Math.floor(from / cell), Math.ceil(to / cell)];
  const [before, after] = [from - first * cell, last * cell - to];
  const [a, b] = [Math.ceil((before + need) / cell) || 1, Math.ceil((after + need) / cell) || 1];
  const cells = last - first;
  if (cells < a + b) return [{ key: `${before}+${to - from}`, at: first, cells, size: cells * cell, from: before, to: before + to - from }];
  return [
    { key: `${before}<`, at: first, cells: a, size: a * cell, from: before, to: FAR },
    { key: "mid", at: first + a, cells: cells - a - b, size: 1, from: -FAR, to: FAR },
    { key: `>${after}`, at: last - b, cells: b, size: b * cell, from: -FAR, to: b * cell - after },
  ];
}
