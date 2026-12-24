// The board's colours, made from the terminal's own: its background, its text and five of its sixteen. Those five are
// softened towards the text, because they are chosen for a word here and there and the board uses them all over.
import { rgb } from "./raster.js";

export function mix(a, b, part) {
  const to = rgb(b);
  return `#${rgb(a).map((v, i) => Math.round(v + (to[i] - v) * part).toString(16).padStart(2, "0")).join("")}`;
}

const CALM = 0.3;
const DARK = { bg: "#1f2329", fg: "#d7dae0", red: "#e06c75", green: "#98c379", yellow: "#e5c07b", blue: "#61afef", cyan: "#56b6c2" };

// `found` is what the terminal answered. Anything it didn't say is taken from the colours above.
export function theme(found = {}) {
  const { bg, fg, ...own } = { ...DARK, ...found };
  const [red, green, yellow, blue, cyan] = ["red", "green", "yellow", "blue", "cyan"].map((name) => mix(own[name], fg, CALM));
  const [r, g, b] = rgb(bg);
  const light = 0.3 * r + 0.59 * g + 0.11 * b > 128;
  return {
    bg, fg, text: mix(bg, fg, 0.88), muted: mix(bg, fg, 0.6), dim: mix(bg, fg, 0.42),
    line: mix(bg, fg, 0.13), input: mix(bg, fg, 0.27), selected: mix(bg, fg, 0.1),
    inset: light ? mix(bg, fg, 0.07) : mix(bg, "#000000", 0.18), box: mix(bg, blue, 0.16), marked: mix(bg, blue, 0.4),
    accent: blue, code: cyan, label: yellow,
    you: red, fail: red, run: yellow, done: green, idle: mix(bg, fg, 0.6), // an item's state
    build: green, shape: blue, // what it needs next, with `you`
  };
}
