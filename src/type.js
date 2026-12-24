// The board's type: its fonts, the sizes each kind of text has, and how text is split between them and the terminal's own
// font. The fonts come with the board, so they are read here, once, when it starts.
import { readFileSync } from "node:fs";
import { Font } from "./font.js";
import { glyphs } from "./text.js";

const load = (name) => new Font(readFileSync(new URL(`../fonts/${name}.ttf`, import.meta.url)));
export const FONTS = { sans: load("Inter-Regular"), medium: load("Inter-Medium"), mono: load("JetBrainsMono-Regular") };

// Sizes are in units: see frame.js.
export const TYPE = {
  body: { font: "sans", size: 26 },
  small: { font: "sans", size: 24 },
  tiny: { font: "sans", size: 22 },
  bar: { font: "sans", size: 25 },
  name: { font: "medium", size: 27 },
  section: { font: "medium", size: 25 },
  label: { font: "medium", size: 24 },
  field: { font: "medium", size: 22 },
  title: { font: "medium", size: 38 },
  sheet: { font: "medium", size: 32 },
  id: { font: "mono", size: 24 },
  node: { font: "mono", size: 22 },
  lead: { font: "mono", size: 26 },
};

const ASCII = /^[\x20-\x7e]*$/;

// Splits text into what a font has, { s }, and what is left to the terminal, { s, cells }: emoji, Japanese and so on. Spaces
// between two parts for the terminal go with them.
export function split(text, font) {
  if (ASCII.test(text)) return text ? [{ s: text }] : [];
  const out = [];
  let spaces = "";
  const add = (s, cells) => {
    const last = out.at(-1);
    if (last && Boolean(last.cells) === Boolean(cells)) {
      last.s += s;
      if (cells) last.cells += cells;
    } else out.push(cells ? { s, cells } : { s });
  };
  for (const [g, w] of glyphs(text)) {
    if (g === " ") {
      spaces += g;
      continue;
    }
    const one = g.normalize("NFC");
    const own = [...one].length === 1 && FONTS[font].has(one);
    if (spaces) add(spaces, !own && out.at(-1)?.cells ? spaces.length : 0);
    spaces = "";
    add(own ? one : g, own ? 0 : w);
  }
  if (spaces) add(spaces, 0);
  return out;
}
