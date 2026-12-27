// The wall: the live screen of every item in progress, then of the finished ones whose tab is still open. The screens are in
// the terminal's own font, on its own cells, so everything around them is placed to suit.
import { BUTTON, ROW, Z } from "./frame.js";
import { ago } from "./model.js";
import { cut, wrapped } from "./text.js";
import { TYPE } from "./type.js";

const TILE = 760; // the narrowest a tile gets when there is room for two
const GAP = 24; // between tiles, and around them
const PAD = 24; // inside one
const OVER = 96; // from a tile's top to its screen's first row
const AROUND = 7; // rows of a tile, and the gap under it, that aren't its screen

export function wall(f, board, { x, w, top, bottom }) {
  const { C } = f;
  const items = board.tiles();
  if (!items.length) {
    const lines = wrapped("Nothing is in progress. Build an item and its screen appears here.", w - 64, ({ s }) => f.measure(s));
    lines.forEach(({ s, glue }, i) => f.text(x + 32, top + 44 + i * 42, s, C.muted, { ...TYPE.body, glue }));
    return;
  }
  const most = Math.max(1, Math.min(4, Math.floor((w - GAP) / TILE)));
  // Finished tiles take no room from the others: those in progress decide the size, and the rest can be scrolled to.
  const sizing = board.sections.progress.length || items.length;
  const across = most > 2 && sizing % most === 1 ? most - 1 : most; // none of those alone on their last row
  const tile = Math.floor((w - 2 * GAP - GAP * (across - 1)) / across);
  const rows = Math.ceil(items.length / across);
  const first = Math.ceil((top + 16 + OVER) / ROW) * ROW - OVER; // so that the screens start on a cell
  const room = Math.floor((bottom - first) / ROW);
  const lines = Math.max(1, Math.min(12, Math.floor(room / Math.min(Math.ceil(sizing / across), Math.max(1, Math.floor(room / 14)))) - AROUND));
  const high = lines + AROUND;
  const shown = Math.max(1, Math.floor(room / high));

  const at = Math.floor(Math.max(0, items.findIndex((i) => i.id === board.selected)) / across);
  if (board.reveal) board.wallTop = Math.max(at - shown + 1, Math.min(at, board.wallTop));
  board.wallTop = Math.max(0, Math.min(rows - shown, board.wallTop));

  items.forEach((item, n) => {
    const r = Math.floor(n / across) - board.wallTop;
    if (r < 0 || r >= shown) return;
    const left = x + GAP + (n % across) * (tile + GAP);
    const [start, right] = [left + PAD, left + tile - PAD];
    const y = first + r * high * ROW;
    const h = high * ROW - GAP;
    const { state } = item;
    const pane = item.work?.pane;
    const on = item.id === board.selected;
    const urgent = state.kind === "you" || state.kind === "fail";
    f.box("tile", left, y, tile, h, Z.outer, { edge: on ? C.accent : urgent ? C[state.kind] : C.line, stroke: on ? 4 : 2, radius: 20 });
    Object.assign(f.hit(left, y, tile, h, "open", item.id).shape, { radius: 20 });
    f.area(left, y, tile, h);
    const head = y + 42;
    f.glyph(start + 13, head, state.kind);
    const title = f.text(start + 43, head, f.fit(item.id, (right - start) / 2, TYPE.id), C.fg, TYPE.id) + 18;
    f.text(title, head, f.fit(item.title, right - title));

    const inside = { x: start, y: y + OVER - 16, w: right - start, h: lines * ROW + 32 };
    f.box("screen", inside.x, inside.y, inside.w, inside.h, Z.inner, { fill: C.inset, radius: 12 });
    f.area(inside.x, inside.y, inside.w, inside.h);
    const [col, row] = [Math.ceil((start + 18) / f.cell), Math.round((y + OVER) / ROW)];
    const cells = Math.floor((right - 18) / f.cell) - col;
    const said = pane ? board.data.screens.get(pane.pane) : ["No tab is open for this item."];
    const screen = (said === undefined ? ["Reading…"] : said ?? ["This terminal can't be read."]).slice(-lines);
    screen.forEach((s, i) => f.print(col, row + lines - screen.length + i, cut(s, cells), C.text));

    const foot = y + h - PAD - BUTTON;
    const middle = foot + BUTTON / 2;
    const word = f.text(start, middle, state.text, C[state.kind], TYPE.label);
    let end = right;
    const button = (text, what, solid) => {
      const wide = f.buttonWidth(text, solid);
      if (end - wide < word + 24) return;
      f.button(end - wide, foot, text, what, solid);
      end -= wide + 16;
    };
    button("Details", ["open", item.id]);
    if (pane) button("Go to tab", ["do", ["go", item.id]], state.kind === "you");
    const when = ago(state.since, Date.now());
    if (when && word + 12 + f.measure(when, TYPE.small) < end) f.text(word + 12, middle, when, C.muted, TYPE.small);
  });
  if (rows > shown) f.scrollbar(x + w, top, bottom - top, board.wallTop / rows, (board.wallTop + shown) / rows);
}
