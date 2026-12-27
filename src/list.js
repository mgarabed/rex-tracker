// The list: each section and its rows.
import { ROW, Z } from "./frame.js";
import { ago, hintOf, progressWords, stagesOf, STAGES, waitsOn } from "./model.js";
import { wrapped } from "./text.js";
import { TYPE } from "./type.js";

const HEADINGS = {
  progress: ["In progress", "run", STAGES.join(" · ")],
  finished: ["Finished", "done", "tab still open"],
  epics: ["Epics", "fg", ""],
  ready: ["Ready", "done", "priority, then age"],
  waiting: ["Waiting on other items", "muted", ""],
  later: ["Later", "muted", ""],
};
const NARROW = 880; // below this, notes and dots get less room
const [HEADING, BUSY, ONE] = [60, 104, 58]; // how high each kind of row is
const TOP = 12; // the space over the first
const GAP = 18; // between an item's id, its title and what is around them
const [BAR, SHORT, APART] = [140, 100, 24]; // an epic's progress, that of an item in progress, and what is between columns
const LEAST = 260; // what a longer title keeps of an epic's row, before the row gives up a column
const PARENT = 120; // the least of a parent's title that says something

const busy = (e) => e.kind === "row" && (e.key === "progress" || e.key === "finished"); // these rows have two lines
const high = (e) => (e.kind === "heading" ? HEADING : busy(e) ? BUSY : ONE);

export function list(f, board, { x, w, top, bottom }) {
  const { C } = f;
  const narrow = w < NARROW;
  const [left, end] = [x + 32, x + w - 34];
  const all = board.entries();
  if (!all.length) {
    const text = board.filter ? `No items here match “${board.filter}”. Press Esc to clear the filter.` : "Nothing is open. Add an item with bd create.";
    wrapped(text, end - left, ({ s }) => f.measure(s)).forEach(({ s, glue }, i) => f.text(left, top + 44 + i * 42, s, C.muted, { ...TYPE.body, glue }));
    return;
  }

  // ---- scrolling, by whole entries. The rows move by whole cells, so that each keeps its place in its cell and the pictures
  // already sent can be used again.
  const at = [0]; // where each entry starts, and the last one ends
  for (const e of all) at.push(at.at(-1) + high(e));
  const room = bottom - top - TOP;
  const scrolled = (from) => Math.floor(at[from] / ROW) * ROW;
  const fits = (from, n) => at[n + 1] - scrolled(from) <= room;
  let last = 0; // the furthest it can scroll
  while (last < all.length - 1 && !fits(last, all.length - 1)) last++;
  board.listTop = Math.max(0, Math.min(last, board.listTop));
  const selected = all.findIndex((e) => e.kind !== "heading" && (e.kind === "row" ? e.item.id : `more:${e.key}`) === board.selected);
  if (board.reveal && selected >= 0) {
    board.listTop = Math.min(board.listTop, all[selected - 1]?.kind === "heading" ? selected - 1 : selected);
    while (!fits(board.listTop, selected) && board.listTop < selected) board.listTop++;
  }

  const columns = epicColumns(f, board, all, left, end);
  let n = board.listTop;
  for (; n < all.length && fits(board.listTop, n); n++) {
    const e = all[n];
    const h = high(e);
    const y = top + TOP + at[n] - scrolled(board.listTop);
    const on = n === selected;
    if (on) f.box("row", x + 12, y, w - 24, h, Z.row, { fill: C.selected });
    if (e.kind === "heading") heading(f, e, left, end, y + 31, narrow);
    else if (e.kind === "more") f.text(left, y + 29, e.all ? "Show fewer" : `Show ${e.hidden} more`, on ? C.fg : C.muted, TYPE.small);
    else if (busy(e)) busyRow(f, board, e.item, left, end, y, narrow);
    else if (e.key === "epics") epicRow(f, board, e.item, columns, left, y + 29);
    else row(f, board, e, left, end, y + 29, narrow);
    if (e.kind !== "heading") f.hit(x, y, w, h, "open", e.kind === "row" ? e.item.id : `more:${e.key}`).shape = { x: x + 12, y, w: w - 24, h };
  }
  if (last > 0) f.scrollbar(x + w, top, bottom - top, board.listTop / all.length, board.listTop >= last ? 1 : n / all.length);
}

function heading(f, { key, count }, left, end, y, narrow) {
  const [title, color, note] = HEADINGS[key];
  const p = f.text(f.text(left, y, title, f.C[color], TYPE.section) + GAP, y, String(count), f.C.muted, TYPE.small);
  if (note && !(narrow && key === "progress") && end - f.measure(note, TYPE.small) > p + 24) f.right(end, y, note, f.C.muted, TYPE.small);
}

// The title of an item's parent goes after what else its row says, when there is room. An id doesn't have to show it.
function parentOf(board, item) {
  const parent = item.parent === item.id ? null : board.byId.get(item.parent);
  return parent ? parent.title || parent.id : "";
}
function parentTitle(f, board, item, x, y, end, before = "") {
  const parent = parentOf(board, item);
  const text = before + parent;
  if (parent && end - x >= Math.min(PARENT, f.measure(text, TYPE.small))) f.text(x, y, f.fit(text, end - x, TYPE.small), f.C.dim, TYPE.small);
}

// An item someone is working on: its title, then what its agent says, how much under it is closed, and how far it has come.
function busyRow(f, board, item, left, end, y, narrow) {
  const { C } = f;
  const { state } = item;
  const open = item.status !== "closed";
  const gap = narrow ? 35 : 45;
  const dots = end - 9 - gap * 3;
  // What the terminal draws can be half a cell off its line, so a parent's title may need more room over it.
  const cells = f.parts(parentOf(board, item), TYPE.small).some((p) => p.cells);
  const [start, first, second] = [left + 43, y + (cells ? 29 : 32), y + 75];
  f.glyph(left + 13, y + BUSY / 2, state.kind);
  const title = f.text(start, first, f.fit(item.id, (end - start) / 2, TYPE.id), C.fg, TYPE.id) + GAP;
  f.text(title, first, f.fit(item.title, (narrow || !open ? end : dots - 36) - title));
  const said = f.text(start, second, state.text, C[state.kind], TYPE.small);
  const when = ago(state.since, Date.now());
  let p = when ? f.text(said + 12, second, `· ${when}`, C.muted, TYPE.small) : said;
  const to = open ? dots - 36 : end;
  const { closed = 0, total = 0, done, held } = board.families.get(item.id) ?? {};
  const ratio = `${closed}/${total}`;
  const size = f.measure(ratio, TYPE.small);
  if (total && p + APART + size <= to) {
    p += APART;
    if (p + SHORT + 16 + size <= to) {
      f.bar(p, second, SHORT, closed / total);
      p += SHORT + 16;
    }
    p = f.text(p, second, ratio, done && !held ? C.done : C.muted, TYPE.small);
  }
  parentTitle(f, board, item, p + 12, second, to, "· ");
  if (open) f.dots(dots, narrow ? second : y + BUSY / 2, gap, stagesOf(item.work));
}

function row(f, board, { key, item }, left, end, y, narrow) {
  const { C } = f;
  const p = f.text(left, y, `P${item.priority}`, item.priority <= 1 ? C.fg : C.dim, TYPE.id) + GAP;
  const title = f.text(p, y, f.fit(item.id, (end - left) / 2, TYPE.id), C.fg, TYPE.id) + GAP;
  const hint = key === "ready" ? hintOf(item, board.data.settings.labels) : null;
  const note = f.fit(hint ?? aside(key, item, narrow), Math.max(0, end - title - 130), TYPE.small);
  const to = f.right(end, y, note, hint ? C[hint] : C.muted, TYPE.small);
  const stop = to - (note ? 24 : 0);
  parentTitle(f, board, item, f.text(title, y, f.fit(item.title, stop - title), C.text) + GAP, y, stop);
}

// What an epic's row says at its end: what the epic itself needs or waits on, then how its items stand. `short` has only the
// first of these.
function epicWords(f, board, item, short) {
  const family = board.families.get(item.id);
  const hint = board.hint(item);
  const held = family.done && !short ? null : family.held; // else it is in the words
  const rest = [held, short ? null : progressWords(item, family)].filter(Boolean).join(" · ");
  const after = hint && rest ? `· ${rest}` : rest;
  return { hint, after, w: (hint ? f.measure(hint, TYPE.small) : 0) + (hint && rest ? 12 : 0) + f.measure(after, TYPE.small) };
}

// Where the parts of an epic's row are, which is the same in all of them: { bar, ratio, words }. `ratio` is where that ends.
// Without room for them all the counts go first, then the rest of the words, then the bar.
function epicColumns(f, board, entries, left, end) {
  const items = entries.filter((e) => e.kind === "row" && e.key === "epics").map((e) => e.item);
  const widest = (style, text) => Math.max(0, ...items.map((i) => f.measure(text(i, board.families.get(i.id)), style)));
  const id = Math.min((end - left) / 2, widest(TYPE.id, (i) => i.id));
  const ratio = widest(TYPE.small, (_, { closed, total }) => `${closed}/${total}`);
  const [long, brief] = [false, true].map((short) => Math.max(0, ...items.map((i) => epicWords(f, board, i, short).w)));
  const room = end - left - id - GAP - Math.min(LEAST, widest(TYPE.body, (i) => i.title)) - APART - ratio;
  const withBar = room >= BAR + APART;
  const words = [long, brief].find((w) => w && room >= BAR + APART + APART + w) ?? 0;
  const to = words ? end - words - APART : end;
  return { ratio: to, bar: withBar ? to - ratio - APART - BAR : null, words: words ? end - words : null, short: words !== long, title: to - ratio - APART - (withBar ? BAR + APART : 0) };
}

function epicRow(f, board, item, { ratio, bar, words, short, title }, left, y) {
  const { C } = f;
  const family = board.families.get(item.id);
  const { closed, total, done, held } = family;
  const color = done && !held ? C.done : C.muted;
  const p = f.text(left, y, f.fit(item.id, (title - left) / 2, TYPE.id), C.fg, TYPE.id) + GAP;
  parentTitle(f, board, item, f.text(p, y, f.fit(item.title, title - p), C.text) + GAP, y, title);
  if (bar !== null) f.bar(bar, y, BAR, total ? closed / total : Number(done));
  f.right(ratio, y, `${closed}/${total}`, color, TYPE.small);
  if (words === null) return;
  const { hint, after } = epicWords(f, board, item, short);
  f.text(hint ? f.text(words, y, hint, C[hint], TYPE.small) + 12 : words, y, after, color, TYPE.small);
}

// What a row says at its end when it has no hint.
function aside(key, item, narrow) {
  if (key === "waiting") {
    return `${narrow ? "" : "waiting on "}${waitsOn(item.waits)}`;
  }
  if (key === "later" && item.status !== "open") return item.status.replaceAll("_", " ");
  return item.type === "task" ? "" : item.type;
}
