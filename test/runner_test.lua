local Runner = require("rex_tracker.runner")

return function(test, t)
  test("runner: words reach the command untouched, and answers come back in any pieces", function()
    local sent, got = "", {}
    local r = Runner.new(function(s) sent = sent .. s; return true end)
    local function keep(name) return function(result, err) got[name] = result or err end end
    r:run({ "printf", "[%s]", "$(echo no) `echo no` 'q' \"d\" ; * \\n", "", "-n  two " }, "/", keep("words"))
    r:run({ "sh", "-c", "echo out; echo bad >&2; exit 3" }, "/tmp", keep("fails"))
    r:run({ "no-such-program-here" }, "/tmp", keep("missing"))
    r:run({ "pwd" }, "/no/such/folder", keep("folder"))
    r:run({ "a\nb" }, "/", keep("break"))
    t.eq(got["break"], "A command can't hold a line break.")
    local out = rex.exec({ "sh", rex.fs.script_dir() .. "/../lua/rex_tracker/runner.sh" }, { stdin = sent, timeout = 10 })
    for i = 1, #out.stdout, 7 do r:feed(out.stdout:sub(i, i + 6)) end
    t.eq(got.words, { code = 0, stdout = "[$(echo no) `echo no` 'q' \"d\" ; * \\n][][-n  two ]", stderr = "" })
    t.eq(got.fails, { code = 3, stdout = "out\n", stderr = "bad\n" })
    t.eq(got.missing.code, 127); t.ok(got.folder.code ~= 0 and got.folder.stdout == "")
    t.eq({ r.buffer, next(r.waiting) }, { "" })
  end)

  test("runner: a helper that is gone says so", function()
    local said
    Runner.new(function() return nil end):run({ "pwd" }, "/", function(_, err) said = err end)
    t.eq(said, "The board's helper has stopped.")
  end)
end
