// Markdown, as far as items use it, as plain data: `parse` says what each part of a text is, and `spans` how each piece of a
// line looks. Text that only resembles something stays text, and nothing that was written is left out.

const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const BULLET = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TASK = /^\[([ xX])\]\s+(.*)$/;
const DEEP = 3; // quotes in quotes, beyond which they are all one
const LONG = 60; // a line of at least this many characters was wrapped by hand, and goes on in the next one

const fenceAt = (line) => {
  const m = FENCE.exec(line);
  return m && !(m[2][0] === "`" && m[3].includes("`")) ? { indent: m[1].length, mark: m[2] } : null;
};

// The parts of a text, in order. `apart` is whether there was a blank line before one. By `kind`:
//   heading { level, text }, text { text }, item { depth, mark, done, text }, code { lines }, rule, quote { parts },
//   table { head, align, rows }, where each row has as many cells as the head.
// An item's `mark` is its number, or "" for a bullet. `done` is only there when it has a checkbox.
export function parse(markdown, deep = 0) {
  const lines = String(markdown).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let apart = false;
  const add = (part) => {
    out.push({ ...part, apart: apart && out.length > 0 });
    apart = false;
  };
  const begins = (n) => /^\s*\|/.test(lines[n]) || [HEADING, RULE, QUOTE, BULLET].some((r) => r.test(lines[n])) || fenceAt(lines[n]) || tableAt(lines, n);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) {
      apart = true;
      continue;
    }
    const fence = fenceAt(line);
    if (fence) {
      const code = [];
      const closes = (l) => {
        const m = FENCE.exec(l);
        return m && m[2][0] === fence.mark[0] && m[2].length >= fence.mark.length && !m[3].trim();
      };
      while (++n < lines.length && !closes(lines[n])) code.push(lines[n].slice(Math.min(fence.indent, /^\s*/.exec(lines[n])[0].length)));
      if (code.length) add({ kind: "code", lines: code });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      if (heading[2]) add({ kind: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    if (RULE.test(line)) {
      add({ kind: "rule" });
      continue;
    }
    if (QUOTE.test(line)) {
      const inside = [QUOTE.exec(line)[1]];
      while (n + 1 < lines.length && QUOTE.test(lines[n + 1])) inside.push(QUOTE.exec(lines[++n])[1]);
      const text = deep + 1 < DEEP ? inside : inside.map((l) => l.replace(/^(?:\s*>)+ ?/, ""));
      add({ kind: "quote", parts: parse(text.join("\n"), deep + 1) });
      continue;
    }
    const table = tableAt(lines, n);
    if (table) {
      const rows = [];
      n++;
      for (let row; n + 1 < lines.length && (row = cellsOf(lines[n + 1])); n++) rows.push(level(row, table.head.length));
      add({ kind: "table", ...table, rows });
      continue;
    }
    const bullet = BULLET.exec(line);
    let text = bullet ? bullet[3] : line.trim();
    // A bullet's text also goes on in lines that are indented.
    while (n + 1 < lines.length && lines[n + 1].trim() && !begins(n + 1) && (lines[n].length >= LONG || (bullet && /^\s/.test(lines[n + 1])))) text += ` ${lines[++n].trim()}`;
    if (!bullet) {
      add({ kind: "text", text });
      continue;
    }
    const task = TASK.exec(text);
    const item = { kind: "item", depth: Math.floor(bullet[1].length / 2), mark: /\d/.test(bullet[2]) ? bullet[2] : "", text: task ? task[2] : text };
    add(task ? { ...item, done: task[1] !== " " } : item);
  }
  return out;
}

// ---- tables

// The cells of a line, or null when it has no | that could end one. In inline code, or as \|, it is only a character.
function cellsOf(line) {
  const s = line.trim();
  const out = [""];
  for (const [t] of s.matchAll(/\\.|(?<!`)(`+)(?!`).+?(?<!`)\1(?!`)|[^]/gu)) {
    if (t === "|") out.push("");
    else out[out.length - 1] += t[0] === "`" ? t.replaceAll("\\|", "|") : t;
  }
  if (out.length < 2) return null;
  if (s[0] === "|") out.shift();
  if (out.length > 1 && !out.at(-1).trim()) out.pop(); // after the | that ends the line
  return out.map((c) => c.trim());
}

// A table's heading row is one with a line of dashes under it that has as many cells.
function tableAt(lines, n) {
  const under = lines[n + 1];
  if (!under || !/^[\s|:-]+$/.test(under) || !lines[n].includes("|") || BULLET.test(lines[n])) return null;
  const [head, marks] = [cellsOf(lines[n]), cellsOf(under)];
  if (!head || head.length !== marks?.length || !marks.every((m) => /^:?-+:?$/.test(m))) return null;
  return { head, align: marks.map((m) => (!m.endsWith(":") ? "left" : m[0] === ":" ? "center" : "right")) };
}

// A row with as many cells as the heading. What is too many stays in the last one, so that it can still be read.
function level(row, count) {
  if (row.length > count) return [...row.slice(0, count - 1), row.slice(count - 1).join(" | ")];
  return [...row, ...Array(count - row.length).fill("")];
}

// ---- in a line

// Marks around words, and not the stars in `src/*.js` or the lines in `a_long_name` when those aren't in inline code: what each
// one means, where it can open and where it can close. Where it can close can overlap, as in ~~~, so `closes` takes no characters.
const MARKS = {
  stars: { look: "strong", opens: /(?<![\\*/])\*\*(?=\S)/, closes: /(?<!\s)(?=\*\*(?!\*))/g },
  lines: { look: "strong", opens: /(?<![\w\\])__(?=\S)/, closes: /(?<!\s)(?=__(?!\w))/g },
  star: { look: "em", opens: /(?<=^|[\s([{"'“‘—–_~-])\*(?=[^\s*])/, closes: /(?<![\s*])(?=\*(?![\w*]))/g },
  line: { look: "em", opens: /(?<![\w\\_])_(?=[^\s_])/, closes: /(?<![\s_])(?=_(?![\w_]))/g },
  waves: { look: "strike", opens: /~~(?=\S)/, closes: /(?<!\s)(?=~~)/g },
};
const NESTED = 10; // marks in marks, beyond which they are text

// What a line can have in it. Of marks it only finds where they open. Looking for the end here too would start again at every
// mark that has none, and there are texts for which that takes minutes. For the same reason each part must have only one way to
// match a text: the (?!...) in the label is there so that the (...) after a [...] in it has one.
const INLINE = new RegExp([
  /\\(?<escaped>[!-/:-@[-`{-~])/,
  /(?<!`)(?<ticks>`+)(?!`)(?<code>.+?)(?<!`)\k<ticks>(?!`)/,
  /!?\[(?<label>(?:[^[\]]|\[[^[\]]*\](?:\([^()]*\)|(?!\([^()]*\))))*)\]\(\s*(?:<(?<angled>[^<>]*)>|(?<to>[^()\s]*(?:\([^()\s]*\)[^()\s]*)*))(?:\s+"[^"]*"|\s+'[^']*')?\s*\)/,
  /<(?<auto>https?:\/\/[^\s<>]+)>/,
  /(?<!\w)(?<bare>https?:\/\/[^\s<>`]+)/,
  ...Object.entries(MARKS).map(([name, { opens }]) => new RegExp(`(?<${name}>${opens.source})`)),
].map((r) => r.source).join("|"), "g");

// For each place in a line, where the next one is that a mark could close: one further, but past what a \ escapes, and past
// inline code. Backticks that no others match are text.
function stepsOf(text) {
  const steps = new Int32Array(text.length + 1);
  const next = new Map(); // where the nearest run of so many backticks ends
  let end = 0; // of the run that `at` is in
  for (let at = text.length - 1; at >= 0; at--) {
    steps[at] = at + 1;
    if (text[at] === "\\") steps[at] = Math.min(at + 2, text.length);
    if (text[at] !== "`") continue;
    if (text[at + 1] !== "`") end = at + 1;
    steps[at] = next.get(end - at) ?? end;
    if (text[at - 1] !== "`") next.set(end - at, end);
  }
  return steps;
}

// For each place in a line, where a mark closes that is still open there, or -1.
function endsOf(text, steps, { closes }) {
  const ends = new Int32Array(text.length + 1).fill(-1);
  const can = new Set(Array.from(text.matchAll(closes), (m) => m.index));
  for (let at = text.length - 1; at >= 0; at--) ends[at] = can.has(at) ? at : ends[steps[at]];
  return ends;
}

// A line as pieces, { s }, each with what applies to it: `code`, `strong`, `em`, `strike`, and `href`, an address that can be
// opened.
export function spans(text, look = {}, deep = 0) {
  if (deep > NESTED) return text ? [{ ...look, s: text }] : [];
  const out = [];
  const add = (s, more) => s && out.push({ ...look, ...more, s });
  const inline = new RegExp(INLINE); // its own, because it keeps its place
  const ends = {};
  let steps;
  let at = 0;
  for (let m; (m = inline.exec(text)); ) {
    const g = m.groups;
    const name = Object.keys(MARKS).find((k) => g[k]);
    let end;
    if (name) {
      steps ??= stepsOf(text);
      ends[name] ??= endsOf(text, steps, MARKS[name]);
      end = ends[name][steps[inline.lastIndex]]; // there is at least one character in it
      if (end < 0) {
        inline.lastIndex = m.index + 1;
        continue;
      }
    }
    add(text.slice(at, m.index));
    at = inline.lastIndex;
    if (name) {
      for (const span of spans(text.slice(at, end), { ...look, [MARKS[name].look]: true }, deep + 1)) out.push(span);
      at = inline.lastIndex = end + g[name].length;
    } else if (g.escaped) add(g.escaped);
    else if (g.code) add(g.code.trim() || g.code, { code: true });
    else if (g.auto) add(g.auto, link(g.auto));
    else if (g.bare) {
      const s = ended(g.bare);
      at -= g.bare.length - s.length;
      add(s, link(s));
    } else {
      const to = g.angled ?? g.to ?? "";
      const { href } = link(to);
      const label = spans(g.label, look, deep + 1).map(({ href: _, ...span }) => (href ? { ...span, href } : span));
      for (const span of label) out.push(span);
      if (href && !label.length) add(to, { href });
      else if (!href && to && to !== g.label) add(label.length ? ` (${to})` : to); // it can't be opened, but it can be read
    }
  }
  add(text.slice(at));
  return out;
}

// Without what ends the sentence an address is in.
function ended(url) {
  let extra = 0; // how many more ) than ( there are
  for (const c of url) extra += c === ")" ? 1 : c === "(" ? -1 : 0;
  let end = url.length;
  for (;;) {
    if (url[end - 1] === ")" && extra > 0) extra--;
    else if (!end || !`.,;:!?'"*_~]`.includes(url[end - 1])) return url.slice(0, end);
    end--;
  }
}

// An item's text comes from outside, so only web addresses can be opened, and none with a name before the host, which can make
// one look like another. `URL` writes a host with lookalike letters as what it really is.
export function link(to) {
  try {
    const url = new URL(to);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? { href: url.href } : {};
  } catch {
    return {};
  }
}
