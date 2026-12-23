// Text for a terminal. Items, GitHub and other people's screens all end up here, so nothing is drawn before `safe` has
// taken out what a terminal would act on.

const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][\s\S]*?(?:\x07|\x1b\\|$)|[ -/]*[0-~]?)|\x9b[0-?]*[ -/]*[@-~]/g;
const CONTROLS = /[\x00-\x1f\x7f-\x9f]/g;
const HIDDEN = /[\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g; // some of these turn text around

export const safe = (text) => String(text ?? "").replace(ESCAPES, "").replace(CONTROLS, " ").replace(HIDDEN, "");

// ---- width, in cells

const ASCII = /^[\x20-\x7e]*$/;
const WIDE = /^(?:\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}])/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// What a person sees as single characters, each with the number of cells it takes.
export function glyphs(text) {
  if (ASCII.test(text)) return Array.from(text, (g) => [g, 1]);
  return Array.from(segmenter.segment(text), ({ segment: g }) => [g, WIDE.test(g) || g.includes("\ufe0f") ? 2 : 1]);
}

export const width = (text) => (ASCII.test(text) ? text.length : glyphs(text).reduce((sum, [, w]) => sum + w, 0));

// The start of a text that fits in `room` cells, ending in "…" when some is missing.
export function cut(text, room) {
  if (width(text) <= room) return text;
  if (room < 1) return "";
  let out = "";
  let used = 0;
  for (const [g, w] of glyphs(text)) {
    if (used + w > room - 1) break;
    out += g;
    used += w;
  }
  return `${out.trimEnd()}…`;
}

// Breaks text into lines of at most `room` cells. It takes spans, { s, code }, and returns lines of spans. Each line but the
// first has `glue`: the space it was broken at, or nothing in the middle of a word.
export function flow(spans, room) {
  const words = [[]]; // a word can have several spans, like `code` with a comma after it
  const gaps = [false]; // whether the space before each word is inside code
  for (const { s, code = false } of spans) {
    for (const part of s.split(/(\s+)/)) {
      if (!part) continue;
      if (!part.trim()) {
        if (words.at(-1).length) words.push([]), gaps.push(code);
      } else words.at(-1).push({ s: part, code });
    }
  }
  const lines = [[]];
  let used = 0;
  const put = (s, code) => {
    const line = lines.at(-1);
    if (line.length && line.at(-1).code === code) line.at(-1).s += s;
    else line.push({ s, code });
    used += width(s);
  };
  const next = (glue) => {
    lines.push(Object.assign([], { glue }));
    used = 0;
  };
  words.forEach((word, n) => {
    const size = word.reduce((sum, { s }) => sum + width(s), 0);
    if (!size) return;
    if (used && used + 1 + size > room) next(" ");
    else if (used) put(" ", gaps[n]);
    for (const { s, code } of word) {
      if (used + width(s) <= room) put(s, code);
      else for (const [g, w] of glyphs(s)) { // longer than a line
        if (used && used + w > room) next("");
        put(g, code);
      }
    }
  });
  return lines;
}

export const wrapped = (text, room) => flow([{ s: text }], room).map((line) => ({ s: line.map(({ s }) => s).join(""), glue: line.glue }));
export const wrap = (text, room) => wrapped(text, room).map(({ s }) => s);

// The last lines of a terminal's screen, without the blank ones after them.
export function screenLines(text, count = 40) {
  const lines = String(text ?? "").split("\n").map((l) => safe(l).trimEnd());
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines.slice(-count);
}
