// Small pictures with smooth edges, and the PNG they are sent as. Units are pixels.
import zlib from "node:zlib";

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export class Raster {
  constructor(width, height) {
    this.w = Math.max(1, Math.round(width));
    this.h = Math.max(1, Math.round(height));
    this.data = Buffer.alloc(this.w * this.h * 4);
  }

  // Lays a colour over a pixel.
  put(x, y, color, alpha) {
    if (alpha <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const o = (y * this.w + x) * 4;
    const d = this.data;
    const over = Math.min(1, alpha);
    const under = (d[o + 3] / 255) * (1 - over);
    for (let i = 0; i < 3; i++) d[o + i] = Math.round((color[i] * over + d[o + i] * under) / (over + under));
    d[o + 3] = Math.round((over + under) * 255);
  }

  // Fills where `distance` to a shape's edge is negative, fading over the last pixel.
  fill([x0, y0, x1, y1], distance, color, alpha = 1) {
    const c = rgb(color);
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, y1); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.w, x1); x++) this.put(x, y, c, Math.min(1, 0.5 - distance(x + 0.5, y + 0.5)) * alpha);
    }
  }

  // A box with round corners. Its outline is drawn inside its edge.
  rect(x, y, w, h, { fill, edge, stroke = 0, radius = 0, alpha = 1 }) {
    const r = Math.min(radius, w / 2, h / 2);
    const distance = (px, py) => {
      const qx = Math.abs(px - x - w / 2) - w / 2 + r;
      const qy = Math.abs(py - y - h / 2) - h / 2 + r;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    };
    const all = [x, y, x + w, y + h];
    if (fill) this.fill(all, distance, fill, alpha);
    if (edge) this.fill(all, (px, py) => Math.abs(distance(px, py) + stroke / 2) - stroke / 2, edge);
  }

  disc(x, y, r, color) {
    this.fill([x - r, y - r, x + r + 1, y + r + 1], (px, py) => Math.hypot(px - x, py - y) - r, color);
  }

  // A ring, or the part of it between two turns: 0 is the top and 1 is all the way round.
  ring(x, y, r, stroke, color, from = 0, to = 1) {
    const o = r + stroke;
    this.fill([x - o, y - o, x + o + 1, y + o + 1], (px, py) => {
      const edge = Math.abs(Math.hypot(px - x, py - y) - r) - stroke / 2;
      if (to - from >= 1) return edge;
      const turn = (Math.atan2(px - x, y - py) / (2 * Math.PI) + 1) % 1;
      return Math.max(edge, Math.max(from - turn, turn - to) * 2 * Math.PI * r);
    }, color);
  }

  line(points, stroke, color) {
    const c = rgb(color);
    const cover = new Map(); // the most any part covers a pixel, so that joints aren't drawn twice
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const [dx, dy] = [bx - ax, by - ay];
      const long = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - stroke)); y < Math.min(this.h, Math.max(ay, by) + stroke); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - stroke)); x < Math.min(this.w, Math.max(ax, bx) + stroke); x++) {
          const t = Math.max(0, Math.min(1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / long));
          const a = Math.min(1, 0.5 + stroke / 2 - Math.hypot(x + 0.5 - ax - t * dx, y + 0.5 - ay - t * dy));
          const at = y * this.w + x;
          if (a > (cover.get(at) ?? 0)) cover.set(at, a);
        }
      }
    }
    for (const [at, a] of cover) this.put(at % this.w, Math.floor(at / this.w), c, a);
  }

  // Everything between a line and `base` below it.
  area(points, base, color, alpha) {
    const c = rgb(color);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      for (let x = Math.round(ax); x < Math.round(bx); x++) {
        const top = ay + ((by - ay) * (x + 0.5 - ax)) / (bx - ax);
        for (let y = Math.floor(top); y < base; y++) this.put(x, y, c, alpha * Math.min(1, y + 1 - top));
      }
    }
  }

  png() {
    const row = this.w * 4;
    const raw = Buffer.alloc((row + 1) * this.h);
    for (let y = 0; y < this.h; y++) this.data.copy(raw, y * (row + 1) + 1, y * row, (y + 1) * row);
    const chunk = (type, body) => {
      const named = Buffer.concat([Buffer.from(type), body]);
      const out = Buffer.alloc(named.length + 8);
      out.writeUInt32BE(body.length, 0);
      named.copy(out, 4);
      out.writeUInt32BE(zlib.crc32(named), named.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.w, 0);
    head.writeUInt32BE(this.h, 4);
    head.set([8, 6], 8); // 8 bits each of red, green, blue and alpha
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    return Buffer.concat([signature, chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
  }
}

// An S-shaped line from one side to the other.
export function curve([ax, ay], [bx, by], steps = 30) {
  const mid = (ax + bx) / 2;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return [u ** 3 * ax + 3 * u * t * mid + t ** 3 * bx, (u ** 3 + 3 * u * u * t) * ay + (3 * u * t * t + t ** 3) * by];
  });
}
