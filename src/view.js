// Draws the whole board: the top line, the view, and the keys at the bottom.
import { Frame } from "./frame.js";
import { VIEWS } from "./board.js";
import { detail } from "./detail.js";
import { list } from "./list.js";
import { map } from "./map.js";
import { wall } from "./wall.js";
import { cut, glyphs, width, wrap, wrapped } from "./text.js";

const MARGIN = 2;
export const SMALLEST = { W: 40, H: 16 };

export function draw(board, W, H, look) {
  const f = new Frame(W, H, look);
  const { C } = f;
  board.W = W;
  board.H = H;
  board.split = null;
  if (W < SMALLEST.W || H < SMALLEST.H) {
    wrap("This pane is too small for the board.", W).slice(0, H).forEach((s, y) => f.text(0, y, s, C.muted));
    return f;
  }
  header(f, board);
  footer(f, board);
  const { data } = board;
  const bottom = H - 3;
  let top = 3;
  f.area(0, 0, W, top);
  f.area(0, top, W, bottom - top);
  f.area(0, bottom, W, 3);
  if (!data.loaded) {
    const text = data.problem?.text ?? "Reading items…";
    const lines = wrapped(text, W - 2 * MARGIN);
    lines.forEach(({ s, glue }, i) => f.text(MARGIN, top + 1 + i, s, data.problem ? C.fg : C.muted, { glue }));
    if (data.problem && data.project) f.text(MARGIN, top + 2 + lines.length, cut(data.project.main, W - 2 * MARGIN), C.dim);
    return f;
  }
  // The last good items stay on screen when a later read fails.
  if (data.problem) {
    f.text(MARGIN, top + f.pad, cut(`Not up to date. ${data.problem.text}`, W - 2 * MARGIN), C.fail);
    f.across(0, top + f.pad + 1, W);
    top += f.pad + 2;
  }

  const whole = { x: 0, w: W, top, bottom };
  const beside = (left) => {
    f.down(left, top, bottom - top);
    f.area(0, top, left, bottom - top);
    f.area(left + 1, top, W - left - 1, bottom - top);
    board.split = left + 1;
    return { x: left + 1, w: W - left - 1, top, bottom };
  };
  if (board.covered) detail(f, board, { ...whole, back: board.panel ? null : "‹ Board" });
  else if (board.view === "wall") wall(f, board, whole);
  else if (board.view === "map") {
    if (!board.item || !(board.reading || board.panel)) map(f, board, whole);
    else {
      const left = Math.round(W * 0.56);
      map(f, board, { ...whole, w: left });
      detail(f, board, { ...beside(left), back: board.panel ? null : "✕ Close" });
    }
  } else if (!board.wide) list(f, board, whole);
  else {
    const left = Math.min(84, Math.round(W * 0.5));
    list(f, board, { ...whole, w: left });
    const page = beside(left);
    if (board.item && (board.stops().length || board.reading)) detail(f, board, { ...page, back: null });
  }
  return f;
}

function header(f, board) {
  const { C, W } = f;
  const { data } = board;
  const wide = VIEWS.reduce((sum, [, label]) => sum + width(label) + 4, 0);
  const tabs = W - MARGIN - wide;
  f.box("tabs", tabs, 0.75, wide, 1.5, -3, { fill: C.inset, radius: 10 });
  let x = tabs;
  for (const [view, label] of VIEWS) {
    const w = width(label) + 4;
    const on = view === board.view;
    if (on) f.box("tab", x, 0.85, w, 1.3, -2, { fill: C.tab });
    f.text(x + 2, 1, label, on ? C.fg : C.muted);
    f.hit(x, 0, w, 3, "view", view).shape = { x, y: 0.85, w, h: 1.3 };
    x += w;
  }
  f.across(0, 2, W, "bottom");

  const end = tabs - 2;
  const closed = data.items.filter((i) => i.status === "closed").length;
  const counts = `${data.items.length - closed} open · ${closed} closed`;
  let p = f.text(MARGIN, 1, cut(data.project?.name || "Beads", end - MARGIN), C.fg, { bold: true });
  if (data.loaded && p + 2 + width(counts) <= end) p = f.text(p + 2, 1, counts, C.muted);
  if (board.view !== "list" || board.covered || !data.loaded) return;
  // The filter's field, or in a narrow pane only what is being typed, in place of the counts.
  const room = Math.min(30, end - p - 2);
  if (room >= 16) return field(f, board, end - room, room);
  if (!board.typing && !board.filter) return;
  f.texts = f.texts.filter((t) => t.y !== 1 || t.x >= tabs);
  field(f, board, MARGIN, end - MARGIN);
}

function field(f, board, x, w) {
  const { C } = f;
  f.box("field", x, 0.75, w, 1.5, -2, { edge: board.typing ? C.accent : C.input });
  const room = w - 5;
  const all = glyphs(board.filter);
  while (all.reduce((sum, [, n]) => sum + n, 0) > room) all.shift(); // the end is what is being typed
  const p = f.text(x + 2, 1, all.map(([g]) => g).join("") || (board.typing ? "" : cut("/ to filter", room)), board.filter ? C.fg : C.dim);
  if (board.typing) f.text(p, 1, "▏", C.accent);
  f.hit(x, 0, w, 3, "filter").shape = { x, y: 0.75, w, h: 1.5 };
}

function footer(f, board) {
  const { C, W, H } = f;
  const y = H - 2;
  f.across(0, y - 1, W, "top");
  if (board.note) return void f.text(MARGIN, y, cut(board.note.text, W - 2 * MARGIN), board.note.bad ? C.fail : C.done);
  let x = MARGIN;
  for (const [key, does] of keys(board)) {
    if (x + width(key) + 1 + width(does) > W - MARGIN) break;
    x = f.text(f.text(x, y, key, C.fg) + 1, y, does, C.dim) + 3;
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
