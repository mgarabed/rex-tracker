import { test } from "node:test";
import assert from "node:assert/strict";
import { link, parse, spans } from "../src/markdown.js";

// Each part without `apart`, and only its text where that is all there is.
const bare = (text) => parse(text).map(({ apart, ...part }) => part);
const table = (text) => {
  const [first, ...rest] = bare(text);
  assert.equal(first.kind, "table", text);
  return { head: first.head, rows: first.rows, align: first.align, rest };
};
// A line's pieces as text, with what applies to each.
const look = (text) => spans(text).map(({ s, ...how }) => [s, ...Object.entries(how).map(([k, v]) => (v === true ? k : v))]);

test("parts: headings, text, items, code, rules and quotes", () => {
  assert.deepEqual(bare("Intro\n\n## Use `x` ##\n- one\n2. two\n    - deep\n---\n> said\n> - so\n\n```sh\n# not a heading\n\n| a |\n```\nlast"), [
    { kind: "text", text: "Intro" }, { kind: "heading", level: 2, text: "Use `x`" },
    { kind: "item", depth: 0, mark: "", text: "one" }, { kind: "item", depth: 0, mark: "2.", text: "two" }, { kind: "item", depth: 2, mark: "", text: "deep" },
    { kind: "rule" }, { kind: "quote", parts: [{ kind: "text", text: "said", apart: false }, { kind: "item", depth: 0, mark: "", text: "so", apart: false }] },
    { kind: "code", lines: ["# not a heading", "", "| a |"] }, { kind: "text", text: "last" },
  ]);
  assert.deepEqual(parse("\n\na\nb\n\nc").map((p) => p.apart), [false, false, true]);
  assert.deepEqual(bare("* * *\n***\n- - -").map((p) => p.kind), ["rule", "rule", "rule"]);
  assert.deepEqual(bare(""), []);
});

test("parts: code keeps its lines, less the space its fence has, and can be left open", () => {
  assert.deepEqual(bare("- a\n  ```\n  x\n    y\n z\n  ```"), [{ kind: "item", depth: 0, mark: "", text: "a" }, { kind: "code", lines: ["x", "  y", "z"] }]);
  assert.deepEqual(bare("````\n```\n````"), [{ kind: "code", lines: ["```"] }]);
  assert.deepEqual(bare("~~~\n# open"), [{ kind: "code", lines: ["# open"] }]);
  assert.deepEqual(bare("```not a fence``` here"), [{ kind: "text", text: "```not a fence``` here" }]);
});

test("parts: checkboxes", () => {
  const tasks = bare("- [ ] a\n- [x] b\n1. [X] c\n- [] d\n- [x](https://example.com)");
  assert.deepEqual(tasks.map(({ mark, done, text }) => [mark, done, text]), [["", false, "a"], ["", true, "b"], ["1.", true, "c"], ["", undefined, "[] d"], ["", undefined, "[x](https://example.com)"]]);
});

test("parts: text wrapped by hand is joined, but not to what is a part of its own", () => {
  const long = "a line of sixty characters or more goes on in the next line of it";
  assert.deepEqual(bare(`${long}\nmore\nand more`), [{ kind: "text", text: `${long} more` }, { kind: "text", text: "and more" }]);
  for (const next of ["- a", "# a", "---", "> a", "```\na\n```", "| a |\n|---|", "| a", "a | b\n--|--"]) assert.equal(bare(`${long}\n${next}`)[0].text, long, next);
  assert.deepEqual(bare("- a\n  b\nc").map((p) => p.text), ["a b", "c"]);
});

test("parts: quotes in quotes end somewhere", () => {
  let [part, deep] = [parse(`${">".repeat(5000)} a`)[0], 0];
  while (part.kind === "quote") [part, deep] = [part.parts[0], deep + 1];
  assert.deepEqual([part.text, deep], ["a", 3]);
});

test("tables: a heading row, how columns are lined up, and what is after them", () => {
  assert.deepEqual(table("| a | b | c | d |\n|---|:--|:-:|--:|\n| 1 | 2 | 3 | 4 |\nafter\n\nend"), {
    head: ["a", "b", "c", "d"], rows: [["1", "2", "3", "4"]], align: ["left", "left", "center", "right"],
    rest: [{ kind: "text", text: "after" }, { kind: "text", text: "end" }],
  });
  assert.deepEqual(table("a | b\n-|-\n1 | 2").rows, [["1", "2"]]);
  assert.deepEqual(table("| a |\n|---|").rows, []);
  const wide = "x".repeat(70);
  assert.deepEqual(table(`| a | b |\n|---|---|\n| ${wide} | 1 |\n| ${wide} | 2 |`).rows, [[wide, "1"], [wide, "2"]]);
});

test("tables: a | in code or as \\| is text", () => {
  assert.deepEqual(table("| a | b |\n|---|---|\n| `x | y` | p \\| q |\n| ``a ` | b`` | `c \\| d` |").rows, [["`x | y`", "p \\| q"], ["``a ` | b``", "`c | d`"]]);
  assert.deepEqual(look("p \\| q").map(([s]) => s).join(""), "p | q");
  assert.deepEqual(table("| a | b |\n|---|---|\n| an odd ` | here |").rows, [["an odd `", "here"]]);
});

test("tables: rows with too few or too many cells lose nothing", () => {
  assert.deepEqual(table("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 |\n| | 2 |\n||").rows, [["1", ""], ["1", "2 | 3 | 4"], ["", "2"], ["", ""]]);
});

test("tables: what only looks like one stays text", () => {
  for (const text of ["a | b\nc | d", "| a | b |\n| c | d |", "| a | b |\n|---|", "| a | b |\n|---|--x|", "a\n---|---", "| a | b |\n\n|---|---|", "`a | b`\n---"]) {
    assert.ok(parse(text).every((p) => p.kind !== "table"), text);
  }
  assert.deepEqual(bare("- a | b\n---|---").map((p) => p.kind), ["item", "text"]);
});

test("spans: code, bold, italic and struck", () => {
  assert.deepEqual(look("Run `npm test`, **now** or *later*, ~~never~~."), [["Run "], ["npm test", "code"], [", "], ["now", "strong"], [" or "], ["later", "em"], [", "], ["never", "strike"], ["."]]);
  assert.deepEqual(look("__a__ _b_ ***c*** **d `e*` f**"), [["a", "strong"], [" "], ["b", "em"], [" "], ["c", "strong", "em"], [" "], ["d ", "strong"], ["e*", "strong", "code"], [" f", "strong"]]);
  assert.deepEqual(look("``a ` b``"), [["a ` b", "code"]]);
  assert.deepEqual(look("**a `x``y` b**"), [["a ", "strong"], ["x``y", "strong", "code"], [" b", "strong"]]);
  assert.deepEqual(look("**a ``x`y`` b**"), [["a ", "strong"], ["x`y", "strong", "code"], [" b", "strong"]]);
  assert.deepEqual(look("**a ``x` b**"), [["a ``x` b", "strong"]]);
  assert.deepEqual(look("**the ` key in ``x y`` now**"), [["the ` key in ", "strong"], ["x y", "strong", "code"], [" now", "strong"]]);
  assert.deepEqual(look("~~~~~~ ___a___"), [["~", "strike"], ["~ "], ["a", "strong", "em"]]);
  assert.deepEqual(look("**a ` b**"), [["a ` b", "strong"]]);
  assert.deepEqual(look("**a \\`` b**"), [["a ", "strong"], ["`", "strong"], ["` b", "strong"]]);
});

test("spans: marks that aren't around words stay", () => {
  for (const text of ["src/*.js and test/*.js", "*.js, *.ts", "src/**/*.js and test/**/*.js", "2 * 3 * 4", "a_long_name and_other_name", "~5 and ~6", "** a **", "an odd ` here", "[a] (b)", "[see](the docs)", "a * b", "C:\\dir\\file"]) {
    assert.equal(spans(text).map(({ s }) => s).join(""), text);
    assert.ok(spans(text).every((span) => Object.keys(span).length === 1), text);
  }
  assert.equal(spans("\\*a\\* \\`b\\`").map(({ s }) => s).join(""), "*a* `b`");
});

test("spans: links, and addresses on their own", () => {
  const to = "https://example.com/a_(b)";
  assert.deepEqual(look(`[**the** \`docs\`](${to} "title") ![shot](https://example.com/s.png)`), [
    ["the", "strong", to], [" ", to], ["docs", "code", to], [" "], ["shot", "https://example.com/s.png"]]);
  assert.deepEqual(look(`(see ${to}). <https://example.com/x>`), [["(see "], [to, to], ["). "], ["https://example.com/x", "https://example.com/x"]]);
  assert.deepEqual(look("**https://example.com/a**, https://example.com/b."), [["https://example.com/a", "strong", "https://example.com/a"], [", "], ["https://example.com/b", "https://example.com/b"], ["."]]);
  assert.deepEqual(look("`https://example.com`"), [["https://example.com", "code"]]);
  assert.deepEqual(look("[](https://example.com/)"), [["https://example.com/", "https://example.com/"]]);
  assert.deepEqual(look(`(https://example.com/a.).)`), [["("], ["https://example.com/a", "https://example.com/a"], [".).)"]]);
  assert.deepEqual(look(`[see [a](b) [c]](${to})`), [["see ", to], ["a", to], [" (b)", to], [" [c]", to]]);
});

test("spans: only web addresses can be opened, and the others can be read", () => {
  for (const to of ["docs/a.md", "#part", "javascript:alert(1)", "file:///etc/passwd", "mailto:x", "-a", "https://good.example@bad.example/", "https:"]) {
    assert.deepEqual(link(to), {}, to);
    assert.equal(spans(`[here](${to})`).map(({ s, href }) => s + (href ?? "")).join(""), `here (${to})`);
  }
  assert.equal(link("https://ex\u0430mple.com/\u202e").href, "https://xn--exmple-4nf.com/%E2%80%AE"); // a Cyrillic letter
  assert.equal(link("HTTP://Example.com").href, "http://example.com/");
});

test("odd text takes no time", () => {
  const from = performance.now();
  for (const s of ["*", "_a", "`a", "[", "![[", "**a ", "~~a", "| `", "\\", "https://a", "(", "> ", "- ", "# "]) {
    const text = s.repeat(3000);
    parse(text);
    spans(text);
    parse(`| a |\n|---|\n${text} |`);
  }
  assert.ok(performance.now() - from < 4000, `${performance.now() - from} ms`);
  // Where the time doubles with each piece, 200 would never end. So fewer come first, which are slow enough to fail.
  const many = (count, piece, between = "") => Array.from({ length: count }, (_, n) => piece(n)).join(between);
  const quick = (text) => {
    const start = performance.now();
    spans(text);
    const took = performance.now() - start;
    assert.ok(took < 1000, `${took} ms for ${text.length} characters that begin with ${text.slice(0, 20)}`);
  };
  const marks = ["**", "__", "~~", "*", "_"];
  for (const count of [20, 26, 200]) {
    quick(`[${many(count, (n) => `[#${n}](https://example.com/${n})`, ", ")}]`);
    for (const mark of marks) quick(`${mark}Note: ${many(count, (n) => `\`\`a${n}\`\``, " ")}`);
  }
  for (const mark of marks) {
    quick(` ${mark}a`.repeat(20000));
    quick(`${mark}a \\\`\` `.repeat(2000));
    quick(`${mark}a `.repeat(2000) + many(300, (n) => "`".repeat(n + 1), " x "));
  }
  quick(`https://a${")".repeat(60000)}`);
  quick(`https://a${".".repeat(4000)}a${")".repeat(4000)}`);
});

test("marks in marks end somewhere, and lose nothing", () => {
  assert.deepEqual(look("**a *b ~~c~~***"), [["a ", "strong"], ["b ", "strong", "em"], ["c", "strong", "em", "strike"]]);
  for (const count of [10, 20, 20000]) {
    const text = spans(`${"**a ".repeat(count)}x${"**".repeat(count)}`).map(({ s }) => s).join("");
    assert.equal(text.replaceAll("**", ""), `${"a ".repeat(count)}x`);
  }
  assert.equal(spans(`**${"\\*".repeat(200000)}**`).length, 200000); // more than a call can have arguments
});
