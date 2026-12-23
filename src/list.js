// The list: a chart of open and closed items, then each section and its rows.
import { ago, burnup, dayName, hintOf, stagesOf, STAGES } from "./model.js";
import { cut, width, wrap } from "./text.js";

const HEADINGS = {
  progress: ["In progress", "run", STAGES.join(" · ")],
  finished: ["Finished", "done", "tab still open"],
  ready: ["Ready", "done", "priority, then age"],
  waiting: ["Waiting on other items", "muted", ""],
  later: ["Later", "muted", ""],
};
const NARROW = 56; // below this, notes and dots get less room
const CHART_ROWS = 6;

const busy = (e) => e?.kind === "row" && (e.key === "progress" || e.key === "finished"); // these rows have two lines

export function list(f, board, { x, w, top, bottom }) {
  const { C } = f;
  const narrow = w < NARROW;
  const left = x + 2;
  const end = x + w - 2;
  let y = top;
  if (!narrow && bottom - top >= 34 && !board.filter && chart(f, board, x, w, y)) y += CHART_ROWS;
  y += f.pad;

  // How much space rows get depends on the pane's height: rows of one line, with space around the busy ones, or around all.
  const roomy = f.H >= 46;
  const airy = f.H >= 30;
  const all = board.entries();
  const lineAfter = (n) => roomy || (airy && busy(all[n + 1])); // a heading has its blank line after it, else before it
  const high = (n) => {
    if (busy(all[n])) return airy ? 3 : 2;
    if (all[n].kind !== "heading") return roomy ? 2 : 1;
    if (lineAfter(n)) return 2;
    return n === 0 || (airy && busy(all[n - 1])) ? 1 : 2; // there is already a blank line over it
  };
  const room = bottom - y;
  if (!all.length) {
    const text = board.filter ? `No items here match “${board.filter}”. Press Esc to clear the filter.` : "Nothing is open. Add an item with bd create.";
    wrap(text, w - 4).forEach((s, i) => f.text(left, y + 1 + i, s, C.muted));
    return;
  }

  // ---- scrolling, by whole entries
  const fits = (from) => {
    let n = from;
    for (let used = 0; n < all.length && used + high(n) <= room; n++) used += high(n);
    return n;
  };
  let last = all.length; // the furthest it can scroll
  for (let used = 0; last > 0 && used + high(last - 1) <= room; last--) used += high(last - 1);
  board.listTop = Math.max(0, Math.min(last, board.listTop));
  const selected = all.findIndex((e) => e.kind !== "heading" && (e.kind === "row" ? e.item.id : `more:${e.key}`) === board.selected);
  if (board.reveal && selected >= 0) {
    const first = all[selected - 1]?.kind === "heading" ? selected - 1 : selected;
    board.listTop = Math.min(board.listTop, first);
    while (selected >= fits(board.listTop) && board.listTop < selected) board.listTop++;
  }

  const stop = fits(board.listTop);
  for (let n = board.listTop; n < stop; n++) {
    const e = all[n];
    const h = high(n);
    const on = n === selected;
    const lines = busy(e) ? 2 : 1;
    const [above, size] = busy(e) && airy ? [0.45, 2.9] : roomy ? [0.35, 1.7] : [0, lines];
    const shape = { x: x + 1, y: y - above, w: w - 2, h: size };
    if (on) f.box("row", shape.x, shape.y, shape.w, shape.h, -3, { fill: C.selected });
    if (e.kind === "heading") heading(f, e, left, end, lineAfter(n) ? y : y + h - 1, narrow);
    else if (e.kind === "more") f.text(left, y, e.all ? "Show fewer" : `Show ${e.hidden} more`, on ? C.fg : C.muted);
    else if (busy(e)) busyRow(f, e.item, left, end, y, narrow);
    else row(f, board, e, left, end, y, { narrow, roomy });
    if (e.kind === "more") f.hit(x, y, w, h, "open", `more:${e.key}`).shape = shape;
    if (e.kind === "row") f.hit(x, y, w, busy(e) ? 2 : h, "open", e.item.id).shape = shape;
    y += h;
  }
  if (last > 0) f.scrollbar(x + w - 1, bottom - room, room, board.listTop / all.length, stop / all.length);
}

function heading(f, { key, count }, left, end, y, narrow) {
  const [title, color, note] = HEADINGS[key];
  const p = f.text(f.text(left, y, title, f.C[color], { bold: true }) + 2, y, String(count), f.C.muted);
  if (note && !(narrow && key === "progress") && end - width(note) > p + 2) f.right(end, y, note, f.C.dim);
}

// An item someone is working on: its title, then what its agent says and how far it has come.
function busyRow(f, item, left, end, y, narrow) {
  const { C } = f;
  const { state } = item;
  const open = item.status !== "closed";
  const gap = narrow ? 2 : 4;
  const dots = end - gap * 3 - 1;
  f.glyph(left, y, state.kind);
  const title = f.text(left + 3, y, cut(item.id, end - left - 12), C.muted) + 2;
  f.text(title, y, cut(item.title, (narrow || !open ? end : dots - 2) - title));
  const said = f.text(left + 3, y + 1, state.text, C[state.kind]);
  const when = ago(state.since, Date.now());
  if (when) f.text(said + 1, y + 1, `· ${when}`, C.muted);
  if (open) f.dots(dots, narrow ? y + 1 : y + 0.5, gap, stagesOf(item.work));
}

function row(f, board, { key, item }, left, end, y, { narrow, roomy }) {
  const { C } = f;
  const p = f.text(left, y, `P${item.priority}`, item.priority <= 1 ? C.fg : C.dim) + 2;
  const title = f.text(p, y, cut(item.id, Math.floor((end - left) / 2)), C.muted) + 2;
  const hint = key === "ready" ? hintOf(item, board.data.settings.labels) : null;
  let to;
  if (hint && roomy) f.chip((to = end - width(hint) - 2), y, hint, C[hint]);
  else to = f.right(end, y, cut(hint ?? aside(key, item, narrow), Math.max(0, end - title - 8)), hint ? C[hint] : C.muted);
  f.text(title, y, cut(item.title, to - 2 - title));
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

// Items created and closed so far, per day. False when there is no history to draw.
function chart(f, board, x, w, y) {
  const { C, u } = f;
  const days = burnup(board.data.items, Date.now());
  if (days.length < 2) return false;
  const last = days.at(-1);
  const labels = [`${last.created} created`, `${last.closed} closed`];
  const left = x + 2;
  const wide = w - 5 - Math.max(...labels.map(width));
  const key = [days.map((d) => `${d.created}/${d.closed}`), C.fg, C.muted, C.done].join();
  f.picture("chart", left, y + 1, wide, 3, -2, key, (q, X, Y) => {
    const [x0, x1, base, high] = [X(left), X(left + wide) - 3 * u, Y(y + 4) - 3 * u, Y(y + 1) + 6 * u];
    const line = (name) => days.map((d, i) => [x0 + ((x1 - x0) * i) / (days.length - 1), base - ((base - high) * d[name]) / Math.max(1, last.created)]);
    q.area(line("closed"), base, C.fg, 0.07);
    q.line(line("created"), 1.9 * u, C.muted);
    q.line(line("closed"), 2.6 * u, C.done);
  });
  f.text(left + wide + 1, y + 1, labels[0], C.muted);
  f.text(left + wide + 1, y + 3 - Math.min(1, Math.round((2 * last.closed) / Math.max(1, last.created))), labels[1], C.done);
  f.text(left, y + 4, dayName(days[0].day), C.dim);
  f.right(left + wide, y + 4, "today", C.dim);
  f.across(x, y + 5, w, "bottom");
  return true;
}
