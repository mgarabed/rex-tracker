// Turns what a terminal sends into events: { key }, { paste }, { wheel, x, y }, { focus }, { image, ok },
// { color, value }, { cell }, { pixels }. The wheel aside, the mouse gives { mouse: "move" | "press" | "drag" | "release", x, y },
// in cells. Input arrives in pieces of any size, so an unfinished one is kept for the next.
//
// Rex also reports the mouse while it is outside the pane that has the focus, at the nearest place inside. In cells that is
// the same as being on the edge. In pixels it is always the very first or last one, so those are taken to be `outside`.

const KEYS = {
  "\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left", "\x1bOA": "up", "\x1bOB": "down", "\x1bOC": "right", "\x1bOD": "left",
  "\x1b[5~": "pageup", "\x1b[6~": "pagedown", "\r": "enter", "\n": "enter", "\t": "tab", " ": "space", "\x7f": "backspace", "\b": "backspace",
  "\x1b": "esc", "\x03": "interrupt",
};
const COLORS = { 11: "bg", 10: "fg", "4;1": "red", "4;2": "green", "4;3": "yellow", "4;4": "blue", "4;6": "cyan" };
const TOKEN = /\x1b\[200~([\s\S]*?)\x1b\[201~|\x1b[_\]P][\s\S]*?(?:\x07|\x1b\\)|\x1b\[<[-\d;]*[Mm]|\x1b\[(?!200~)[0-?]*[ -/]*[@-~]|\x1bO[A-Z]|\x1b[^[\]_PO\x1b]|\x1b(?=\x1b)|\x1b$|[^\x1b]/guy;
const LONGEST = 1 << 20; // an unfinished piece longer than this is noise

export const ASK_COLORS = Object.keys(COLORS).map((n) => `\x1b]${n};?\x1b\\`).join("");
export const ASK_CELL = "\x1b[16t";
export const ASK_PIXELS = "\x1b[?1016$p"; // whether it can give the mouse in pixels

export class Input {
  held = "";
  grid = null; // { cw, ch, W, H } once the mouse comes in pixels: a cell's size, and how many there are

  feed(data) {
    this.held += data;
    const out = [];
    TOKEN.lastIndex = 0;
    let end = 0;
    for (let m; (m = TOKEN.exec(this.held)); end = TOKEN.lastIndex) {
      const event = m[1] !== undefined ? { paste: m[1] } : read(m[0], this.grid);
      // A lone escape at the end may be the start of something longer. `flush` decides.
      if (m[0] === "\x1b" && TOKEN.lastIndex === this.held.length) break;
      if (event) out.push(event);
    }
    this.held = this.held.slice(end);
    if (this.held.length > LONGEST) this.held = "";
    return out;
  }

  // Called when nothing more came for a moment. A lone escape was the key. An escape and one character was that key with
  // Alt, which does nothing here, and must not make everything after it wait for an end.
  flush() {
    const lone = this.held === "\x1b";
    if (lone || /^\x1b[[\]_PO]$/.test(this.held)) this.held = "";
    return lone ? [{ key: "esc" }] : [];
  }
}

// Where the mouse is, from the terminal's numbers. Cells count from 1, and pixels from 0.
function spot(x, y, grid) {
  if (!grid) return { x: x - 1, y: y - 1 };
  const { cw, ch, W, H } = grid;
  const at = { x: Math.max(0, Math.min(W - 1, Math.floor(x / cw))), y: Math.max(0, Math.min(H - 1, Math.floor(y / ch))) };
  return x <= 0 || y <= 0 || x >= W * cw - 1 || y >= H * ch - 1 ? { ...at, outside: true } : at;
}

function read(t, grid) {
  if (KEYS[t]) return { key: KEYS[t] };
  let m;
  if ((m = /^\x1b_G(?:[^;]*,)?i=(\d+)[^;]*;([^\x1b]*)/.exec(t))) return { image: Number(m[1]), ok: m[2] === "OK" };
  if ((m = /^\x1b\](\d+(?:;\d+)?);rgb:([\da-f]{2})[\da-f]*\/([\da-f]{2})[\da-f]*\/([\da-f]{2})/i.exec(t))) {
    return COLORS[m[1]] ? { color: COLORS[m[1]], value: `#${m[2]}${m[3]}${m[4]}`.toLowerCase() } : null;
  }
  if ((m = /^\x1b\[6;(\d+);(\d+)t$/.exec(t))) return { cell: { cw: Number(m[2]), ch: Number(m[1]) } };
  if ((m = /^\x1b\[\?1016;(\d)\$y$/.exec(t))) return { pixels: m[1] === "1" || m[1] === "2" };
  if (t === "\x1b[I" || t === "\x1b[O") return { focus: t === "\x1b[I" };
  if ((m = /^\x1b\[<(\d+);(-?\d+);(-?\d+)([Mm])$/.exec(t))) {
    const [button, at] = [Number(m[1]), spot(Number(m[2]), Number(m[3]), grid)];
    if (m[4] === "m") return button === 0 ? { mouse: "release", ...at } : null;
    if (button === 64 || button === 65) return { wheel: button === 64 ? -1 : 1, ...at };
    const mouse = { 0: "press", 32: "drag", 35: "move" }[button];
    return mouse ? { mouse, ...at } : null;
  }
  return t >= " " && !t.startsWith("\x1b") ? { key: t } : null;
}
