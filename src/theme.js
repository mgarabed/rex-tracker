// The board's colours, made from the terminal's own: its background, its text and five of its sixteen. On a dark background
// those five are softened towards the text, because they are chosen for a word here and there and the board uses them all
// over. On a light one that only makes them look like the text.
import { rgb } from "./raster.js";

export function mix(a, b, part) {
  const to = rgb(b);
  return `#${rgb(a).map((v, i) => Math.round(v + (to[i] - v) * part).toString(16).padStart(2, "0")).join("")}`;
}

const CALM = 0.3;
const DARK = { bg: "#1f2329", fg: "#d7dae0", red: "#e06c75", green: "#98c379", yellow: "#e5c07b", blue: "#61afef", cyan: "#56b6c2" };

// How much two colours differ in brightness, from 1 to 21, as WCAG counts it.
export function contrast(a, b) {
  const [x, y] = [a, b].map((c) => {
    const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  });
  return Math.max(x, y) / Math.min(x, y);
}

// The first colour on the way from `a` to `b` that has this much contrast with `on`, or `b` if none has.
function reach(a, b, on, least) {
  for (let part = 0; part < 1; part += 0.01) {
    const c = mix(a, b, part);
    if (contrast(c, on) >= least) return c;
  }
  return b;
}

// A colour made brighter or darker, in the same hue, until it is as bright as this much contrast with a light background
// allows. Some light themes have a green and a yellow that are nearly black.
function tone(color, bg, least) {
  const own = rgb(color);
  const times = (n) => `#${own.map((v) => Math.min(255, Math.round(v * n)).toString(16).padStart(2, "0")).join("")}`;
  let [low, high] = [0, 255 / Math.max(1, ...own)];
  if (contrast(times(high), bg) >= least) return times(high);
  for (let i = 0; i < 12; i++) {
    const n = (low + high) / 2;
    if (contrast(times(n), bg) >= least) low = n;
    else high = n;
  }
  return times(low);
}

// `found` is what the terminal answered. Anything it didn't say is taken from the colours above.
export function theme(found = {}) {
  const { bg, fg, ...own } = { ...DARK, ...found };
  const [r, g, b] = rgb(bg);
  return 0.3 * r + 0.59 * g + 0.11 * b > 128 ? onLight(bg, fg, own) : onDark(bg, fg, own);
}

function onDark(bg, fg, own) {
  const part = (n) => mix(bg, fg, n);
  const grey = { text: part(0.88), muted: part(0.6), dim: part(0.42), line: part(0.13), input: part(0.27), selected: part(0.1) };
  return named({ bg, fg, ...grey, tab: grey.selected, inset: mix(bg, "#000000", 0.18) }, (name) => mix(own[name], fg, CALM));
}

// The same parts of the way to the text are much fainter on a light background, and some light themes have a pale text to
// begin with. So here every colour is as far from the background as it has to be to look like it does on a dark one.
function onLight(bg, pale, own) {
  const fg = reach(pale, "#000000", bg, 9);
  const grey = (least) => reach(bg, fg, bg, least);
  const inset = grey(1.12);
  const greys = { text: mix(bg, fg, 0.88), muted: grey(5.2), dim: grey(3.6), line: grey(1.4), input: grey(2.1), selected: grey(1.3) };
  const colors = named({ bg, fg, ...greys, inset, tab: reach(inset, fg, inset, 1.37) }, (name) => tone(own[name], bg, 4.6));
  // A dot has more colour in it than a thin letter, so it can be lighter.
  const [passed, running, failed] = ["green", "yellow", "red"].map((name) => tone(own[name], bg, 3.1));
  return { ...colors, passed, running, failed };
}

function named(greys, calm) {
  const [red, green, yellow, blue, cyan] = ["red", "green", "yellow", "blue", "cyan"].map(calm);
  return {
    ...greys, box: mix(greys.bg, blue, 0.16), marked: mix(greys.bg, blue, 0.4),
    accent: blue, code: cyan, label: yellow,
    you: red, fail: red, run: yellow, done: green, idle: greys.muted, // an item's state
    build: green, shape: blue, // what it needs next, with `you`
    passed: green, running: yellow, failed: red, // the dots of its stages
  };
}
