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

test("flow: what applies to a piece stays with it, and code can keep its spaces", () => {
  const lines = flow([{ s: "go to " }, { s: "the docs", href: "u" }], 9);
  assert.deepEqual(lines.map((l) => l.map(({ s, href }) => [s, href])), [[["go to ", undefined], ["the", "u"]], [["docs", "u"]]]);
  const kept = flow([{ s: "a   b    c", keep: true }], 5);
  assert.deepEqual(kept.map((l) => [l.glue, l.map(({ s }) => s).join("")]), [[undefined, "a   b"], ["    ", "c"]]);
});

test("screens: the last lines, clean and without the blank ones after them", () => {
  assert.deepEqual(screenLines("a\n\x1b[31mb\x1b[0m  \nc\n\n \n", 2), ["b", "c"]);
});

// Screens as Claude Code draws them, 60 cells wide.
const RULE = "─".repeat(60);
const NAMED = `${"─".repeat(45)} checkout page ─`;
const STATUS = ["  /~/shop [main] ctx:6%", "  ⏵⏵ auto mode on (shift+tab to cycle)"];
const shows = (...rows) => screenLines(rows.flat().join("\n"));

test("screens: a tall one with a blank gap keeps what is above the gap", () => {
  const gap = Array(40).fill("   ");
  assert.deepEqual(shows("⏺ Fixed the total.", "  41 passed", gap, "✳ Thinking… (9s)", "", RULE, "❯\u00a0", RULE, STATUS), ["⏺ Fixed the total.", "  41 passed", "", "✳ Thinking… (9s)"]);
  assert.deepEqual(shows("top", gap, "bottom"), ["top", "", "bottom"]);
});

test("screens: Claude Code's input box is left out, whatever is in it", () => {
  const said = Array.from({ length: 60 }, (_, n) => `  line ${n}`);
  const help = Array(8).fill("  / for commands");
  for (const box of [
    [RULE, "❯", RULE, STATUS], [NAMED, "❯ fix the", "", "  second line", RULE, STATUS], [RULE, "! ls", RULE, "  ! for shell mode"], [RULE, "❯", RULE, help],
    [`${" ".repeat(20)}✔ Update installed · /restart to apply`, RULE, "❯", RULE, STATUS],
  ]) assert.deepEqual(shows(said, "", box), said.slice(-40));
});

test("screens: a prompt that waits for an answer is shown as it is", () => {
  const permission = [
    "⏺ Creating a file", "", RULE, " Bash command", "╌".repeat(60), " touch a.txt", "╌".repeat(60), " Do you want to proceed?", " ❯ 1. Yes", "   2. No", "",
    " tab to amend · esc to cancel", NAMED,
  ];
  const question = ["❯ ask me", "", RULE, "  Ask · Color", "", "  Red or blue?", "  ❯ 1. Red", "    2. Blue", "", "  enter to select · esc to cancel", RULE];
  const trust = [RULE, " Trust this folder?", "", " ❯ No, exit", "   Yes, I trust this folder", "", " enter to confirm · esc to cancel"];
  for (const screen of [permission, question, trust]) assert.deepEqual(shows(screen), screen);
});

test("screens: other programs lose nothing", () => {
  const old = [RULE, "❯", RULE, Array(11).fill("  output")].flat(); // a box that isn't at the bottom
  for (const screen of [
    ["$ npm test", "", "41 passed", "$"], ["❯ ls", "a.txt", "❯"], [RULE, "Total  12", RULE, "$"], [RULE, "❯ ls", "a.txt", RULE, "$"], [RULE, RULE], ["❯", RULE], [RULE], old,
  ]) assert.deepEqual(shows(screen), screen);
  assert.deepEqual(screenLines(""), []);
  assert.deepEqual(screenLines(null), []);
});
