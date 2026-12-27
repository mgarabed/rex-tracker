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

// Splits spans, { s, ... }, at their spaces. A word can have several, like `code` with a comma after it. `gaps` has the space
// before each word, which is a single one unless its span has `keep`.
export function wordsOf(spans) {
  const words = [[]];
  const gaps = [null];
  for (const { s, ...look } of spans) {
    for (const part of s.split(/(\s+)/)) {
      if (!part) continue;
      if (!part.trim()) {
        if (words.at(-1).length) words.push([]), gaps.push({ code: false, ...look, s: look.keep ? part : " " });
      } else words.at(-1).push({ code: false, ...look, s: part });
    }
  }
  return { words, gaps };
}

const alike = (a, b) => Object.keys({ ...a, ...b }).every((k) => k === "s" || a[k] === b[k]);

// Breaks text into lines no wider than `room`. It takes spans, { s, ... }, and returns lines of spans, joined where all but
// their text is the same. Each line but the first has `glue`: the space it was broken at, or nothing in the middle of a word.
// `size` says how wide a span is.
export function flow(spans, room, size = ({ s }) => width(s)) {
  const { words, gaps } = wordsOf(spans);
  const joined = (line, more) => {
    const out = [...line];
    for (const span of more) {
      if (out.length && alike(out.at(-1), span)) out[out.length - 1] = { ...span, s: out.at(-1).s + span.s };
      else out.push(span);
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
    const longer = joined(line, line.length ? [gaps[n], ...word] : word);
    if (fits(longer)) return void (line = longer);
    if (line.length) next(gaps[n].s);
    for (const span of word) {
      if (fits(joined(line, [span]))) line = joined(line, [span]);
      else for (const [g] of glyphs(span.s)) { // longer than a line
        const one = [{ ...span, s: g }];
        if (line.length && !fits(joined(line, one))) next("");
        line = joined(line, one);
      }
    }
  });
  lines.push(Object.assign(line, { glue }));
  return lines;
}

export const wrapped = (text, room, size) => flow([{ s: text }], room, size).map((line) => ({ s: line.map(({ s }) => s).join(""), glue: line.glue }));
export const wrap = (text, room) => wrapped(text, room).map(({ s }) => s);

// Where Claude Code's input box starts, or -1. The box is a rule, which can have the session's name in it, what is being typed
// after a "❯" or "!", another rule, and a few rows of status or help. Its questions have rules around them too, but take the
// box's place and never start with that mark, so they aren't mistaken for it.
const RULE = /^─{8,}$/;
const NAMED = /^─{8,}(?: .* ─+)?$/;
const BELOW = 10; // the most rows under the box: its help has 8
function boxIn(lines) {
  const end = lines.findLastIndex((l) => RULE.test(l));
  if (end < 0 || lines.length - 1 - end > BELOW) return -1;
  const start = lines.slice(0, end).findLastIndex((l) => NAMED.test(l));
  const [first, ...more] = lines.slice(start + 1, end);
  if (start < 0 || !/^[❯!](?:\s|$)/.test(first ?? "") || !more.every((l) => !l || l.startsWith("  "))) return -1;
  return /^ {8}/.test(lines[start - 1] ?? "") ? start - 1 : start; // the row above is for notices, on the right
}

// The last lines of a terminal's screen that say something: without Claude Code's input box, which is always at the bottom, and
// with one blank line where there were several. A program that fills its screen can leave most of it blank.
export function screenLines(text, count = 40) {
  let lines = String(text ?? "").split("\n").map((l) => safe(l).trimEnd());
  const trim = () => {
    while (lines.length && !lines.at(-1)) lines.pop();
  };
  trim();
  const box = boxIn(lines);
  if (box >= 0) lines = lines.slice(0, box);
  trim();
  return lines.filter((l, i) => l || lines[i - 1]).slice(-count);
}
