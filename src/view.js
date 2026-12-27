// Draws the whole board: the top line, the view, and the keys at the bottom.
import { Frame, Z } from "./frame.js";
import { VIEWS } from "./board.js";
import { detail } from "./detail.js";
import { list } from "./list.js";
import { map } from "./map.js";
import { wall } from "./wall.js";
import { glyphs, wrap, wrapped } from "./text.js";
import { TYPE } from "./type.js";

const MARGIN = 32;
const [TOP, BOTTOM] = [92, 62]; // how high the top line and the keys are
const LIST_MAX = 1344; // a list wider than this has its notes too far from its titles
export const SMALLEST = { W: 40, H: 16 }; // cells

// `look.over` says what is under the pointer in a frame, because the bottom line shows where a link goes.
export function draw(board, W, H, look) {
  const f = new Frame(W, H, look);
  const { C } = f;
  board.W = W;
  board.H = H;
  board.split = null;
  if (W < SMALLEST.W || H < SMALLEST.H) {
    wrap("This pane is too small for the board.", W).slice(0, H).forEach((s, y) => f.print(0, y, s, C.muted));
    return f;
  }
  header(f, board);
  content(f, board);
  footer(f, board, look.over?.(f));
  return f;
}

function content(f, board) {
  const { C } = f;
  const { data } = board;
  const { w } = f;
  const bottom = f.h - BOTTOM;
  let top = TOP;
  f.area(0, 0, w, top);
  f.area(0, top, w, bottom - top);
  f.area(0, bottom, w, BOTTOM);
  const room = w - 2 * MARGIN;
  if (!data.loaded) {
    const text = data.problem?.text ?? "Reading items…";
    const lines = wrapped(text, room, ({ s }) => f.measure(s));
    lines.forEach(({ s, glue }, i) => f.text(MARGIN, top + 44 + i * 42, s, data.problem ? C.fg : C.muted, { ...TYPE.body, glue }));
    if (data.problem && data.project) f.text(MARGIN, top + 58 + lines.length * 42, f.fit(data.project.main, room, TYPE.small), C.muted, TYPE.small);
    return;
  }
  // The last good items stay on screen when a later read fails.
  if (data.problem) {
    f.text(MARGIN, top + 29, f.fit(`Not up to date. ${data.problem.text}`, room, TYPE.small), C.fail, TYPE.small);
    top += 58;
    f.across(0, top - f.hair, w);
  }

  const whole = { x: 0, w, top, bottom };
  const beside = (left) => {
    const x = left + f.hair;
    f.down(left, top, bottom - top);
    f.area(0, top, left, bottom - top);
    f.area(x, top, w - x, bottom - top);
    board.split = Math.floor(left / f.cell);
    return { x, w: w - x, top, bottom };
  };
  if (board.covered) detail(f, board, { ...whole, back: board.panel ? null : "‹ Board" });
  else if (board.view === "wall") wall(f, board, whole);
  else if (board.view === "map") {
    if (!board.item || !(board.reading || board.panel)) map(f, board, whole);
    else {
      const left = Math.round(w * 0.56);
      map(f, board, { ...whole, w: left });
      detail(f, board, { ...beside(left), back: board.panel ? null : "× Close" });
    }
  } else if (!board.wide) list(f, board, whole);
  else {
    const left = Math.min(LIST_MAX, Math.round(w * 0.5));
    list(f, board, { ...whole, w: left });
    const page = beside(left);
    if (board.item && (board.stops().length || board.reading)) detail(f, board, { ...page, back: null });
  }
}

const MIDDLE = 46; // of the top line

function header(f, board) {
  const { C, w } = f;
  const { data } = board;
  const wide = VIEWS.map(([, label]) => f.measure(label, TYPE.bar) + 44);
  const all = wide.reduce((a, b) => a + b, 0) + 8;
  const tabs = w - MARGIN - all;
  f.box("tabs", tabs, 18, all, 56, Z.inner, { fill: C.inset, radius: 16 });
  let x = tabs + 4;
  VIEWS.forEach(([view, label], n) => {
    const on = view === board.view;
    if (on) f.box("tab", x, 22, wide[n], 48, Z.row, { fill: C.tab, radius: 12 });
    f.text(x + 22, MIDDLE, label, on ? C.fg : C.muted, TYPE.bar);
    f.hit(x, 0, wide[n], TOP, "view", view).shape = { x, y: 22, w: wide[n], h: 48, radius: 12 };
    x += wide[n];
  });
  f.across(0, TOP - f.hair, w);

  // The filter's field, or in a narrow pane only what is being typed, in place of the name.
  const end = tabs - 24;
  const filters = board.view === "list" && !board.covered && data.loaded;
  const name = f.fit(data.project?.name || "Beads", end - MARGIN, TYPE.name);
  const closed = data.items.filter((i) => i.status === "closed").length;
  const counts = data.loaded ? `${data.items.length - closed} open · ${closed} closed` : "";
  let used = MARGIN + f.measure(name, TYPE.name);
  const counted = used + 22 + f.measure(counts, TYPE.bar);
  const fits = counted <= end;
  if (fits) used = counted;
  const room = Math.min(440, end - used - 24);
  if (filters && room < 260 && (board.typing || board.filter)) return field(f, board, MARGIN, end - MARGIN);
  const p = f.text(MARGIN, MIDDLE, name, C.fg, TYPE.name);
  if (fits) f.text(p + 22, MIDDLE, counts, C.muted, TYPE.bar);
  if (filters && room >= 260) field(f, board, end - room, room);
}

function field(f, board, x, w) {
  const { C } = f;
  f.box("field", x, 20, w, 52, Z.line, { edge: board.typing ? C.accent : C.input, radius: 12 });
  const room = w - 48;
  const all = glyphs(board.filter).map(([g]) => g);
  while (all.length && f.measure(all.join(""), TYPE.bar) > room) all.shift(); // the end is what is being typed
  const p = all.length ? f.text(x + 20, MIDDLE, all.join(""), C.fg, TYPE.bar) : x + 20;
  if (board.typing) f.box("caret", p + 2, 32, f.hair, 28, Z.mark, { fill: C.accent, radius: 0 });
  else if (!board.filter) f.text(p, MIDDLE, f.fit("Filter by id or title", room, TYPE.bar), C.muted, TYPE.bar);
  f.hit(x, 0, w, TOP, "filter").shape = { x, y: 20, w, h: 52, radius: 12 };
}

function footer(f, board, over) {
  const { C } = f;
  const top = f.h - BOTTOM;
  const y = top + 32;
  const end = f.w - MARGIN;
  f.across(0, top, f.w);
  if (board.note) return void f.text(MARGIN, y, f.fit(board.note.text, end - MARGIN, TYPE.small), board.note.bad ? C.fail : C.done, TYPE.small);
  if (over?.[0] === "link") return void f.text(MARGIN, y, f.fit(over[1], end - MARGIN, TYPE.small), C.muted, TYPE.small);
  let x = MARGIN;
  for (const [key, does] of keys(board)) {
    if (x + f.measure(key, TYPE.tiny) + 10 + f.measure(does, TYPE.tiny) > end) break;
    x = f.text(f.text(x, y, key, C.muted, TYPE.tiny) + 10, y, does, C.dim, TYPE.tiny) + 30;
  }
}

// The keys that do something right now, the most useful first: a narrow pane has room for four or so.
function keys(board) {
  const { view, panel } = board;
  if (panel?.starting) return [];
  if (panel) return [["↵", panel.kind === "confirm" ? "build" : "copy"], ["esc", "cancel"], ["space", "scroll"]];
  if (board.typing) return [["type", "to filter"], ["↑↓", "move"], ["↵", "open"], ["esc", "clear"]];
  if (!board.data.loaded) return [["q", "quit"]];
  const reachable = board.item && (board.reading || board.stops().includes(board.item.id));
  const act = [];
  if (reachable && board.can("go")) act.push(["g", "go to tab"]);
  if (reachable && board.can("build")) act.push(["b", "build"]);
  if (board.covered) return [["esc", "back"], ...act, ["space", "scroll"], ["↑↓", "next item"]];
  const beside = view === "list" && board.wide;
  return [
    ["↑↓", "move"], ...(view === "map" ? [["←→", "columns"]] : []), ...(beside ? [] : [["↵", "open"]]), ...act,
    ...(view === "list" ? [["/", "filter"]] : []), ...(view === "map" ? [["f", "fold"]] : []),
    ...(board.reading && !beside ? [["esc", "close"]] : []), ...(beside || board.reading ? [["space", "scroll"]] : []),
    ["1 2 3", "views"], ["q", "quit"],
  ];
}
