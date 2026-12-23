// Turns what a terminal sends into events: { key }, { paste }, { wheel, x, y }, { focus }, { image, ok },
// { color, value }, { cell }. The wheel aside, the mouse gives { mouse: "move" | "press" | "drag" | "release", x, y }. Input arrives in pieces of any size, so an unfinished one is kept for the next.

const KEYS = {
  "\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left", "\x1bOA": "up", "\x1bOB": "down", "\x1bOC": "right", "\x1bOD": "left",
  "\x1b[5~": "pageup", "\x1b[6~": "pagedown", "\r": "enter", "\n": "enter", "\t": "tab", " ": "space", "\x7f": "backspace", "\b": "backspace",
  "\x1b": "esc", "\x03": "interrupt",
};
const COLORS = { 11: "bg", 10: "fg", "4;1": "red", "4;2": "green", "4;3": "yellow", "4;4": "blue", "4;6": "cyan" };
const TOKEN = /\x1b\[200~([\s\S]*?)\x1b\[201~|\x1b[_\]P][\s\S]*?(?:\x07|\x1b\\)|\x1b\[(?!200~)[0-?]*[ -/]*[@-~]|\x1bO[A-Z]|\x1b[^[\]_PO\x1b]|\x1b(?=\x1b)|\x1b$|[^\x1b]/guy;
const LONGEST = 1 << 20; // an unfinished piece longer than this is noise

export const ASK_COLORS = Object.keys(COLORS).map((n) => `\x1b]${n};?\x1b\\`).join("");
export const ASK_CELL = "\x1b[16t";

export class Input {
  held = "";

  feed(data) {
    this.held += data;
    const out = [];
    TOKEN.lastIndex = 0;
    let end = 0;
    for (let m; (m = TOKEN.exec(this.held)); end = TOKEN.lastIndex) {
      const event = m[1] !== undefined ? { paste: m[1] } : read(m[0]);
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

function read(t) {
  if (KEYS[t]) return { key: KEYS[t] };
  let m;
  if ((m = /^\x1b_G(?:[^;]*,)?i=(\d+)[^;]*;([^\x1b]*)/.exec(t))) return { image: Number(m[1]), ok: m[2] === "OK" };
  if ((m = /^\x1b\](\d+(?:;\d+)?);rgb:([\da-f]{2})[\da-f]*\/([\da-f]{2})[\da-f]*\/([\da-f]{2})/i.exec(t))) {
    return COLORS[m[1]] ? { color: COLORS[m[1]], value: `#${m[2]}${m[3]}${m[4]}`.toLowerCase() } : null;
  }
  if ((m = /^\x1b\[6;(\d+);(\d+)t$/.exec(t))) return { cell: { cw: Number(m[2]), ch: Number(m[1]) } };
  if (t === "\x1b[I" || t === "\x1b[O") return { focus: t === "\x1b[I" };
  if ((m = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(t))) {
    const [button, x, y] = [Number(m[1]), m[2] - 1, m[3] - 1];
    if (m[4] === "m") return button === 0 ? { mouse: "release", x, y } : null;
    if (button === 64 || button === 65) return { wheel: button === 64 ? -1 : 1, x, y };
    const mouse = { 0: "press", 32: "drag", 35: "move" }[button];
    return mouse ? { mouse, x, y } : null;
  }
  return t >= " " && !t.startsWith("\x1b") ? { key: t } : null;
}
