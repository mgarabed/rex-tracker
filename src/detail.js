// One item: what it is, what can be done with it, how far it has come, its links and its text. Also what Build asks
// before it starts, which is drawn in the same place. A page is a list of parts, { h, draw }, so it can scroll.
import { BUTTON, ROW, Z } from "./frame.js";
import { ago, blocks, fields, hintOf, plain, stagesOf, stateOf, STAGES } from "./model.js";
import { flow, wrapped } from "./text.js";
import { TYPE } from "./type.js";

const MARGIN = 34;
const TEXT_MAX = 1240; // longer lines are hard to read
const SHORT = ["tree", "commits", "PR", "checks"];
const LINE = 42; // of text
const PARAGRAPH = 20; // and what is between two
const FACT = 168; // from a fact's name to the fact
const CODE_PAD = 8; // on both sides of code in a line of text

// How high a line is: a little more when the terminal draws some of it, because that can be half a cell off its middle.
const lineOf = (f, text, line = LINE) => (f.parts(text, TYPE.body).some((p) => p.cells) ? Math.max(line, 46) : line);

class Page {
  parts = [];
  sheets = []; // boxes behind several parts: { from, to, draw }
  space = 0;

  // `draw` gets the part's top and its middle.
  add(h, draw) {
    if (this.space) this.parts.push({ h: this.space });
    this.space = 0;
    this.parts.push({ h, draw });
  }
  // Space before the next part: the most that was asked for.
  gap(h) {
    if (this.parts.length) this.space = Math.max(this.space, h);
  }
  // Text, on as many lines as it needs.
  words(f, text, x, room, color, style = TYPE.body, line = LINE) {
    const high = lineOf(f, text, line);
    for (const { s, glue } of wrapped(text, room, ({ s }) => f.measure(s, style))) this.add(high, (_, y) => f.text(x, y, s, color, { ...style, glue }));
  }
  // A box behind what `fill` adds. It is as high as what shows of that.
  sheet(draw, fill) {
    this.add(12, () => {});
    const from = this.parts.length - 1;
    fill();
    this.add(12, () => {});
    this.sheets.push({ from, to: this.parts.length - 1, draw });
  }
}

// `back` is the row that leads out of the page, or null when it can't be left.
export function detail(f, board, { x, w, top, bottom, back }) {
  const { C } = f;
  let y0 = top;
  if (back) {
    const wide = f.measure(back, TYPE.small);
    f.text(x + MARGIN, y0 + 32, back, C.muted, TYPE.small);
    f.hit(x, y0, MARGIN + wide + 24, 62, "back").shape = { x: x + MARGIN - 16, y: y0 + 8, w: wide + 32, h: 48, radius: 12 };
    y0 += 64;
    f.across(x, y0 - f.hair, w);
  }
  const page = new Page();
  page.parts.push({ h: 36 });
  const at = { left: x + MARGIN, room: w - 2 * MARGIN };
  if (board.panel) ask(f, board, page, at);
  else item(f, board, page, at);
  page.parts.push({ h: 24 });

  // It scrolls by whole cells, so that each line keeps its place in its cell and its picture can be used again.
  const room = bottom - y0;
  const total = page.parts.reduce((sum, p) => sum + p.h, 0);
  const pageTop = Math.max(0, Math.min(Math.ceil((total - room) / ROW), board.pageTop));
  const held = board.data.details.get(board.item?.id);
  if (board.panel || held?.data || held?.error) board.pageTop = pageTop; // else the page is short only until its text is read
  let y = y0 - pageTop * ROW;
  const shown = page.parts.map(({ h, draw }) => {
    const part = { y, h, draw, seen: y >= y0 && y + h <= bottom };
    y += h;
    return part;
  });
  for (const { from, to, draw } of page.sheets) {
    const seen = shown.slice(from, to + 1).filter((p) => p.seen);
    if (seen.length) draw(seen[0].y, seen.at(-1).y + seen.at(-1).h - seen[0].y);
  }
  for (const { y, h, draw, seen } of shown) if (seen) draw?.(y, y + h / 2);
  if (total > room) f.scrollbar(x + w, y0, room, (pageTop * ROW) / total, (pageTop * ROW + room) / total);
}

function item(f, board, page, { left, room }) {
  const { C } = f;
  const { item: i, data } = board;
  const work = board.work.get(i.id);
  const closed = i.status === "closed";
  const hint = hintOf(i, data.settings.labels);
  const end = left + room;

  page.add(44, (_, y) => {
    let p = f.text(left, y, f.fit(i.id, room, TYPE.lead), C.accent, TYPE.lead) + 20;
    const word = (s, color, style = TYPE.small) => {
      if (p + f.measure(s, style) <= end) p = f.text(p, y, s, color, style) + 20;
    };
    word(`P${i.priority}`, i.priority <= 1 ? C.you : i.priority === 2 ? C.run : C.muted, TYPE.lead);
    word(i.type, C.muted);
    word(i.status.replaceAll("_", " "), { in_progress: C.run, closed: C.done }[i.status] ?? C.muted);
    if (hint) word(hint, C[hint]);
  });
  page.gap(18);
  page.words(f, i.title, left, room, C.fg, TYPE.title, 52);
  page.gap(20);
  const buttons = [];
  if (board.can("go")) buttons.push(["Go to tab", "go", true]);
  if (board.can("build")) buttons.push(["Build", "build", !hint || hint === "build"]);
  if (board.can("pull")) buttons.push([`Open #${work.pull.number}`, "pull"]);
  buttons.push(["Copy id", "copy"]);
  page.add(BUTTON, (y) => {
    let p = left;
    for (const [text, what, solid] of buttons) if (p + f.buttonWidth(text, solid) <= end) p = f.button(p, y, text, ["do", [what, i.id]], solid);
  });
  page.gap(20);

  if (i.status === "in_progress" || work) {
    const state = stateOf(work, closed);
    page.add(44, (_, y) => {
      f.glyph(left + 11, y, state.kind);
      const p = f.text(left + 34, y, state.text, C[state.kind]);
      const when = ago(state.since, Date.now());
      if (when) f.text(p + 12, y, `· ${when}`, C.muted, TYPE.small);
    });
    if (!closed) stages(f, page, stagesOf(work), left, room);
    page.gap(20);
  }

  const fact = (name, value) => value && page.add(lineOf(f, value), (_, y) => {
    f.text(left, y, name, C.muted, TYPE.small);
    f.text(left + FACT, y, f.fit(value, room - FACT));
  });
  fact("Created", String(i.created ?? "").slice(0, 10));
  fact("Labels", i.labels.join(", "));
  if (work?.tree) fact("Branch", work.tree.branch ?? "none");
  fact("Tab", work?.pane?.name);
  links(f, board, page, "Waits on", i.blockers, left, room);
  links(f, board, page, "Unblocks", data.items.filter((o) => o.status !== "closed" && o.blockers.includes(i.id)).map((o) => o.id), left, room);

  const held = data.details.get(i.id);
  page.gap(20);
  if (held?.error) page.words(f, held.error, left, room, C.fail);
  else if (!held?.data) page.add(LINE, (_, y) => f.text(left, y, "Reading…", C.dim));
  for (const { title, text } of fields(held?.data)) {
    page.gap(30);
    page.add(44, (_, y) => {
      const p = f.text(left, y, title.toUpperCase(), C.label, TYPE.field) + 20;
      if (p < end) f.across(p, y, end - p);
    });
    page.gap(10);
    prose(f, page, text, left, Math.min(room, TEXT_MAX));
  }
}

// The four stages, with their names under them.
function stages(f, page, list, left, room) {
  const names = room >= 560 ? STAGES : SHORT;
  const gap = Math.min(141, Math.floor((room - 60) / 3));
  page.add(48, (_, y) => f.dots(left + 9, y, gap, list));
  page.add(28, (_, y) => names.forEach((name, n) => {
    f.text(n ? left + 9 + gap * n - f.measure(name, TYPE.tiny) / 2 : left, y - 4, name, f.C.muted, TYPE.tiny);
  }));
}

function links(f, board, page, title, ids, left, room) {
  if (!ids.length) return;
  const { C } = f;
  page.gap(22);
  page.add(46, (_, y) => f.text(left, y, title, C.fg, TYPE.label));
  for (const id of ids) {
    const other = board.byId.get(id);
    page.add(46, (top, y) => {
      f.glyph(left + 11, y, other?.status === "closed" ? "done" : "idle", 0.85);
      const p = f.text(left + 38, y, f.fit(id, room - 38, TYPE.id), C.fg, TYPE.id) + 18;
      f.text(p, y, f.fit(other?.title ?? "not in this project", left + room - p, TYPE.small), C.muted, TYPE.small);
      if (other) f.hit(left, top, room, 46, "open", id).shape = { x: left - 12, y: top + 2, w: room + 24, h: 42, radius: 10 };
    });
  }
}

// ---- Markdown, as far as items use it: headings, bullets, code and paragraphs.

const BULLET = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(?:`{3,}|~{3,})/;

function prose(f, page, markdown, left, room) {
  const { C } = f;
  for (const [nth, { level, text }] of blocks(markdown).entries()) {
    if (level) {
      if (nth) page.gap(28);
      page.words(f, plain(text), left, room, level > 2 ? C.code : C.accent, { font: "medium", size: Math.max(26, 38 - 4 * level) }, 46);
      page.gap(8);
      continue;
    }
    const lines = text.replace(/^(?:[ \t]*\n)+/, "").split("\n");
    for (let n = 0; n < lines.length; n++) {
      const line = lines[n];
      if (FENCE.test(line)) {
        const code = [];
        while (n + 1 < lines.length && !FENCE.test(lines[++n])) code.push(lines[n]);
        page.gap(12);
        if (code.length) codeBox(f, page, left, room, code.map((s) => ({ s: f.fit(s.replaceAll("\t", "  "), room - 44, TYPE.id) })), C.code);
        page.gap(12);
      } else if (!line.trim()) page.gap(PARAGRAPH);
      else {
        const bullet = BULLET.exec(line);
        let words = bullet ? bullet[3] : line.trim();
        // Text that was wrapped by hand: a long line, or a bullet's, goes on in the next one.
        while (n + 1 < lines.length && lines[n + 1].trim() && !BULLET.test(lines[n + 1]) && !FENCE.test(lines[n + 1])
          && (lines[n].length >= 60 || (bullet && /^\s/.test(lines[n + 1])))) words += ` ${lines[++n].trim()}`;
        const mark = bullet ? (/\d/.test(bullet[2]) ? bullet[2] : "•") : "";
        const indent = left + (bullet ? 14 + Math.min(4, Math.floor(bullet[1].length / 2)) * 26 : 0);
        const start = mark ? indent + Math.max(22, f.measure(mark) + 10) : left;
        const high = lineOf(f, words);
        const size = ({ s, code }) => (code ? f.measure(s, TYPE.id) + 2 * CODE_PAD : f.measure(s));
        if (bullet) page.gap(4);
        flow(spans(words), Math.max(120, left + room - start), size).forEach((parts, first) => page.add(high, (_, y) => {
          if (mark && !first) f.text(indent, y, mark, C.muted);
          let p = start;
          parts.forEach((part, k) => {
            const style = { glue: parts.glue, on: k > 0 };
            if (!part.code) return void (p = f.text(p, y, part.s, C.text, { ...TYPE.body, ...style }));
            const after = f.text(p + CODE_PAD, y, part.s, C.fg, { ...TYPE.id, ...style }) + CODE_PAD;
            f.box("code", p, y - 18, after - p, 36, Z.mark, { fill: C.selected, radius: 7 });
            p = after;
          });
        }));
        if (bullet) page.gap(4);
      }
    }
    page.gap(PARAGRAPH);
  }
}

// Lines of code, { s, glue }, on a box of their own.
function codeBox(f, page, left, room, lines, color) {
  page.sheet((y, h) => f.box("sheet", left, y, room, h, Z.mark, { fill: f.C.inset, radius: 12 }), () => {
    for (const { s, glue } of lines) page.add(lineOf(f, s, 36), (_, y) => f.text(left + 22, y, s, color, { ...TYPE.id, glue }));
  });
}

// A line of Markdown, with its inline code apart.
function spans(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) {
    out.push({ s: plain(text.slice(at, m.index)) }, { s: m[2].trim(), code: true });
    at = m.index + m[0].length;
  }
  return [...out, { s: plain(text.slice(at)) }];
}

// ---- Build: what will run, or what to run by hand

function ask(f, board, page, { left, room }) {
  const { C } = f;
  const { kind, plan, reason, starting } = board.panel;
  const words = (text, color) => page.words(f, text, left, room, color, TYPE.small, 36);
  const title = kind === "confirm" ? `Build ${plan.id}?` : reason ? "Couldn't start the build" : `Build ${plan.id}`;
  page.words(f, title, left, room, C.fg, TYPE.sheet, 46);
  page.words(f, plan.title, left, room, C.muted);
  page.gap(20);
  if (reason) {
    words(reason, C.fail);
    page.gap(20);
  }
  if (plan.waits.length) {
    words(`It still waits on ${plan.waits.join(", ")}.`, C.run);
    page.gap(20);
  }
  words(kind === "confirm" ? "This runs in a new background tab:" : `${reason ? "Nothing was started. " : ""}Run this in any terminal:`, C.muted);
  page.gap(14);
  codeBox(f, page, left, room, wrapped(kind === "confirm" ? plan.command : plan.line, room - 44, ({ s }) => f.measure(s, TYPE.id)), C.fg);
  page.gap(20);
  if (kind === "confirm") {
    words(`Folder: ${plan.folder}`, C.muted);
    page.gap(24);
  }
  page.add(BUTTON, (y, middle) => {
    if (starting) {
      f.glyph(left + 11, middle, "run");
      f.text(left + 34, middle, "Starting…", C.run);
      return;
    }
    const next = f.button(left, y, kind === "confirm" ? "Build" : "Copy command", ["accept"], true);
    f.button(next, y, kind === "confirm" ? "Cancel" : "Close", ["back"]);
  });
}
