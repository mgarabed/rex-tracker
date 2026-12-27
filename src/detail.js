// One item: what it is, what can be done with it, how far it has come, its links and its text. Also what Build asks
// before it starts, which is drawn in the same place. A page is a list of parts, { h, draw }, so it can scroll.
import { BUTTON, ROW, Z } from "./frame.js";
import { parse, spans } from "./markdown.js";
import { ago, fields, hintOf, progressWords, stagesOf, stateOf, STAGES } from "./model.js";
import { flow, wordsOf, wrapped } from "./text.js";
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
  // A box behind what `fill` adds, with `pad` over and under that.
  sheet(draw, fill, pad = 12) {
    this.add(pad, () => {});
    const from = this.parts.length - 1;
    fill();
    this.add(pad, () => {});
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
    const all = shown.slice(from, to + 1);
    if (!all.some((p) => p.seen)) continue;
    const [start, end] = [Math.max(y0, all[0].y), Math.min(bottom, all.at(-1).y + all.at(-1).h)]; // one that goes on is cut at the edge
    if (end > start) draw(start, end - start);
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
  if (board.can("build")) buttons.push(["Build", "build", !board.families.has(i.id) && (!hint || hint === "build")]);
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
  links(f, board, page, "Parent", i.parent && i.parent !== i.id ? [i.parent] : [], left, room);
  children(f, board, page, left, room);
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
    prose(f, page, parse(text), left, Math.min(room, TEXT_MAX));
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
  for (const id of ids) link(f, board, page, id, left, room);
}

// An item's id and title, which open it. `note` is what its end says, in `color`.
function link(f, board, page, id, left, room, { kind, note = "", color } = {}) {
  const { C } = f;
  const other = board.byId.get(id);
  page.add(46, (top, y) => {
    f.glyph(left + 11, y, kind ?? (other?.status === "closed" ? "done" : "idle"), 0.85);
    const p = f.text(left + 38, y, f.fit(id, (note ? room / 2 : room) - 38, TYPE.id), C.fg, TYPE.id) + 18;
    const end = left + room;
    const to = note ? f.right(end, y, f.fit(note, Math.min(room / 3, end - p), TYPE.small), color, TYPE.small) - 24 : end;
    f.text(p, y, f.fit(other?.title ?? "not in this project", to - p, TYPE.small), C.muted, TYPE.small);
    if (other) f.hit(left, top, room, 46, "open", id).shape = { x: left - 12, y: top + 2, w: room + 24, h: 42, radius: 10 };
  });
}

// What is under an item: how far it has all come, then its direct children. One with children of its own says how far those
// have come.
function children(f, board, page, left, room) {
  const { C } = f;
  const family = board.families.get(board.item.id);
  if (!family) return;
  const { closed, total, done } = family;
  const tone = ({ done, held }) => (done && !held ? C.done : C.muted);
  const color = tone(family);
  const words = progressWords(board.item, family);
  const wide = Math.min(300, Math.round(room / 2));
  const ratio = `${closed}/${total}`;
  const after = left + wide + 20 + f.measure(ratio, TYPE.small) + 24;
  const beside = after + f.measure(words, TYPE.small) <= left + room;
  page.gap(22);
  page.add(46, (_, y) => f.text(left, y, "Items", C.fg, TYPE.label));
  page.add(LINE, (_, y) => {
    f.bar(left, y, wide, total ? closed / total : Number(done));
    f.text(left + wide + 20, y, ratio, color, TYPE.small);
    if (beside) f.text(after, y, words, color, TYPE.small);
  });
  if (!beside) page.words(f, words, left, room, color, TYPE.small, 36);
  page.gap(6);
  for (const { item, place } of family.children) {
    const own = board.families.get(item.id);
    const [word, name] = place === "closed" ? ["", "muted"] : board.standing(item);
    const kind = place === "closed" ? "done" : item.status === "in_progress" || board.work.has(item.id) ? name : "idle";
    const note = own?.total ? `${own.closed}/${own.total}` : own && place !== "closed" ? progressWords(item, own) : word;
    link(f, board, page, item.id, left, room, { kind, note, color: own ? tone(own) : C[name] });
  }
}

// ---- Markdown: what `parse` made of it

function prose(f, page, parts, left, room, color = f.C.text) {
  const { C } = f;
  parts.forEach((part, n) => {
    const { kind } = part;
    if (part.apart && parts[n - 1].kind !== "heading") page.gap(PARAGRAPH);
    if (kind === "heading") {
      if (n) page.gap(28);
      const style = { font: "medium", size: Math.max(26, 38 - 4 * part.level) };
      pieces(f, page, spans(part.text).map((s) => ({ ...s, code: false, strong: false })), left, room, part.level > 2 ? C.code : C.accent, style, 46);
      page.gap(8);
    } else if (kind === "text") pieces(f, page, spans(part.text), left, room, color);
    else if (kind === "item") bullet(f, page, part, left, room, color);
    else if (kind === "code") {
      page.gap(12);
      codeBox(f, page, left, room, part.lines.flatMap((line) => codeLines(f, line.replaceAll("\t", "  "), room - 44)), C.code);
      page.gap(12);
    } else if (kind === "rule") {
      page.gap(PARAGRAPH);
      page.add(4, (top) => f.across(left, top, room));
      page.gap(PARAGRAPH);
    } else if (kind === "quote") {
      page.gap(10);
      page.sheet((y, h) => f.box("down", left, y, 4, h, Z.line, { fill: C.input, radius: 0 }), () => prose(f, page, part.parts, left + 26, room - 26, C.muted), 0);
      page.gap(10);
    } else {
      page.gap(14);
      table(f, page, part, left, room, color);
      page.gap(18);
    }
  });
}

// A bullet, a number or a checkbox, and its text beside it.
function bullet(f, page, { depth, mark, done, text }, left, room, color) {
  const { C } = f;
  const sign = mark || (done === undefined ? "•" : "");
  const indent = left + 14 + Math.min(4, depth) * 26;
  const box = indent + (sign ? Math.max(22, f.measure(sign) + 10) : 0);
  const start = box + (done === undefined ? 0 : 36);
  page.gap(4);
  pieces(f, page, spans(text), start, Math.max(120, left + room - start), color, TYPE.body, LINE, (y) => {
    f.text(indent, y, sign, C.muted);
    if (done === undefined) return;
    f.glyph(box + 11, y, done ? "done" : "idle", 0.85);
    f.stands(box, y, 22, done ? "[x]" : "[ ]");
  });
  page.gap(4);
}

// What a piece of a line is drawn in, where the text around it is in `style`.
const styleOf = ({ code, strong, em, strike }, { font, size }) => ({ font: code ? "mono" : strong ? "medium" : font, size: code ? size - 2 : size, em, strike });
const sizeIn = (f, style) => (span) => f.measure(span.s, styleOf(span, style)) + (span.code ? 2 * CODE_PAD : 0);
// Like `lineOf`, and a little more again when there is code, whose box is higher than text.
const highOf = (f, list, style, line) => {
  if (!list.some((span) => f.parts(span.s, styleOf(span, style)).some((p) => p.cells))) return line;
  return Math.max(line, list.some((span) => span.code) ? 50 : 46);
};

// Pieces of text, on as many lines as they need. `first` draws what goes before the first line.
function pieces(f, page, list, x, room, color, style = TYPE.body, line = LINE, first) {
  const high = highOf(f, list, style, line);
  flow(list, room, sizeIn(f, style)).forEach((parts, n) => page.add(high, (_, y) => {
    if (!n) first?.(y);
    pieceLine(f, x, y, parts, color, style);
  }));
}

function pieceLine(f, x, y, parts, color, style, cell) {
  const { C } = f;
  const high = Math.max(36, Math.ceil(style.size * 1.3));
  let p = x;
  parts.forEach((part, k) => {
    const look = { ...styleOf(part, style), glue: parts.glue, on: k > 0, cell };
    const tone = part.href ? C.accent : part.quiet || part.strike ? C.muted : part.code || part.strong ? C.fg : color;
    const pad = part.code ? CODE_PAD : 0;
    const end = f.text(p + pad, y, part.s, tone, look) + pad;
    const around = { x: p, y: y - high / 2, w: end - p, h: high, radius: 7 };
    if (part.code) f.box("code", around.x, around.y, around.w, around.h, Z.mark, { fill: C.selected, radius: around.radius });
    if (part.href) f.hit(around.x, around.y, around.w, around.h, "link", part.href).shape = around;
    p = end;
  });
}

// ---- tables

const BETWEEN = 32; // two columns
const NARROW = 120; // the least a column that wraps has
const LONGEST = [400, 220]; // and it has room for its longest word, up to the first of these if that can be, else the second

// Rows and columns, as wide as what is in them if there is room, and wrapped if there isn't. When the columns would be too
// narrow to read, each row is a list instead.
function table(f, page, { head, align, rows }, left, room, color) {
  const [body, top] = [TYPE.small, TYPE.label];
  const all = [head, ...rows].map((row) => row.map((text) => spans(text)));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const columns = head.map((_, k) => all.reduce((most, row, r) => {
    const size = sizeIn(f, r ? body : top);
    const words = wordsOf(row[k]).words.map((word) => sum(word.map(size)));
    return { whole: Math.max(most.whole, Math.ceil(sum(flow(row[k], Infinity, size)[0].map(size)))), word: Math.max(most.word, ...words) };
  }, { whole: 1, word: 0 }));
  const widths = share(columns, room - BETWEEN * (head.length - 1));
  if (!widths) return listed(f, page, all, left, room, color);
  const starts = widths.map((_, k) => left + sum(widths.slice(0, k)) + BETWEEN * k);
  const wide = starts.at(-1) + widths.at(-1) - left;
  all.forEach((row, r) => {
    const style = r ? body : top;
    const size = sizeIn(f, style);
    const cells = row.map((list, k) => flow(list, widths[k], size));
    const high = highOf(f, row.flat(), style, 36);
    const own = {}; // what tells this row from the others, when it is copied
    if (r) page.add(12, (y) => f.across(left, y, wide));
    for (let n = 0; n < Math.max(...cells.map((lines) => lines.length)); n++) {
      page.add(high, (_, y) => cells.forEach((lines, col) => {
        if (!lines[n]) return;
        const spare = widths[col] - sum(lines[n].map(size));
        const x = starts[col] + Math.max(0, spare) * { left: 0, center: 0.5, right: 1 }[align[col]];
        pieceLine(f, x, y, lines[n], r ? color : f.C.muted, style, { row: own, col });
      }));
    }
    page.add(10, () => {});
  });
}

// How wide each column is, from how wide its text is on one line and its longest word, or null when there is too little room.
// Columns with more text get more, but not in proportion, or one long text would squeeze all the others.
function share(columns, room) {
  const wholes = columns.map((c) => c.whole);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  if (sum(wholes) <= room) return wholes;
  const least = LONGEST.map((most) => columns.map(({ whole, word }) => Math.min(whole, Math.max(NARROW, Math.min(most, Math.ceil(word)))))).find((list) => sum(list) <= room);
  if (!least) return null;
  const at = (n) => columns.map(({ whole }, k) => Math.max(least[k], Math.min(whole, Math.floor(n * Math.sqrt(whole)))));
  let [low, high] = [0, room];
  for (let i = 0; i < 24; i++) {
    const n = (low + high) / 2;
    if (sum(at(n)) <= room) low = n;
    else high = n;
  }
  return at(low);
}

// A table's rows as "heading: value", one under another.
function listed(f, page, [head, ...rows], left, room, color) {
  if (!rows.length) return pieces(f, page, head.flatMap((name, k) => [...(k ? [{ s: " · " }] : []), ...name]), left, room, color, TYPE.label);
  rows.forEach((row, r) => {
    if (r) {
      page.gap(10);
      page.add(12, (y) => f.across(left, y, room));
    }
    row.forEach((cell, k) => {
      if (!cell.length) return;
      const name = head[k].length ? [...head[k].map((span) => ({ ...span, quiet: true })), { s: /[?!:.]$/.test(head[k].at(-1).s) ? " " : ": ", quiet: true }] : [];
      pieces(f, page, [...name, ...cell], left, room, color, TYPE.small, 36);
    });
  });
}

// ---- code

// A line of code as { s, x, glue }, on more lines when it is too long. Those go further in than the line does, so that they
// don't look like lines of their own, and its spaces are kept.
function codeLines(f, line, room) {
  const size = ({ s }) => f.measure(s, TYPE.id);
  if (size({ s: line }) <= room) return [{ s: line }];
  const [, start, rest] = /^(\s*)(.*)$/.exec(line);
  const inside = Math.min(room / 2, size({ s: `${start}  ` }));
  return flow([{ s: rest, keep: true }], room - inside, size).map((parts, n) => {
    const s = parts.map((part) => part.s).join("");
    return n ? { s, x: inside, glue: parts.glue } : { s, x: size({ s: start }) > room / 2 ? 0 : size({ s: start }) };
  });
}

// Lines of code, { s, x, glue }, on a box of their own. `x` is how far in one starts.
function codeBox(f, page, left, room, lines, color) {
  page.sheet((y, h) => f.box("sheet", left, y, room, h, Z.mark, { fill: f.C.inset, radius: 12 }), () => {
    for (const { s, x = 0, glue } of lines) page.add(lineOf(f, s, 36), (_, y) => f.text(left + 22 + x, y, s, color, { ...TYPE.id, glue }));
  });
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
