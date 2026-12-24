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

// Breaks text into lines no wider than `room`. It takes spans, { s, code }, and returns lines of spans. Each line but the
// first has `glue`: the space it was broken at, or nothing in the middle of a word. `size` says how wide a span is.
export function flow(spans, room, size = ({ s }) => width(s)) {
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
  const joined = (line, more) => {
    const out = [...line];
    for (const { s, code } of more) {
      if (out.length && out.at(-1).code === code) out[out.length - 1] = { s: out.at(-1).s + s, code };
      else out.push({ s, code });
    }
    return out;
  };
  const fits = (line) => line.reduce((sum, span) => sum + size(span), 0) <= room;
  const lines = [];
  let line = [];
  let glue;
  const next = (between) => {
    lines.push(Object.assign(line, { glue }));
    line = [];
    glue = between;
  };
  words.forEach((word, n) => {
    if (!word.length) return;
    const longer = joined(line, line.length ? [{ s: " ", code: gaps[n] }, ...word] : word);
    if (fits(longer)) return void (line = longer);
    if (line.length) next(" ");
    for (const { s, code } of word) {
      if (fits(joined(line, [{ s, code }]))) line = joined(line, [{ s, code }]);
      else for (const [g] of glyphs(s)) { // longer than a line
        if (line.length && !fits(joined(line, [{ s: g, code }]))) next("");
        line = joined(line, [{ s: g, code }]);
      }
    }
  });
  lines.push(Object.assign(line, { glue }));
  return lines;
}

export const wrapped = (text, room, size) => flow([{ s: text }], room, size).map((line) => ({ s: line.map(({ s }) => s).join(""), glue: line.glue }));
export const wrap = (text, room) => wrapped(text, room).map(({ s }) => s);

// The last lines of a terminal's screen, without the blank ones after them.
export function screenLines(text, count = 40) {
  const lines = String(text ?? "").split("\n").map((l) => safe(l).trimEnd());
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines.slice(-count);
}
