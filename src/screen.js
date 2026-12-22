// Puts frames on a terminal that has Kitty graphics, sending only what changed. What Rex's terminal does, measured:
//
// - Clearing the screen (CSI 2J) destroys every picture's data, even of pictures that aren't on the screen. So it is never
//   sent, and spaces are written over old text instead.
// - Past about 120 MB of pictures it drops the oldest. BUDGET stays well below that.
// - Placing a picture it no longer has fails. So it is asked to say so (q=1), and the picture is sent again.
import { Raster, rgb } from "./raster.js";
import { glyphs, safe } from "./text.js";

const BUDGET = 48e6; // bytes, as the terminal holds them: four for each pixel
const CHUNK = 4096;
const RETRIES = 500; // a minute, for a terminal that never keeps a picture

const graphics = (keys, data = "") => `\x1b_G${keys}${data && `;${data}`}\x1b\\`;
const go = (x, y) => `\x1b[${y + 1};${x + 1}H`;
const STEADY = /^[\x20-\x7e\u00a0-\u024f\u2010-\u2027\u2190-\u2193\u21b5\u2500-\u259f]$/; // surely one cell wide in any terminal
const BLANK = { s: " ", style: "" };
const REST = { s: "", style: null }; // the second half of a wide character

export class Screen {
  constructor(write, { budget = BUDGET, now = Date.now } = {}) {
    this.write = write;
    this.now = now;
    this.budget = budget;
    this.images = new Map(); // key -> { id, size }, the longest unused first
    this.bytes = 0;
    this.placed = new Map(); // where and what -> { id, pid }
    this.grid = null; // the cells on the screen, or null when they can't be trusted
    this.next = 1;
    this.retries = 0; // pictures sent again since `since`
    this.since = now();
    this.stale = ""; // what removes placements that were given up on
  }

  // Forgets what is on the screen, so the next frame is sent in full. For after a resize.
  reset() {
    this.stale += this.remove(this.placed.values());
    this.placed = new Map();
    this.grid = null;
  }

  remove(placements) {
    return Array.from(placements, ({ id, pid }) => graphics(`a=d,d=i,q=2,i=${id},p=${pid}`)).join("");
  }

  // What the terminal said about a picture. True when it is missing, and a new frame would send it again.
  reply(id, ok) {
    if (this.now() - this.since >= 60000) Object.assign(this, { retries: 0, since: this.now() });
    if (ok || this.retries >= RETRIES) return false;
    for (const [key, image] of this.images) if (image.id === id) this.forget(key);
    let shown = false;
    for (const [key, at] of this.placed) if (at.id === id) shown = this.placed.delete(key);
    if (shown) this.retries++;
    return shown;
  }

  forget(key) {
    this.bytes -= this.images.get(key).size;
    this.images.delete(key);
  }

  // The picture's number, and what sends it if the terminal doesn't have it.
  image(pic) {
    const held = this.images.get(pic.key);
    if (held) {
      this.images.delete(pic.key);
      this.images.set(pic.key, held);
      return [held.id, ""];
    }
    const raster = new Raster(pic.pw, pic.ph);
    pic.draw(raster);
    const id = this.next++;
    const data = raster.png().toString("base64");
    let out = "";
    for (let i = 0; i < data.length; i += CHUNK) {
      const more = i + CHUNK < data.length ? 1 : 0;
      out += graphics(`${i ? "" : `a=t,f=100,t=d,i=${id},`}q=2,m=${more}`, data.slice(i, i + CHUNK));
    }
    const size = raster.w * raster.h * 4;
    this.images.set(pic.key, { id, size });
    this.bytes += size;
    return [id, out];
  }

  draw({ pics, texts, W, H }) {
    let out = `\x1b[?2026h\x1b[?7l${this.stale}`; // one step for the terminal, and no wrapping at the edge
    this.stale = "";
    const now = new Map();
    const used = new Set();
    for (const pic of pics) {
      const key = `${pic.key}@${pic.x},${pic.y},${pic.c},${pic.r},${pic.z}`;
      if (now.has(key)) continue;
      const [id, sent] = this.image(pic);
      used.add(id);
      out += sent;
      let at = this.placed.get(key);
      if (at?.id !== id) {
        at = { id, pid: this.next++ };
        out += go(pic.x, pic.y) + graphics(`a=p,q=1,i=${id},p=${at.pid},z=${pic.z},C=1,c=${pic.c},r=${pic.r}`);
      }
      now.set(key, at);
    }
    out += this.remove([...this.placed].filter(([key, at]) => now.get(key) !== at).map(([, at]) => at));
    this.placed = now;
    for (const [key, { id }] of this.images) {
      if (this.bytes <= this.budget) break;
      if (used.has(id)) continue;
      out += graphics(`a=d,d=I,q=2,i=${id}`);
      this.forget(key);
    }
    out += this.text(texts, W, H);
    out += "\x1b[0m\x1b[?7h\x1b[?2026l";
    this.write(out);
    return out.length;
  }

  // Writes the cells that differ from what is there.
  text(texts, W, H) {
    const grid = Array.from({ length: H }, () => new Array(W).fill(BLANK));
    for (const { x, y, s, c, b, bg } of texts) {
      if (y < 0 || y >= H) continue;
      const style = `${b ? "1;" : ""}38;2;${rgb(c).join(";")}${bg ? `;48;2;${rgb(bg).join(";")}` : ""}`;
      let at = x;
      for (const [g, w] of glyphs(safe(s))) {
        if (at >= 0 && at + w <= W) {
          grid[y][at] = { s: g, style };
          if (w === 2) grid[y][at + 1] = REST;
        }
        at += w;
      }
    }
    let out = "";
    const old = this.grid?.length === H && this.grid[0]?.length === W ? this.grid : null;
    for (let y = 0; y < H; y++) {
      let style = null; // of the last cell written, while the cursor is right after it
      let placed = false;
      for (let x = 0; x < W; x++) {
        const cell = grid[y][x];
        const was = old?.[y][x];
        if (was && was.s === cell.s && was.style === cell.style) {
          placed = false;
          continue;
        }
        if (cell === REST) continue;
        if (!placed) out += go(x, y);
        if (cell.style !== style) out += `\x1b[0${cell.style && `;${cell.style}`}m`;
        out += cell.s;
        style = cell.style;
        placed = STEADY.test(cell.s); // after any other character the cursor may not be where it should
      }
    }
    this.grid = grid;
    return out;
  }
}
