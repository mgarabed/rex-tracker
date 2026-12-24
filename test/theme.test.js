// The board has to be as easy to read in a light theme as in a dark one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIGHTS } from "../scripts/lights.js";
import { contrast, theme } from "../src/theme.js";

test("contrast is counted as WCAG does", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(contrast("#ffffff", "#ffffff"), 1);
  assert.equal(contrast("#767676", "#ffffff").toFixed(2), "4.54");
});

for (const [name, found] of Object.entries(LIGHTS)) {
  test(`text is easy to read in a light theme: ${name}`, () => {
    const C = theme(found);
    const least = (key, on, n) => assert.ok(contrast(C[key], C[on]) >= n, `${key} on ${on} is ${contrast(C[key], C[on]).toFixed(2)}, not ${n}`);
    for (const on of ["bg", "inset"]) {
      for (const key of ["fg", "text", "muted", "idle", "accent", "code", "label", "you", "run", "done"]) least(key, on, 4.5);
      least("dim", on, 3);
    }
    for (const [key, on] of [["fg", "selected"], ["text", "selected"], ["fg", "box"], ["text", "box"], ["fg", "tab"]]) least(key, on, 4.5);
    assert.ok(contrast(C.text, C.bg) > contrast(C.muted, C.bg) + 1, "a title stands out from what is around it");
  });

  test(`what is selected is easy to see in a light theme: ${name}`, () => {
    const [C, dark] = [theme(found), theme()];
    for (const [a, b] of [["selected", "bg"], ["tab", "inset"]]) {
      assert.ok(contrast(C[a], C[b]) >= contrast(dark[a], dark[b]) - 0.01, `${a} on ${b} is ${contrast(C[a], C[b]).toFixed(2)}`);
    }
  });
}

test("the colours of a dark theme stay as they are", () => {
  assert.deepEqual(theme(), {
    bg: "#1f2329", fg: "#d7dae0", text: "#c1c4ca", muted: "#8d9197", dim: "#6c7076", line: "#373b41",
    input: "#51545a", selected: "#31353b", tab: "#31353b", inset: "#191d22", box: "#2f3b48", marked: "#476077",
    accent: "#84bceb", code: "#7dc1cb", label: "#e1c899", you: "#dd8d95", fail: "#dd8d95", run: "#e1c899",
    done: "#abca98", idle: "#8d9197", build: "#abca98", shape: "#84bceb",
  });
});
