local model = require("rex_tracker.model")
local text = require("rex_tracker.text")
local view = require("rex_tracker.view")

local NOW = 10000
local function item(id, over)
  local out = { id = id, title = "A title for " .. id, type = "task", priority = 2, status = "open", labels = {}, created = "1", blockers = {} }
  for k, v in pairs(over or {}) do out[k] = v end
  return out
end

return function(test, t)
  local eq, ok = t.eq, t.ok
  local function plain(line) local s = ""; for _, span in ipairs(line) do s = s .. span[1] end return s end
  local function all(lines) return table.concat(t.map(lines, plain), "\n") end

  local items = {
    item("app-1", { status = "in_progress", title = "Sign in with \27[31ma passkey" }), item("app-2", { status = "in_progress" }),
    item("app-3", { labels = { "you" }, priority = 0 }), item("app-4", { blockers = { "app-3", "app-1" } }), item("app-5"),
  }
  local work = {
    ["app-1"] = { tree = { path = "/r/w/app-1", branch = "app-1-x" }, ahead = 2, tab = { block = "b1", label = "app-1", status = "blocked", since = NOW - 720, message = "approve Bash: ls", session_label = "other" } },
    ["app-2"] = { tree = { path = "/r/w/app-2", branch = "app-2-x" }, ahead = 1, tab = { block = "b2", label = "app-2", status = "working", here = true }, pull = { number = 12, url = "https://github.com/o/r/pull/12", state = "open", checks = "running" } },
  }
  local function state(over)
    local sections = model.sections(items, { ["app-3"] = true, ["app-5"] = true }, work)
    local s = { mode = "list", name = "shop", sections = sections, entries = model.list_entries(sections, {}, over and over.filter), selected = "app-1", follow = true, now = NOW,
      labels = model.DEFAULTS.labels, tiles = sections.progress, screens = { b1 = "one\n\27[1mtwo\27[0m\n\n" },
      detail = { item = sections.progress[1], data = { description = "Do `this`.\n\n- and that" }, near = model.neighbours(items, "app-1"), now = NOW, labels = model.DEFAULTS.labels } }
    for k, v in pairs(over or {}) do s[k] = v end
    return s
  end
  local plan = model.build_plan(items[5], model.DEFAULTS, "/my repo")

  test("view: every mode fits its block at every size, with nothing a terminal would act on", function()
    for _, over in ipairs{ {}, { mode = "detail" }, { mode = "wall" }, { mode = "build", build = { plan = plan, title = "T" } }, { mode = "build", build = { plan = plan, failed = "exit 127" } },
      { filter = "app", typing = true }, { filter = "zzz" }, { problem = "bd failed" }, { message = "Copied" }, { entries = false, problem = "No beads database here." }, { detail = false } } do
      local s = state(over)
      if s.entries == false then s.entries = nil end
      if s.detail == false then s.detail = nil end
      for _, width in ipairs{ 1, 10, 30, 44, 69, 70, 87, 88, 100, 101, 160 } do for _, height in ipairs{ 1, 2, 3, 5, 12, 40 } do
        local lines = view.screen(s, width, height).lines
        ok(#lines <= height, ("%d lines in %dx%d"):format(#lines, width, height))
        for _, l in ipairs(lines) do
          local p = plain(l)
          ok(text.width(p) <= width, ("%s %dx%d is %d wide: %s"):format(s.mode, width, height, text.width(p), p)); ok(not p:find("%c"), "control character")
        end
      end end
    end
  end)

  test("list: an item in progress takes two lines when narrow and one when wide", function()
    local narrow, wide = view.screen(state(), 44, 40).lines, view.screen(state(), 80, 40).lines
    ok(plain(narrow[4]):find("^▌! app%-1  Sign in with a passkey")); ok(plain(narrow[5]):find("Needs you 12m")); ok(plain(narrow[5]):find("●●○○ $"))
    ok(plain(wide[4]):find("app%-1.*●●○○  Needs you 12m $")); ok(plain(wide[5]):find("#12  ●●●◐  Working $"))
    ok(plain(narrow[1]):find("^ shop.*1 working  1 needs you $"))
  end)

  test("list: hints, priorities and what an item waits on", function()
    local s = all(view.screen(state(), 60, 40).lines)
    ok(s:find("app%-3 .* you  P0")); ok(s:find("app%-4 .* waits on app%-3 %+1  P2")); ok(s:find("Waiting on others  1"))
  end)

  test("list: the selected row stays on screen, and the wheel can leave it", function()
    local many = {}
    for i = 1, 12 do many[i] = item("app-" .. i) end
    local entries = model.list_entries({ progress = {}, finished = {}, ready = many, waiting = {}, later = {} }, {})
    local function at(selected, scroll, follow) return view.list({ entries = entries, selected = selected, scroll = scroll, follow = follow, labels = {}, now = NOW }, 50, 5) end
    eq(at("app-12", 0, true).scroll, 8); eq(at("app-12", 0, false).scroll, 0); eq(at("app-1", 8, true).scroll, 0, "with its heading"); eq(at("app-1", 99, false).scroll, 8)
    ok(at("app-12", 0, true).lines[5].selected)
  end)

  test("list: a click finds its row, and from 88 columns the side it is on", function()
    local lines = view.screen(state(), 60, 40).lines
    eq(lines[4].hit, { kind = "row", key = "app-1", section = "progress" }); eq(lines[3].hit, nil)
    local line
    for _, l in ipairs(view.screen(state(), 100, 40).lines) do if l.right and l.right.kind == "item" then line = l end end
    eq({ line.right.key, line.split }, { "app-4", 48 })
  end)

  test("detail: state, tab, worktree, neighbours and text", function()
    local s = all(view.screen(state{ mode = "detail" }, 60, 40).lines)
    for _, want in ipairs{ "Sign in with a passkey", "app%-1 · task · P2 · in progress", "! Needs you 12m", "approve Bash: ls", "app%-1  in other", "app%-1%-x  2 commits", "Unblocks   app%-4", "Description\n Do this%.\n\n?.*%- and that" } do ok(s:find(want), want .. " in\n" .. s) end
    ok(all(view.detail_lines({ item = items[5], labels = {} }, 40)):find("Reading…")); ok(all(view.detail_lines({ item = items[5], labels = {}, data = {} }, 40)):find("No description"))
    ok(all(view.detail_lines({ labels = {} }, 40)):find("gone"))
  end)

  test("build: shows the folder and the whole command, and the line to copy when it fails", function()
    local whole = all(view.build_lines({ plan = plan, title = "T" }, 50)):gsub("\n ", "")
    ok(whole:find(plan.command, 1, true)); ok(whole:find("/my repo", 1, true))
    local failed = all(view.build_lines({ plan = plan, failed = "zsh: command not found" }, 50)):gsub("\n ", "")
    ok(failed:find(plan.line, 1, true)); ok(failed:find("command not found", 1, true))
  end)

  test("wall: the most urgent first, two across when wide", function()
    local one, two = view.screen(state{ mode = "wall" }, 60, 30).lines, view.screen(state{ mode = "wall" }, 120, 30).lines
    ok(plain(one[3]):find("^▌! app%-1")); eq(model.trim(plain(one[4]):sub(4)), "one"); ok(plain(one[5]):find("two"))
    ok(plain(two[3]):find("app%-1.*app%-2")); eq({ two[3].hit.key, two[3].right.key }, { "app-1", "app-2" })
  end)

  test("hints: only whole ones that fit", function()
    eq(plain(view.hints("list", 18)), " ↵ open  b build"); ok(text.width(plain(view.hints("list", 200))) < 80)
  end)
end
