// Writes a frame of the demo as a web page, to look at without a terminal:
//   node scripts/preview.js 156x68 "down down enter" out.html [light]
import { writeFileSync } from "node:fs";
import { Board } from "../src/board.js";
import { demo } from "../src/demo.js";
import { Raster } from "../src/raster.js";
import { glyphs } from "../src/text.js";
import { theme } from "../src/theme.js";
import { draw } from "../src/view.js";

const LIGHT = { bg: "#fafafa", fg: "#383a42", red: "#e45649", green: "#50a14f", yellow: "#c18401", blue: "#4078f2", cyan: "#0184bc" };
const [size = "120x50", keys = "", out = "preview.html", light] = process.argv.slice(2);
const [W, H] = size.split("x").map(Number);
const look = { cw: 16, ch: 34, colors: theme(light ? LIGHT : {}), spin: 5 };
const [w, h] = [look.cw / 2, look.ch / 2];

const board = new Board(demo());
draw(board, W, H, look);
for (const key of keys.split(" ").filter(Boolean)) board.key(key), draw(board, W, H, look);
const f = draw(board, W, H, look);

const box = (x, y, c, r) => `position:absolute;left:${x * w}px;top:${y * h}px;width:${c * w}px;height:${r * h}px`;
const pics = f.pics.sort((a, b) => a.z - b.z).map((p) => {
  const raster = new Raster(p.pw, p.ph);
  p.draw(raster);
  return `<img style="${box(p.x, p.y, p.c, p.r)};image-rendering:pixelated" src="data:image/png;base64,${raster.png().toString("base64")}">`;
});
const letters = f.texts.flatMap(({ x, y, s, c, b, bg }) => {
  let at = x;
  return glyphs(s).map(([g, n]) => {
    const html = g.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    at += n;
    return `<span style="${box(at - n, y, n, 1)};color:${c};${bg ? `background:${bg};` : ""}font-weight:${b ? 700 : 400}">${html}</span>`;
  });
});
const page = `margin:0;position:relative;overflow:hidden;width:${W * w}px;height:${H * h}px;background:${f.C.bg};font:13.3px Menlo,monospace;line-height:${h}px`;
writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>Board</title><body style="${page}">${[...pics, ...letters].join("")}`);
