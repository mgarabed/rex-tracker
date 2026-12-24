import { test } from "node:test";
import assert from "node:assert/strict";
import { Input } from "../src/input.js";

const all = (...pieces) => {
  const input = new Input();
  return pieces.flatMap((p) => input.feed(p));
};

test("several keys in one piece, and one key in several", () => {
  assert.deepEqual(all("j\x1b[Bk\r").map((e) => e.key), ["j", "down", "k", "enter"]);
  assert.deepEqual(all("\x1b", "[", "A", "x").map((e) => e.key), ["up", "x"]);
  assert.deepEqual(all("日👍").map((e) => e.key), ["日", "👍"]);
});

test("a lone escape is the key once nothing follows it", () => {
  const input = new Input();
  assert.deepEqual(input.feed("\x1b"), []);
  assert.deepEqual(input.flush(), [{ key: "esc" }]);
  assert.deepEqual(input.flush(), []);
});

test("a key with Alt does nothing, and the keys after it still work", () => {
  assert.deepEqual(all("\x1bb\x1bqj"), [{ key: "j" }]);
  assert.deepEqual(all("\x1b\x1b[A").map((e) => e.key), ["esc", "up"]);
  for (const c of "P]_[O") {
    const input = new Input();
    assert.deepEqual([...input.feed(`\x1b${c}`), ...input.flush(), ...input.feed("j\x03")], [{ key: "j" }, { key: "interrupt" }], c);
  }
});

test("answers from the terminal are never read as keys", () => {
  assert.deepEqual(all("\x1b_Gi=7,p=9;OK\x1b\\\x1b_Gi=8;ENOENT:gone\x1b\\"), [{ image: 7, ok: true }, { image: 8, ok: false }]);
  assert.deepEqual(all("\x1b]11;rgb:1f1f/2323/2929\x1b", "\\\x1b]4;1;rgb:e0/6c/75\x07\x1b]4;9;rgb:00/00/00\x07"),
    [{ color: "bg", value: "#1f2329" }, { color: "red", value: "#e06c75" }]);
  assert.deepEqual(all("\x1b[6;34;16t\x1b[I\x1b[O\x1b[?62c"), [{ cell: { cw: 16, ch: 34 } }, { focus: true }, { focus: false }]);
});

test("the mouse in pixels: which cell it is in, and outside when it is on the very first or last pixel", () => {
  assert.deepEqual(all("\x1b[?1016;2$y\x1b[?1016;0$y"), [{ pixels: true }, { pixels: false }]);
  const input = new Input();
  input.grid = { cw: 16, ch: 34, W: 10, H: 5 };
  const at = (x, y, button = 35) => input.feed(`\x1b[<${button};${x};${y}M`)[0];
  assert.deepEqual(at(1, 1), { mouse: "move", x: 0, y: 0 });
  assert.deepEqual(at(15, 34), { mouse: "move", x: 0, y: 1 });
  assert.deepEqual(at(158, 168), { mouse: "move", x: 9, y: 4 });
  assert.deepEqual(at(0, 40), { mouse: "move", x: 0, y: 1, outside: true });
  assert.deepEqual(at(159, 40), { mouse: "move", x: 9, y: 1, outside: true });
  assert.deepEqual(at(40, 0), { mouse: "move", x: 2, y: 0, outside: true });
  assert.deepEqual(at(40, 169), { mouse: "move", x: 2, y: 4, outside: true });
  assert.deepEqual(at(-5, 900, 32), { mouse: "drag", x: 0, y: 4, outside: true });
  assert.deepEqual(at(40, 40, 65), { wheel: 1, x: 2, y: 1 });
});

test("mouse and paste", () => {
  assert.deepEqual(all("\x1b[<0;3;5M\x1b[<0;3;5m\x1b[<65;1;1M\x1b[<2;1;1M"), [{ mouse: "press", x: 2, y: 4 }, { mouse: "release", x: 2, y: 4 }, { wheel: 1, x: 0, y: 0 }]);
  assert.deepEqual(all("\x1b[<35;3;5M\x1b[<32;3;5M"), [{ mouse: "move", x: 2, y: 4 }, { mouse: "drag", x: 2, y: 4 }]);
  assert.deepEqual(all("\x1b[200~b\r", "q\x1b[201~j"), [{ paste: "b\rq" }, { key: "j" }]);
});
