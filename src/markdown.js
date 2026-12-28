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

// What is between two marks, as the group `name`. Inline code in it is taken whole: up to as many backticks as it began with, or
// else up to the next ones. There must be only one way to match a text here, or the time doubles with each piece of code in it.
// So the code is found in a lookahead, which isn't tried in another way once it has matched. Other characters have loops of their
// own, because going round one with groups in it is slow.
const inside = (name) => {
  const [code, ticks] = [`${name}Code`, `${name}Ticks`];
  const whole = `(?<${ticks}>\`+)(?!\`).+?(?<!\`)\\k<${ticks}>(?!\`)|\`+(?!\`)[^\`]+\`+(?!\`)`;
  return `(?<${name}>(?:[^\\\\\`]+?|(?=[\\\\\`]))(?:(?:\\\\.|(?=(?<${code}>${whole}))\\k<${code}>)[^\\\\\`]*?)*?)`;
};
const INLINE = new RegExp([
  /\\(?<escaped>[!-/:-@[-`{-~])/,
  /(?<!`)(?<ticks>`+)(?!`)(?<code>.+?)(?<!`)\k<ticks>(?!`)/,
  // The (?!...) in the label is there so that the (...) after a [...] in it can be matched in one way only.
  /!?\[(?<label>(?:[^[\]]|\[[^[\]]*\](?:\([^()]*\)|(?!\([^()]*\))))*)\]\(\s*(?:<(?<angled>[^<>]*)>|(?<to>[^()\s]*(?:\([^()\s]*\)[^()\s]*)*))(?:\s+"[^"]*"|\s+'[^']*')?\s*\)/,
  /<(?<auto>https?:\/\/[^\s<>]+)>/,
  /(?<!\w)(?<bare>https?:\/\/[^\s<>`]+)/,
  // Marks around words, and not the stars in `src/*.js` or the lines in `a_long_name` when those aren't in inline code.
  `(?<![\\\\*/])\\*\\*(?=\\S)${inside("strong")}(?<!\\s)\\*\\*(?!\\*)`,
  `(?<![\\w\\\\])__(?=\\S)${inside("strong2")}(?<!\\s)__(?!\\w)`,
  `(?<=^|[\\s([{"'“‘—–_~-])\\*(?=[^\\s*])${inside("em")}(?<![\\s*])\\*(?![\\w*])`,
  `(?<![\\w\\\\_])_(?=[^\\s_])${inside("em2")}(?<![\\s_])_(?![\\w_])`,
  `~~(?=\\S)${inside("strike")}(?<!\\s)~~`,
].map((r) => r.source ?? r).join("|"), "g");

// A line as pieces, { s }, each with what applies to it: `code`, `strong`, `em`, `strike`, and `href`, an address that can be
// opened.
export function spans(text, look = {}) {
  const out = [];
  const add = (s, more) => s && out.push({ ...look, ...more, s });
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    const g = m.groups;
    add(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (g.escaped) add(g.escaped);
    else if (g.code) add(g.code.trim() || g.code, { code: true });
    else if (g.strong ?? g.strong2) out.push(...spans(g.strong ?? g.strong2, { ...look, strong: true }));
    else if (g.em ?? g.em2) out.push(...spans(g.em ?? g.em2, { ...look, em: true }));
    else if (g.strike) out.push(...spans(g.strike, { ...look, strike: true }));
    else if (g.auto) add(g.auto, link(g.auto));
    else if (g.bare) {
      const s = ended(g.bare);
      at -= g.bare.length - s.length;
      add(s, link(s));
    } else {
      const to = g.angled ?? g.to ?? "";
      const label = spans(g.label, look).map(({ href, ...span }) => span);
      const { href } = link(to);
      if (href) out.push(...(label.length ? label : [{ ...look, s: to }]).map((span) => ({ ...span, href })));
      else {
        out.push(...label);
        if (to && to !== g.label) add(label.length ? ` (${to})` : to); // it can't be opened, but it can be read
      }
    }
  }
  add(text.slice(at));
  return out;
}

// Without what ends the sentence an address is in.
function ended(url) {
  let s = url;
  for (;;) {
    const less = s.replace(/[.,;:!?'"*_~\]]+$/, "");
    const next = less.endsWith(")") && less.split(")").length > less.split("(").length ? less.slice(0, -1) : less;
    if (next === s) return s;
    s = next;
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
