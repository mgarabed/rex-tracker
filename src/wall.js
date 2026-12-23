// The wall: the live screen of every item in progress.
import { ago } from "./model.js";
import { cut, width, wrap } from "./text.js";

const TILE = 50; // the narrowest a tile gets when there is room for two
const AROUND = 8; // rows of a tile that aren't its screen

export function wall(f, board, { x, w, top, bottom }) {
  const { C } = f;
  const items = board.sections.progress;
  if (!items.length) {
    wrap("Nothing is in progress. Build an item and its screen appears here.", w - 4).forEach((s, i) => f.text(x + 2, top + 1 + i, s, C.muted));
    return;
  }
  const most = Math.max(1, Math.min(4, Math.floor((w - 2) / TILE)));
  const across = most > 2 && items.length % most === 1 ? most - 1 : most; // no tile alone on the last row
  const tile = Math.floor((w - 4 - 2 * (across - 1)) / across);
  const rows = Math.ceil(items.length / across);
  const room = bottom - top;
  const lines = Math.max(1, Math.min(12, Math.floor(room / Math.min(rows, Math.max(1, Math.floor(room / 14)))) - AROUND));
  const high = lines + AROUND;
  const shown = Math.max(1, Math.floor(room / high));

  const at = Math.floor(Math.max(0, items.findIndex((i) => i.id === board.selected)) / across);
  if (board.reveal) board.wallTop = Math.max(at - shown + 1, Math.min(at, board.wallTop));
  board.wallTop = Math.max(0, Math.min(rows - shown, board.wallTop));

  items.forEach((item, n) => {
    const r = Math.floor(n / across) - board.wallTop;
    if (r < 0 || r >= shown) return;
    const left = x + 2 + (n % across) * (tile + 2);
    const right = left + tile - 2;
    const y = top + r * high;
    const { state } = item;
    const pane = item.work?.pane;
    const on = item.id === board.selected;
    const urgent = state.kind === "you" || state.kind === "fail";
    f.box("tile", left, y + 0.5, tile, high - 1.5, -5, { edge: on ? C.accent : urgent ? C[state.kind] : C.line, stroke: on ? 2.6 : 1.6, radius: 11 });
    f.hit(left, y, tile, high - 1, "open", item.id).shape = { x: left, y: y + 0.5, w: tile, h: high - 1.5, radius: 11 };
    f.glyph(left + 2, y + 1, state.kind);
    const title = f.text(left + 5, y + 1, cut(item.id, tile - 8), C.muted) + 2;
    f.text(title, y + 1, cut(item.title, right - title));

    f.box("screen", left + 2, y + 2.5, tile - 4, lines + 1, -4, { fill: C.inset, radius: 7 });
    f.area(left, y, tile, high - 1);
    f.area(left + 2, y + 3, tile - 4, lines);
    const said = pane ? board.data.screens.get(pane.pane) : ["No tab is open for this item."];
    const screen = (said === undefined ? ["Reading…"] : said ?? ["This terminal can't be read."]).slice(-lines);
    screen.forEach((s, i) => f.text(left + 4, y + 3 + lines - screen.length + i, cut(s, tile - 8), C.text));

    const foot = y + lines + 5;
    const word = f.text(left + 2, foot, state.text, C[state.kind], { bold: true });
    let end = right;
    const button = (text, what, solid) => {
      const wide = width(text) + 4;
      if (end - wide < word + 2) return;
      f.button(end - wide, foot, text, what, solid);
      end -= wide + 1;
    };
    button("Details", ["open", item.id]);
    if (pane) button("Go to tab", ["do", ["go", item.id]], state.kind === "you");
    const when = ago(state.since, Date.now());
    if (when && word + 2 + width(when) < end) f.text(word + 1, foot, when, C.muted);
  });
  if (rows > shown) f.scrollbar(x + w - 1, top, room, board.wallTop / rows, (board.wallTop + shown) / rows);
}
