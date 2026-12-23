import { test } from "node:test";
import assert from "node:assert/strict";
import { cut, flow, safe, screenLines, width, wrap } from "../src/text.js";

test("safe: nothing a terminal would act on is left", () => {
  assert.equal(safe("a\x1b[31mred\x1b[0m b"), "ared b");
  assert.equal(safe("x\x1b]52;c;aGk=\x07y\x1b]0;title\x1b\\z"), "xyz");
  assert.equal(safe("x\x1b_Ga=d\x1b\\y\x1bP1$r\x1b\\z"), "xyz");
  assert.equal(safe("cut off \x1b]52;c;aGk"), "cut off ");
  assert.equal(safe("one\ntwo\tthree\x9b31m\x00"), "one two three ");
  assert.equal(safe("abc\u202edef\u200b"), "abcdef");
  assert.equal(safe(null), "");
  assert.doesNotMatch(safe("\x1b\x1b[\x1b[31m\x1b]\x1b"), /[\x00-\x1f]/);
});

test("width and cut count cells, and never split a character", () => {
  assert.deepEqual(["abc", "日本", "👍🏽", "e\u0301", "·…"].map(width), [3, 4, 2, 1, 2]);
  assert.equal(cut("payment", 7), "payment");
  assert.equal(cut("payment form", 9), "payment…");
  assert.equal(cut("日本語", 4), "日…");
  assert.equal(cut("abc", 0), "");
});

test("wrap: by words, and inside one only when it is longer than the line", () => {
  assert.deepEqual(wrap("one two three", 7), ["one two", "three"]);
  assert.deepEqual(wrap("abcdefgh ij", 5), ["abcde", "fgh", "ij"]);
  assert.deepEqual(wrap("", 5), [""]);
  assert.deepEqual(wrap("日本語", 4), ["日本", "語"]);
  assert.deepEqual(flow([{ s: "Run " }, { s: "npm test", code: true }, { s: ", then" }], 9).map((line) => [...line]),
    [[{ s: "Run ", code: false }, { s: "npm", code: true }], [{ s: "test", code: true }, { s: ",", code: false }], [{ s: "then", code: false }]]);
});

test("screens: the last lines, clean and without the blank ones after them", () => {
  assert.deepEqual(screenLines("a\n\x1b[31mb\x1b[0m  \nc\n\n \n", 2), ["b", "c"]);
});
