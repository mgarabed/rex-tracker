local text = require("rex_tracker.text")

return function(test, t)
  local eq, ok = t.eq, t.ok
  local function plain(line) local s = ""; for _, span in ipairs(line) do s = s .. span[1] end return s end
  local function all(source, width) return t.map(text.flow(source, width or 40), plain) end

  test("clean: nothing a terminal would act on gets through", function()
    eq(text.clean("a\27[31mred\27[0m b\27]0;title\7c\27]8;;http://x\27\\link\27]8;;\27\\ d"), "ared bclink d")
    eq(text.clean("x\27Pq#0\27\\y\27cz\27(B!"), "xyz!"); eq(text.clean("a\0b\8c\127d\194\155e\r\nf\tg"), "abcde\nf  g")
    eq(text.clean("abc\226\128\174def\226\129\166g"), "abcdefg", "marks that reverse text"); eq(text.clean("é 漢字 🙂"), "é 漢字 🙂")
    eq(text.clean(nil), ""); eq(text.line("  one\n\n two\27[2J  "), "one two")
    for _, s in ipairs{ "\27", "\27[", "\27]0;never ends", "\27[31", "\27\27[31m[31m" } do ok(not text.clean(s):find("%c"), ("%q"):format(s)) end
  end)

  test("fit: cuts by columns, not bytes", function()
    eq({ text.fit("hello world", 6), text.fit("hello", 5), text.fit("漢字漢字", 5), text.fit("abc", 0) }, { "hello…", "hello", "漢字…", "" })
  end)

  test("compose: the flexible part fills the line, and optional parts go first when it is narrow", function()
    local parts = { { "* " }, { "A long title for an item", flex = true }, { " dots", "dim", opt = true }, { " P1" } }
    eq(plain(text.compose(40, parts)), "* A long title for an item" .. (" "):rep(6) .. " dots P1"); eq(plain(text.compose(20, parts)), "* A long title f… P1")
    for w = 0, 60 do ok(text.width(plain(text.compose(w, parts))) <= w, "too wide at " .. w) end
    ok(not plain(text.compose(24, parts)):find("dots")); ok(plain(text.compose(24, parts)):find("P1$"))
  end)

  test("flow: headings, lists, quotes and code", function()
    eq(all("# Title\none\ntwo\n\n\n- a\n  * b\n10. c\n> q"), { "Title", "one two", "", "- a", "  - b", "10. c", "| q" })
    eq(all("```lua\n  if x then\n\n# no\n```\nafter"), { "    if x then", "  ", "  # no", "after" })
    eq(all("- a longer point that wraps", 14), { "- a longer", "  point that", "  wraps" })
    eq(text.flow("run `bd ready` now", 40)[1], { { "run " }, { "bd ready", "code" }, { " now" } }); eq(all(""), {})
  end)

  test("flow: no line is wider than asked, whatever is in it", function()
    local s = "# 漢字漢字漢字 heading\n- 漢字 and averyveryverylongwordindeed\n\n```\n" .. ("x"):rep(50) .. "\n```\n> quote 🙂🙂🙂🙂🙂"
    for w = 4, 30 do for _, line in ipairs(all(s, w)) do ok(text.width(line) <= w, w .. ": " .. line) end end
  end)

  test("tail: the last lines that say something", function()
    eq(text.tail("a\nb  \n\nc\27[0m\n\n \n", 3), { "b", "", "c" }); eq(text.tail("", 3), {})
  end)
end
