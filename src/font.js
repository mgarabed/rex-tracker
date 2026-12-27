// Reads a TrueType font and draws text with it, so that the board can use a proportional face and more than one size: a
// terminal has one font for everything. Units are pixels. It knows what the fonts in `fonts/` need, not every font.
import { rgb } from "./raster.js";

export class Font {
  constructor(data) {
    this.data = data;
    this.at = {};
    for (let i = 0, n = data.readUInt16BE(4); i < n; i++) {
      const row = 12 + 16 * i;
      this.at[data.toString("latin1", row, row + 4)] = data.readUInt32BE(row + 8);
    }
    const { head, hhea, maxp } = this.at;
    this.em = data.readUInt16BE(head + 18);
    this.longLoca = data.readInt16BE(head + 50) === 1;
    this.ascent = data.readInt16BE(hhea + 4);
    this.descent = data.readInt16BE(hhea + 6);
    this.metrics = data.readUInt16BE(hhea + 34);
    this.count = data.readUInt16BE(maxp + 4);
    this.glyphs = new Map(); // code point -> glyph number
    this.outlines = new Map(); // glyph number -> its lines
    this.readCmap();
  }

  readCmap() {
    const { data, at: { cmap } } = this;
    const tables = Array.from({ length: data.readUInt16BE(cmap + 2) }, (_, i) => cmap + data.readUInt32BE(cmap + 8 + 8 * i));
    const t = tables.find((o) => data.readUInt16BE(o) === 12);
    if (t !== undefined) {
      for (let i = 0, n = data.readUInt32BE(t + 12); i < n; i++) {
        const [from, to, first] = [0, 4, 8].map((k) => data.readUInt32BE(t + 16 + 12 * i + k));
        for (let c = from; c <= to; c++) this.glyphs.set(c, first + c - from);
      }
      return;
    }
    const s = tables.find((o) => data.readUInt16BE(o) === 4);
    const size = data.readUInt16BE(s + 6); // twice the number of segments
    for (let i = 0; i < size; i += 2) {
      const to = data.readUInt16BE(s + 14 + i);
      const from = data.readUInt16BE(s + 16 + size + i);
      const delta = data.readUInt16BE(s + 16 + 2 * size + i);
      const where = s + 16 + 3 * size + i;
      const offset = data.readUInt16BE(where);
      for (let c = from; c <= to && c < 0xffff; c++) {
        const g = offset ? data.readUInt16BE(where + offset + 2 * (c - from)) : c;
        if (g) this.glyphs.set(c, (g + delta) & 0xffff);
      }
    }
  }

  has(char) {
    return this.glyphs.has(char.codePointAt(0));
  }

  advance(glyph) {
    return this.data.readUInt16BE(this.at.hmtx + 4 * Math.min(glyph, this.metrics - 1));
  }

  width(text, size) {
    let sum = 0;
    for (const c of text) sum += this.advance(this.glyphs.get(c.codePointAt(0)) ?? 0);
    return (sum * size) / this.em;
  }

  // The outline of a glyph as lines, [x0, y0, x1, y1], in the font's own units with y upwards.
  outline(glyph) {
    let lines = this.outlines.get(glyph);
    if (!lines) this.outlines.set(glyph, (lines = this.contours(glyph).flatMap(flatten)));
    return lines;
  }

  contours(glyph, depth = 0) {
    const { data: d, at: { loca, glyf } } = this;
    const offset = (n) => (this.longLoca ? d.readUInt32BE(loca + 4 * n) : 2 * d.readUInt16BE(loca + 2 * n));
    if (glyph >= this.count || offset(glyph) === offset(glyph + 1) || depth > 5) return [];
    let p = glyf + offset(glyph);
    const parts = d.readInt16BE(p);
    p += 10;
    if (parts < 0) return this.compound(p, depth);
    const ends = Array.from({ length: parts }, (_, i) => d.readUInt16BE(p + 2 * i));
    p += 2 * parts;
    p += 2 + d.readUInt16BE(p);
    const total = (ends.at(-1) ?? -1) + 1;
    const flags = [];
    while (flags.length < total) {
      const flag = d[p++];
      flags.push(flag);
      if (flag & 8) for (let n = d[p++]; n > 0; n--) flags.push(flag);
    }
    const axis = (short, same) => {
      let v = 0;
      return flags.map((flag) => {
        if (flag & short) v += flag & same ? d[p++] : -d[p++];
        else if (!(flag & same)) v += d.readInt16BE(p), p += 2;
        return v;
      });
    };
    const xs = axis(2, 16);
    const ys = axis(4, 32);
    const points = flags.map((flag, i) => ({ x: xs[i], y: ys[i], on: Boolean(flag & 1) }));
    return ends.map((end, i) => points.slice(i ? ends[i - 1] + 1 : 0, end + 1));
  }

  // A glyph made of others, such as a letter and its accent.
  compound(p, depth) {
    const { data: d } = this;
    const out = [];
    for (let flags = 32; flags & 32;) {
      flags = d.readUInt16BE(p);
      const glyph = d.readUInt16BE(p + 2);
      p += 4;
      const [dx, dy] = flags & 1 ? [d.readInt16BE(p), d.readInt16BE(p + 2)] : [d.readInt8(p), d.readInt8(p + 1)];
      p += flags & 1 ? 4 : 2;
      const n = flags & 8 ? 1 : flags & 64 ? 2 : flags & 128 ? 4 : 0;
      const m = Array.from({ length: n }, (_, i) => d.readInt16BE(p + 2 * i) / 16384);
      p += 2 * n;
      const [a, b, c, e] = n === 4 ? m : n === 2 ? [m[0], 0, 0, m[1]] : n ? [m[0], 0, 0, m[0]] : [1, 0, 0, 1];
      const [mx, my] = flags & 2 ? [dx, dy] : [0, 0];
      out.push(...this.contours(glyph, depth + 1).map((points) => points.map(({ x, y, on }) => ({ x: a * x + c * y + mx, y: b * x + e * y + my, on }))));
    }
    return out;
  }

  // Draws text from `x`, with its baseline at `y`. `lean` is how far it leans over for each unit of height,
  // around the middle of its small letters. Returns where it ends.
  draw(raster, x, y, text, size, color, lean = 0) {
    const k = size / this.em;
    const middle = 0.27 * this.em;
    const lines = [];
    const from = x;
    for (const char of text) {
      const glyph = this.glyphs.get(char.codePointAt(0)) ?? 0;
      for (const [x0, y0, x1, y1] of this.outline(glyph)) lines.push([x + (x0 + (y0 - middle) * lean) * k, y - y0 * k, x + (x1 + (y1 - middle) * lean) * k, y - y1 * k]);
      x += this.advance(glyph) * k;
    }
    cover(raster, lines, [from - size, y - size * 1.3, x + size, y + size * 0.5], color);
    return x;
  }
}

// A contour's curves as short lines.
function flatten(points) {
  if (points.length < 2) return [];
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
  const full = []; // with the points between two curves, which fonts leave out
  points.forEach((p, i) => {
    const before = points.at(i - 1);
    if (!p.on && !before.on) full.push(mid(before, p));
    full.push(p);
  });
  const first = full.findIndex((p) => p.on);
  const path = [...full.slice(first), ...full.slice(0, first), full[first]];
  const lines = [];
  const STEPS = 6;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    if (path[i + 1].on) {
      lines.push([a.x, a.y, path[i + 1].x, path[i + 1].y]);
      continue;
    }
    const [c, b] = [path[i + 1], path[i + 2]];
    let [px, py] = [a.x, a.y];
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS;
      const u = 1 - t;
      const [x, y] = [u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y];
      lines.push([px, py, x, y]);
      [px, py] = [x, y];
    }
    i++;
  }
  return lines;
}

// Fills what lines go around. Each adds how much of a pixel is to its right, so a sum along the row is the cover.
function cover(raster, lines, [left, top, right, bottom], color) {
  const x0 = Math.floor(left);
  const y0 = Math.floor(top);
  const w = Math.ceil(right) - x0 + 2;
  const h = Math.ceil(bottom) - y0 + 1;
  const sums = new Float32Array(w * h);
  for (let [ax, ay, bx, by] of lines) {
    if (ay === by) continue;
    const way = ay < by ? 1 : -1;
    if (way < 0) [ax, ay, bx, by] = [bx, by, ax, ay];
    const slope = (bx - ax) / (by - ay);
    for (let row = Math.max(0, Math.floor(ay - y0)); row < Math.min(h, by - y0); row++) {
      const from = Math.max(ay, y0 + row);
      const to = Math.min(by, y0 + row + 1);
      if (to <= from) continue;
      const p = ax + (from - ay) * slope - x0;
      const q = ax + (to - ay) * slope - x0;
      const [low, high] = p < q ? [p, q] : [q, p];
      const all = way * (to - from);
      let before = 0; // the area to the line's right in the columns so far
      let part = 0;
      for (let col = Math.max(0, Math.floor(low)); col < w && part < 1; col++) {
        const edge = col + 1;
        const area = edge >= high ? edge - (low + high) / 2 : (edge - low) ** 2 / (2 * (high - low));
        const share = col >= high ? 1 : area - before;
        sums[row * w + col] += all * (share - part);
        [before, part] = [area, share];
      }
    }
  }
  const c = rgb(color);
  for (let row = 0; row < h; row++) {
    let sum = 0;
    for (let col = 0; col < w; col++) {
      sum += sums[row * w + col];
      if (Math.abs(sum) > 0.004) raster.put(x0 + col, y0 + row, c, Math.min(1, Math.abs(sum)));
    }
  }
}
