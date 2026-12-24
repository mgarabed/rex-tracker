// The list: each section and its rows.
import { ROW, Z } from "./frame.js";
import { ago, hintOf, stagesOf, STAGES } from "./model.js";
import { wrapped } from "./text.js";
import { TYPE } from "./type.js";

const HEADINGS = {
  progress: ["In progress", "run", STAGES.join(" · ")],
  finished: ["Finished", "done", "tab still open"],
  ready: ["Ready", "done", "priority, then age"],
  waiting: ["Waiting on other items", "muted", ""],
  later: ["Later", "muted", ""],
};
const NARROW = 880; // below this, notes and dots get less room
const [HEADING, BUSY, ONE] = [60, 104, 58]; // how high each kind of row is
const TOP = 12; // the space over the first
const GAP = 18; // between an item's id, its title and what is around them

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

  let n = board.listTop;
  for (; n < all.length && fits(board.listTop, n); n++) {
    const e = all[n];
    const h = high(e);
    const y = top + TOP + at[n] - scrolled(board.listTop);
    const on = n === selected;
    if (on) f.box("row", x + 12, y, w - 24, h, Z.row, { fill: C.selected });
    if (e.kind === "heading") heading(f, e, left, end, y + 31, narrow);
    else if (e.kind === "more") f.text(left, y + 29, e.all ? "Show fewer" : `Show ${e.hidden} more`, on ? C.fg : C.muted, TYPE.small);
    else if (busy(e)) busyRow(f, e.item, left, end, y, narrow);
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

// An item someone is working on: its title, then what its agent says and how far it has come.
function busyRow(f, item, left, end, y, narrow) {
  const { C } = f;
  const { state } = item;
  const open = item.status !== "closed";
  const gap = narrow ? 35 : 45;
  const dots = end - 9 - gap * 3;
  const [start, first, second] = [left + 43, y + 32, y + 75];
  f.glyph(left + 13, y + BUSY / 2, state.kind);
  const title = f.text(start, first, f.fit(item.id, (end - start) / 2, TYPE.id), C.fg, TYPE.id) + GAP;
  f.text(title, first, f.fit(item.title, (narrow || !open ? end : dots - 36) - title));
  const said = f.text(start, second, state.text, C[state.kind], TYPE.small);
  const when = ago(state.since, Date.now());
  if (when) f.text(said + 12, second, `· ${when}`, C.muted, TYPE.small);
  if (open) f.dots(dots, narrow ? second : y + BUSY / 2, gap, stagesOf(item.work));
}

function row(f, board, { key, item }, left, end, y, narrow) {
  const { C } = f;
  const p = f.text(left, y, `P${item.priority}`, item.priority <= 1 ? C.fg : C.dim, TYPE.id) + GAP;
  const title = f.text(p, y, f.fit(item.id, (end - left) / 2, TYPE.id), C.fg, TYPE.id) + GAP;
  const hint = key === "ready" ? hintOf(item, board.data.settings.labels) : null;
  const note = f.fit(hint ?? aside(key, item, narrow), Math.max(0, end - title - 130), TYPE.small);
  const to = f.right(end, y, note, hint ? C[hint] : C.muted, TYPE.small);
  f.text(title, y, f.fit(item.title, to - (note ? 24 : 0) - title), C.text);
}

// What a row says at its end when it has no hint.
function aside(key, item, narrow) {
  if (key === "waiting") {
    const { waits } = item;
    return `${narrow ? "" : "waiting on "}${waits.length === 1 ? waits[0] : waits.length ? `${waits.length} items` : "something else"}`;
  }
  if (key === "later" && item.status !== "open") return item.status.replaceAll("_", " ");
  return item.type === "task" ? "" : item.type;
}
