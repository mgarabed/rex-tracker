// One frame of the board, as it is being drawn: pictures, text over them, and what a click on each part does. Units are
// cells, and shapes can start and end part of the way through one. Nothing here touches the terminal.
//
// A picture's `key` says everything about how it looks, so screen.js draws and sends each one once. Boxes are built from
// their corners and stretched edges, so a box of a new size needs no new picture.
import { Raster } from "./raster.js";
import { safe, width } from "./text.js";

const REF = 34; // the cell height, in pixels, that line widths below are given for

export class Frame {
  constructor(W, H, { cw, ch, colors, spin = 0 }) {
    Object.assign(this, { W, H, cw, ch, C: colors, spin });
    this.u = ch / REF;
    this.pad = H >= 24 ? 1 : 0; // blank rows between a line across the pane and the text under it
    this.pics = [];
    this.texts = []; // { x, y, s, c, b, bg, glue }: `glue` is set on a line that goes on from the one above it
    this.hits = []; // { x, y, w, h, what, shape }
    this.areas = [{ x: 0, y: 0, w: W, h: H }]; // the parts that text is selected in, the innermost last
    this.shapes = []; // what each picture is, for test/layout.test.js
    this.animated = false;
    this.hair = Math.max(1, Math.round(1.6 * this.u));
  }

  // ---- text and clicks

  // Returns the column after the text.
  text(x, y, text, color = this.C.fg, { bold = false, bg = null, glue } = {}) {
    const s = safe(text);
    if (s) this.texts.push({ x, y, s, c: color, b: bold, bg, glue });
    return x + width(s);
  }
  // Text that ends before column `x`. Returns where it starts.
  right(x, y, text, color, style) {
    const at = x - width(safe(text));
    this.text(at, y, text, color, style);
    return at;
  }
  // Returns the hit. Its `shape` is what lights up under the pointer, when that isn't all of it.
  hit(x, y, w, h, ...what) {
    const hit = { x, y, w, h, what, shape: { x, y, w, h } };
    this.hits.push(hit);
    return hit;
  }
  hitAt(x, y) {
    return this.hits.findLast((a) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h) ?? null;
  }
  // Lights what is under the pointer, and more so while it is pressed. The outline sets it apart from the selected row.
  glow({ shape: { x, y, w, h, solid, radius } }, pressed) {
    const alpha = (pressed ? 0.28 : 0.13) * (solid ? 1.6 : 1);
    this.box("glow", x, y, w, h, -1, { fill: solid ? this.C.bg : this.C.fg, alpha, radius, edge: solid ? undefined : this.C.dim });
  }

  area(x, y, w, h) {
    this.areas.push({ x, y, w, h });
  }
  areaAt(x, y) {
    return this.areas.findLast((a) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h) ?? this.areas[0];
  }

  // ---- pictures

  // A picture of `pw` by `ph` pixels, stretched over whole cells. `z` is its depth: text is over all of them.
  place(key, x, y, c, r, z, pw, ph, draw) {
    if (c > 0 && r > 0) this.pics.push({ key: `${this.cw}x${this.ch} ${key}`, x, y, c, r, z, pw, ph, draw });
  }

  // A picture drawn at its own size. `draw` gets a raster, and two functions from cells to its pixels.
  picture(kind, x, y, w, h, z, key, draw) {
    this.shapes.push({ kind, x, y, w, h });
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const c = Math.ceil(x + w - 1e-6) - x0;
    const r = Math.ceil(y + h - 1e-6) - y0;
    const name = [kind, w, h, (x - x0).toFixed(2), (y - y0).toFixed(2), key].join();
    this.place(name, x0, y0, c, r, z, c * this.cw, r * this.ch, (q) => draw(q, (v) => (v - x0) * this.cw, (v) => (v - y0) * this.ch));
  }

  // A thin line across, at the top or the bottom of row `y`.
  across(x, y, w, edge = "middle") {
    const at = { top: 0, middle: Math.round(this.ch / 2), bottom: this.ch - this.hair }[edge];
    this.shapes.push({ kind: "hair", x, y: y + at / this.ch, w, h: 0 });
    this.place(`across ${edge} ${this.C.line}`, x, y, w, 1, -2, 1, this.ch, (q) => q.rect(-2, at, 5, this.hair, { fill: this.C.line }));
  }
  down(x, y, h) {
    this.shapes.push({ kind: "down", x, y, w: 1, h });
    this.place(`down ${this.C.line}`, x, y, 1, h, -2, this.cw, 1, (q) => q.rect(0, -2, this.hair, 5, { fill: this.C.line }));
  }

  // A box with round corners. `x` and `w` are whole columns.
  box(kind, x, y, w, h, z, { fill, edge, stroke = 1.6, radius = 9, alpha = 1 }) {
    this.shapes.push({ kind, x, y, w, h });
    const { cw, ch, u } = this;
    const top = Math.floor(y);
    const rows = Math.ceil(y + h - 1e-6) - top;
    const above = (y - top) * ch; // pixels between the first row's top and the box
    const look = [fill, edge, stroke, radius, alpha].join();
    const style = { fill, edge, stroke: stroke * u, radius: radius * u, alpha };
    const BIG = 8; // a box this many cells wide has everything a corner or an edge needs
    const wide = [["left", x, 1, 0], ["mid", x + 1, w - 2, -2 * cw], ["right", x + w - 1, 1, -(BIG - 1) * cw]];
    if (rows < 3) {
      for (const [part, px, c, dx] of wide) {
        this.place(`box ${part} ${above} ${h} ${look}`, px, top, c, rows, z, part === "mid" ? 1 : cw, rows * ch, (q) => q.rect(dx, above, BIG * cw, h * ch, style));
      }
      return;
    }
    const below = (top + rows - y - h) * ch;
    const high = [["top", top, 1, above], ["mid", top + 1, rows - 2, -2 * ch], ["bottom", top + rows - 1, 1, (1 - BIG) * ch - below]];
    for (const [v, py, r, dy] of high) {
      for (const [part, px, c, dx] of wide) {
        if (v === "mid" && part === "mid" && !fill) continue;
        const cut = v === "top" ? above : v === "bottom" ? below : 0;
        this.place(`box ${v} ${part} ${cut} ${look}`, px, py, c, r, z, part === "mid" ? 1 : cw, v === "mid" ? 1 : ch, (q) => q.rect(dx, dy, BIG * cw, BIG * ch, style));
      }
    }
  }

  // ---- parts

  chip(x, y, text, color) {
    this.box("chip", x, y, width(text) + 2, 1, -1, { edge: color, radius: 14, stroke: 1.7 });
    return this.text(x + 1, y, text, color) + 1;
  }

  // Returns the column where the next button goes.
  button(x, y, text, what, solid = false) {
    const { C } = this;
    const w = width(text) + 4;
    this.box("button", x, y - 0.35, w, 1.7, -1, solid ? { fill: C.fg } : { edge: C.input });
    this.text(x + 2, y, text, solid ? C.bg : C.fg, { bold: solid });
    this.hit(x, y, w, 1, ...what).shape = { x, y: y - 0.35, w, h: 1.7, solid };
    return x + w + 1;
  }

  // An item's state, two cells wide: a turning ring, a tick, or a ring with a mark in it.
  glyph(x, y, kind) {
    const { C, u } = this;
    if (kind === "run") this.animated = true;
    const turn = kind === "run" ? this.spin % 16 : 0;
    this.picture("glyph", x, y, 2, 1, -1, [kind, turn, C[kind]].join(), (q, X, Y) => {
      const [cx, cy, color] = [X(x + 1), Y(y + 0.5), C[kind]];
      if (kind === "done") return q.line([[cx - 7 * u, cy + 0.5 * u], [cx - 2 * u, cy + 5.5 * u], [cx + 8 * u, cy - 5.5 * u]], 2.7 * u, color);
      if (kind === "run") {
        q.ring(cx, cy, 8.5 * u, 2.4 * u, C.line);
        const from = turn / 16;
        q.ring(cx, cy, 8.5 * u, 2.4 * u, color, from, Math.min(1, from + 0.35));
        if (from > 0.65) q.ring(cx, cy, 8.5 * u, 2.4 * u, color, 0, from - 0.65);
        return;
      }
      q.ring(cx, cy, 8.5 * u, 2.4 * u, color);
      if (kind === "you") {
        q.line([[cx, cy - 4.5 * u], [cx, cy + 0.5 * u]], 2.5 * u, color);
        q.disc(cx, cy + 4.6 * u, 1.6 * u, color);
      } else if (kind === "fail") {
        const g = 3.4 * u;
        q.line([[cx - g, cy - g], [cx + g, cy + g]], 2.4 * u, color);
        q.line([[cx + g, cy - g], [cx - g, cy + g]], 2.4 * u, color);
      }
    });
  }

  // A dot for each stage, `gap` columns apart: filled when it is over, a ring when it is running or still to come.
  dots(x, y, gap, stages) {
    const { C, u } = this;
    this.picture("dots", x, y, gap * (stages.length - 1) + 1, 1, -1, [stages, gap, C.line, C.done, C.run, C.fail, C.dim].join(), (q, X, Y) => {
      const at = stages.map((_, i) => X(x + 0.5 + gap * i));
      const cy = Y(y + 0.5);
      const r = 6.2 * u;
      for (let i = 1; i < stages.length; i++) q.line([[at[i - 1] + r, cy], [at[i] - r, cy]], 2.2 * u, stages[i] === "none" ? C.line : C.done);
      stages.forEach((s, i) => {
        if (s === "done" || s === "fail") q.disc(at[i], cy, r, C[s]);
        else q.ring(at[i], cy, r - 1.1 * u, 2.2 * u, s === "run" ? C.run : C.dim);
      });
    });
  }

  // How far a part is scrolled, on column `x`. `from` and `to` are the shares of it that show.
  scrollbar(x, y, h, from, to) {
    const size = Math.max(2, Math.round(h * (to - from)));
    const room = h - size;
    const at = to >= 1 ? room : Math.min(room, Math.round(from * h));
    this.place(`scrollbar ${this.C.input}`, x, y + at, 1, size, -1, this.cw, 1, (q) => q.rect(this.cw - 6 * this.u, -2, 4 * this.u, 5, { fill: this.C.input }));
  }
}
