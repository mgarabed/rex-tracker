// Writes a frame of the demo as a picture, to look at without a terminal, and for the README:
//   node scripts/preview.js 156x68 "down down enter" out.png [light]
// What the terminal draws in its own font is in the board's monospaced one here, as far as that has the characters.
import { writeFileSync } from "node:fs";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { Raster } from "../src/raster.js";
import { glyphs } from "../src/text.js";
import { theme } from "../src/theme.js";
import { FONTS } from "../src/type.js";
import { draw } from "../src/view.js";

const LIGHT = { bg: "#fafafa", fg: "#383a42", red: "#e45649", green: "#50a14f", yellow: "#c18401", blue: "#4078f2", cyan: "#0184bc" };
const [size = "120x50", keys = "", out = "preview.png", light] = process.argv.slice(2);
const [W, H] = size.split("x").map(Number);
const { cw, ch } = { cw: 16, ch: 34 };
const look = { cw, ch, colors: theme(light ? LIGHT : {}), spin: 5 };

const board = new Board(demo());
draw(board, W, H, look);
for (const key of keys.split(" ").filter(Boolean)) board.key(key), draw(board, W, H, look);
const f = draw(board, W, H, look);

const page = new Raster(W * cw, H * ch);
page.rect(-9, -9, page.w + 18, page.h + 18, { fill: f.C.bg });
for (const p of [...f.pics].sort((a, b) => a.z - b.z)) {
  const raster = new Raster(p.pw, p.ph);
  p.draw(raster);
  const [w, h] = [p.c * cw, p.r * ch];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (Math.floor((y * raster.h) / h) * raster.w + Math.floor((x * raster.w) / w)) * 4;
    page.put(p.x * cw + x, p.y * ch + y, raster.data.subarray(at, at + 3), raster.data[at + 3] / 255);
  }
}
for (const { x, y, s, c } of f.cells) {
  let at = x;
  for (const [g, n] of glyphs(s)) {
    if (FONTS.mono.has(g)) FONTS.mono.draw(page, at * cw, y * ch + 25, g, cw / 0.6, c);
    at += n;
  }
}
writeFileSync(out, page.png());
