import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Font } from "../src/font.js";
import { Raster } from "../src/raster.js";

const load = (name) => new Font(readFileSync(new URL(`../fonts/${name}.ttf`, import.meta.url)));
const FONTS = ["Inter-Regular", "Inter-Medium", "JetBrainsMono-Regular"];

// How much ink each column and each row has, in pixels.
function ink(raster) {
  const cols = new Array(raster.w).fill(0);
  const rows = new Array(raster.h).fill(0);
  for (let y = 0; y < raster.h; y++) for (let x = 0; x < raster.w; x++) {
    const a = raster.data[(y * raster.w + x) * 4 + 3] / 255;
    cols[x] += a;
    rows[y] += a;
  }
  return { cols, rows };
}

for (const name of FONTS) {
  test(`${name}: text is as wide as it is measured, and nothing is drawn outside it`, () => {
    const font = load(name);
    const raster = new Raster(400, 60);
    const end = font.draw(raster, 10, 40, "HéHo", 26, "#ffffff");
    assert.ok(Math.abs(end - 10 - font.width("HéHo", 26)) < 0.001);
    const { cols, rows } = ink(raster);
    assert.ok(cols.slice(10, Math.ceil(end)).some((v) => v > 5));
    assert.equal(cols.slice(0, 10).some(Boolean) || cols.slice(Math.ceil(end) + 1).some(Boolean), false);
    assert.equal(rows.slice(41).some(Boolean), false, "nothing under the baseline");
  });
}

test("ink is the shape's own area, wherever it falls between pixels", () => {
  const font = load("JetBrainsMono-Regular");
  const total = (x) => {
    const raster = new Raster(80, 80);
    font.draw(raster, x, 60, "O", 48, "#ffffff");
    return ink(raster).rows.reduce((a, b) => a + b);
  };
  const area = Math.abs(font.outline(font.glyphs.get(79)).reduce((sum, [ax, ay, bx, by]) => sum + (ax * by - bx * ay) / 2, 0)) * (48 / font.em) ** 2;
  for (const x of [20, 20.25, 20.5, 20.9]) assert.ok(Math.abs(total(x) - area) < area * 0.02, `${total(x)} at ${x}, not ${area}`);
});

test("it knows which characters it lacks", () => {
  const font = load("Inter-Regular");
  assert.ok(font.has("a") && font.has("…") && font.has("↑"));
  assert.ok(!font.has("日") && !font.has("👍"));
});
