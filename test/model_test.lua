local m = require("rex_tracker.model")

local function item(id, over)
  local out = { id = id, title = "Title " .. id, type = "task", priority = 2, status = "open", labels = {}, created = "2026-01-01T00:00:00Z", blockers = {} }
  for k, v in pairs(over or {}) do out[k] = v end
  return out
end
local trees = { { path = "/r", branch = "main" }, { path = "/r/.worktrees/app-1-login", branch = "app-1-login" } }
local function url(n) return "https://github.com/o/r/pull/" .. n end
local function pull(number, branch, state, over)
  local out = { key = url(number), url = url(number), number = number, branch = branch, state = state or "open", draft = false }
  for k, v in pairs(over or {}) do out[k] = v end
  return out
end
local function busy(over) over = over or {}; over.status = "in_progress"; return item("app-1", over) end
local function id_of(x) return x.id end

return function(test, t)
  local eq, ok, map = t.eq, t.ok, t.map
  local function pull_for(it, pulls, worktrees, others)
    local items = { it }
    for _, o in ipairs(others or {}) do items[#items + 1] = o end
    local w = m.join_work{ items = items, worktrees = worktrees or { trees[1] }, pulls = pulls }[it.id]
    return w and w.pull and w.pull.number
  end

  test("settings: each bad field falls back on its own", function()
    local s = m.normalize_settings{ target = "nope", confirm = false, command = "  ", labels = { you = "human" } }
    eq(s.target, "tab"); eq(s.confirm, false); eq(s.command, "claude"); eq(s.labels, { build = "build", shape = "shape", you = "human" })
    eq(m.normalize_settings(nil), m.DEFAULTS); eq(m.normalize_settings("broken"), m.DEFAULTS)
  end)

  test("settings: a project's own section wins over the shared ones", function()
    local raw = { command = "agent", github = false, projects = { ["~/a/"] = { prompt = "A {id}" }, ["/b"] = { target = "copy", github = true } } }
    local a, b = m.settings_for(raw, "/me/a", "/me"), m.settings_for(raw, "/b", "/me")
    eq({ a.prompt, a.command, a.github, a.target }, { "A {id}", "agent", false, "tab" })
    eq({ b.prompt, b.command, b.github, b.target }, { m.DEFAULTS.prompt, "agent", true, "copy" })
    eq(m.settings_for(nil, "/b"), m.DEFAULTS); eq(m.settings_for({ projects = 5 }, "/b"), m.DEFAULTS)
  end)

  test("items: blockers and parent come from this item's own edges; odd ids are dropped", function()
    local out = m.parse_items{
      { id = "app-1", title = "A", priority = 0, status = "open", issue_type = "bug", dependencies = {
        { issue_id = "app-1", depends_on_id = "app-2", type = "blocks" }, { issue_id = "app-1", depends_on_id = "app-3", type = "related" },
        { issue_id = "app-1", depends_on_id = "app-9", type = "parent-child" }, { issue_id = "app-4", depends_on_id = "app-1", type = "blocks" } } },
      { id = "--force", title = "B" }, { id = "a\nb" } }
    eq(#out, 1); eq({ out[1].blockers, out[1].parent, out[1].priority, out[1].labels }, { { "app-2" }, "app-9", 0, {} })
    ok(not pcall(m.parse_items, nil))
  end)

  test("ids match as whole words, longest first", function()
    local ids = { "app-1", "app-1.2", "app-12" }
    eq(m.item_in("feat/app-1-login", ids), "app-1"); eq(m.item_in("APP-12-x", ids), "app-12"); eq(m.item_in("app-1.2-child", ids), "app-1.2")
    eq(m.item_in("app-1.3-child", ids), nil); eq(m.item_in("myapp-1", ids), nil); eq(m.item_in(nil, ids), nil); eq(m.item_in("app-1.", ids), "app-1")
  end)

  test("worktrees: bare and prunable ones are skipped", function()
    local text = "worktree /r\nHEAD a\nbranch refs/heads/main\n\nworktree /gone\nHEAD b\nprunable x\n\nworktree /r/w w\nHEAD c\ndetached\n"
    eq(m.parse_worktrees(text), { { path = "/r", branch = "main" }, { path = "/r/w w" } })
  end)

  test("a terminal joins its item by folder, or by tab name before a worktree exists", function()
    local work = m.join_work{ items = { item("app-1"), item("app-2"), item("app-3") }, worktrees = trees, terminals = {
      { block = "b1", label = "x", cwd = "/r/.worktrees/app-1-login/src", status = "working" },
      { block = "b2", label = "app-2 Title", cwd = "/r" }, { block = "b3", label = "app-3 Title", cwd = "/elsewhere" } } }
    eq(work["app-1"].tab.status, "working"); eq(work["app-2"].tab.block, "b2"); eq(work["app-3"], nil, "a tab in another project is not ours")
  end)

  test("a name Rex made up is no name", function()
    ok(not m.named("Window 1ff06d9a")); ok(not m.named("")); ok(m.named("Window seat")); ok(m.named("app-1"))
  end)

  test("with several terminals on an item, the most urgent agent wins", function()
    local terminals = map({ "idle", false, "blocked", "working" }, function(s) return { block = s or "none", cwd = trees[2].path, status = s or nil } end)
    eq(m.join_work{ items = { item("app-1") }, worktrees = trees, terminals = terminals }["app-1"].tab.block, "blocked")
  end)

  test("status: the most urgent record speaks for the terminal", function()
    eq(m.status_of{ { state = "working" }, { state = "blocked", id = "sub" }, { state = "done" } }.id, "sub")
    eq(m.status_of{ { state = "invented" } }, nil); eq(m.status_of(nil), nil)
  end)

  test("state: a person is needed before anything else; passed checks on a draft say nothing", function()
    local function p(checks, draft) return { number = 1, checks = checks, draft = draft or false } end
    eq(m.state_of{ tab = { status = "blocked" }, pull = p("failed") }.kind, "you"); eq(m.state_of{ tab = { status = "working" }, pull = p("failed") }.kind, "fail")
    eq(m.state_of{ tab = { status = "error" } }.text, "Agent failed"); eq(m.state_of{ tab = { status = "idle" }, pull = p("passed") }.text, "Checks passed")
    eq(m.state_of{ tab = { status = "idle" }, pull = p("passed", true) }.text, "Idle"); eq(m.state_of(nil).text, "No worktree or tab")
    eq(m.state_of{ tab = {} }.text, "Tab open, no agent")
  end)

  test("stages follow the worktree to the checks", function()
    eq(m.stages_of(nil), { "none", "none", "none", "none" }); eq(m.stages_of{ tree = {}, ahead = 2 }, { "done", "done", "none", "none" })
    eq(m.stages_of{ tree = {}, ahead = 2, pull = { checks = "running" } }, { "done", "done", "done", "run" })
  end)

  test("pull requests: check runs and commit statuses both count", function()
    local function of(rollup) return m.parse_pulls{ { url = url(1), headRefName = "b", number = 1, statusCheckRollup = rollup } }[1].checks end
    eq(of{}, nil); eq(of{ { status = "COMPLETED", conclusion = "SUCCESS" }, { state = "SUCCESS" } }, "passed")
    eq(of{ { status = "IN_PROGRESS", conclusion = "" }, { state = "SUCCESS" } }, "running"); eq(of{ { status = "IN_PROGRESS", conclusion = "" }, { state = "FAILURE" } }, "failed")
    eq(m.parse_pulls{ url = url(4), number = 4, state = "MERGED" }[1].state, "merged", "one from gh pr view")
  end)

  test("pr_url: only a web link to a pull request is kept, in one spelling", function()
    local function of(link) return m.parse_items{ { id = "a", metadata = { pr_url = link } } }[1].link end
    for _, s in ipairs{ url(7), url(7) .. "/files?w=1#x", " https://GitHub.com/O/r/pull/7/ " } do eq(of(s), url(7)) end
    for _, s in ipairs{ "--web", "7", "http://github.com/o/r/pull/7", "file:///o/r/pull/7", "javascript:alert(1)", "https://u:p" .. "@github.com/o/r/pull/7",
      "https://github.com/o/r/issues/7", "https://github.com/o/r/pull/7x", url(7) .. " --web", "x " .. url(7), 7, {} } do eq(of(s), nil, tostring(s)) end
    eq(m.parse_items{ { id = "a" } }[1].link, nil)
  end)

  test("pull requests: found by id in the branch, with or without a worktree", function()
    local merged = { pull(3, "app-1-login", "merged") }
    eq(pull_for(busy(), merged), 3); eq(pull_for(busy(), merged, trees), 3)
    eq(pull_for(busy(), { pull(4, "app-1.2-child", "merged"), pull(5, "app-12-x") }, trees, { item("app-1.2") }), nil)
    eq(pull_for(busy(), { pull(6, "odd") }, { trees[1], { path = "/w/app-1", branch = "odd" } }), 6)
  end)

  test("pull requests: with a worktree on a new branch, one from an earlier branch is earlier work", function()
    local again, old = { trees[1], { path = "/w/app-1-again", branch = "app-1-again" } }, pull(3, "app-1-login", "merged")
    local work = m.join_work{ items = { busy() }, worktrees = again, pulls = { old } }["app-1"]
    eq(work.pull, nil); eq(m.stages_of(work), { "done", "none", "none", "none" }); eq(m.state_of(work).text, "No tab open")
    eq(pull_for(busy(), { old, pull(4, "app-1-again") }, again), 4); eq(pull_for(busy(), { old, pull(4, "app-1-again", "merged") }, again), 4)
    eq(pull_for(busy{ link = url(3) }, { old }, again), 3, "pr_url names it"); eq(pull_for(busy(), { old }, { trees[1], { path = "/w/app-1" } }), 3, "no branch to go by")
  end)

  test("pull requests: an open one wins, then the newest; pr_url comes first", function()
    local b = "app-1-login"
    eq(pull_for(busy(), { pull(9, b, "merged"), pull(4, b), pull(5, b) }), 5); eq(pull_for(busy(), { pull(5, b), pull(4, b), pull(9, b, "merged") }), 5)
    eq(pull_for(busy(), { pull(2, b, "merged"), pull(9, b, "merged") }), 9); eq(pull_for(busy{ link = url(2) }, { pull(2, "other"), pull(9, b) }), 2)
    eq(pull_for(busy{ link = url(2) }, { pull(2, "other", "merged"), pull(9, b, "merged") }), 2)
    eq(pull_for(busy{ link = url(2) }, { pull(2, "other", "merged"), pull(9, b) }), 9, "a newer open one"); eq(pull_for(busy{ link = url(2) }, { pull(9, b) }), 9, "a link that can't be read")
  end)

  test("an old merge doesn't move a ready item to In progress", function()
    local items = { item("app-1") }
    eq(#m.sections(items, { ["app-1"] = true }, m.join_work{ items = items, worktrees = { trees[1] }, pulls = { pull(3, "app-1-login", "merged") } }).ready, 1)
  end)

  test("merged: says so and keeps its dots, after an agent that needs you or is working", function()
    local function w(status, checks) return { tab = status and { status = status }, pull = pull(1, "b", "merged", { checks = checks }) } end
    eq(map({ "blocked", "working", "done", "idle" }, function(s) return m.state_of(w(s)).text end), { "Needs you", "Working", "Merged", "Merged" })
    eq(m.state_of(w(nil)).text, "Merged"); eq(m.state_of(w("idle", "failed")).text, "Merged"); eq(m.stages_of(w(nil)), { "done", "done", "done", "done" })
  end)

  test("sections: bd decides what is ready; live work moves an item to In progress", function()
    local items = { item("a", { priority = 3 }), item("b", { priority = 1 }), item("c", { blockers = { "a" } }), item("d", { blockers = { "z" } }),
      item("e", { status = "in_progress" }), item("f"), item("z", { status = "closed" }), item("g", { type = "epic" }) }
    local s = m.sections(items, { a = true, b = true, f = true, g = true }, { f = { tree = {}, tab = { status = "blocked" } } })
    eq({ map(s.progress, id_of), map(s.ready, id_of), map(s.waiting, id_of), map(s.later, id_of) }, { { "f", "e" }, { "b", "a" }, { "c" }, { "d" } })
    eq(s.waiting[1].waits, { "a" })
  end)

  -- The sections of a board with app-1 in the given state, joined the way the board does it.
  local function board_of(over, o)
    local items = { item("app-1", over), item("app-2") }
    local terminals = o.cwd and { { block = "b1", label = o.label or "x", cwd = o.cwd, status = o.status or nil } } or {}
    return m.sections(items, { ["app-2"] = true }, m.join_work{ items = items, worktrees = o.worktrees or { trees[1] }, terminals = terminals })
  end
  local done = { status = "closed", closed = "2026-01-02T00:00:00Z" }

  test("finished: a closed item with an open tab is complete, whatever its agent is doing", function()
    for _, status in ipairs{ "idle", "done", "working", "blocked", false } do
      local s = board_of(done, { worktrees = trees, cwd = trees[2].path, status = status })
      eq({ #s.progress, s.finished[1].id, s.finished[1].state.text, s.finished[1].work.tab.block }, { 0, "app-1", "Complete", "b1" }, tostring(status))
    end
    eq(map(board_of(done, { cwd = "/r", label = "app-1 Title" }).finished, id_of), { "app-1" }, "a tab named after it")
  end)

  test("finished: it leaves with its tab, and a leftover worktree doesn't keep it", function()
    for _, w in ipairs{ trees, { trees[1] } } do local s = board_of(done, { worktrees = w }); eq({ s.progress, s.finished }, { {}, {} }) end
  end)

  test("finished: a tab outlives its removed worktree, for closed items only", function()
    for _, cwd in ipairs{ trees[2].path, "/w/app-1-login/src" } do
      eq(map(board_of(done, { cwd = cwd }).finished, id_of), { "app-1" })
      local s = board_of({}, { cwd = cwd }); eq({ s.progress, s.finished }, { {}, {} })
    end
    eq(board_of(done, { cwd = "/w/app-12-x" }).finished, {}); eq(board_of(done, { cwd = "/elsewhere", label = "app-1 Title" }).finished, {}, "a tab in another project is not ours")
  end)

  test("finished: last closed first", function()
    local items, work = {}, {}
    for n, d in ipairs{ "01", "03", "02" } do items[n] = item("app-" .. n, { status = "closed", closed = "2026-01-" .. d .. "T00:00:00Z" }); work["app-" .. n] = { tab = {} } end
    eq(map(m.sections(items, {}, work).finished, id_of), { "app-2", "app-3", "app-1" })
  end)

  test("neighbours: only open blockers, and both directions", function()
    local items = { item("e", { type = "epic" }), item("a", { parent = "e", blockers = { "x", "z" } }), item("b", { blockers = { "a" } }), item("x"), item("z", { status = "closed" }) }
    local n = m.neighbours(items, "a")
    eq({ n.parent.id, map(n.waits, id_of), map(n.unblocks, id_of) }, { "e", { "x" }, { "b" } }); eq(map(m.neighbours(items, "e").children, id_of), { "a" }); eq(m.neighbours(items, "gone").waits, {})
  end)

  test("build: the prompt is one argument, whatever the title holds", function()
    local s = m.normalize_settings{ command = "agent --model 'big one'", prompt = "Do {id}: {title} {other}" }
    local p = m.build_plan(item("app-1", { title = "it's $(rm) %1 {id} done" }), s, "/my repo")
    eq(p.argv, { "agent", "--model", "big one", "Do app-1: it's $(rm) %1 {id} done {other}" })
    eq(p.line, "cd '/my repo' && agent --model 'big one' 'Do app-1: it'\\''s $(rm) %1 {id} done {other}'"); ok(p.label:find("^app%-1 "))
  end)

  test("words", function()
    eq({ m.ago(nil, 0), m.ago(1, 30), m.ago(1, 301), m.ago(1, 7201), m.ago(1, 172801) }, { "", "now", "5m", "2h", "2d" })
    ok(m.bd_problem("Error: no beads database found\nHint"):find("bd init")); eq(m.bd_problem(""), "bd failed without saying why."); eq(m.bd_problem("one\ntwo"), "one")
    eq(m.fields{ design = " D ", notes = "" }, { { title = "Design", text = "D" } })
  end)

  local function rows(name, n) local out = {}; for i = 1, n do out[i] = item(name .. "-" .. i) end return out end
  local function drawn(entries) local out = {}; for _, e in ipairs(entries) do if e.kind == "row" then out[#out + 1] = e.item.id end end return out end

  test("list: only the rows on screen can be selected, and Show more counts what is hidden", function()
    local s = { progress = rows("p", 1), finished = {}, ready = rows("r", m.FIRST + 3), waiting = {}, later = rows("l", m.FIRST) }
    local shut = m.list_entries(s, {}); eq(#drawn(shut), 1 + m.FIRST + m.FIRST)
    local other = {}; for _, e in ipairs(shut) do if e.kind ~= "row" then other[#other + 1] = e.kind .. " " .. e.key end end
    eq(other, { "heading progress", "heading ready", "more ready", "heading later" }); eq(shut[2 + 1 + m.FIRST + 1].hidden, 3)
    local open = m.list_entries(s, { ready = true }); eq(#drawn(open), 1 + m.FIRST + 3 + m.FIRST); eq(open[2 + 1 + m.FIRST + 3 + 1].all, true)
    eq(m.list_entries({ progress = {}, finished = {}, ready = {}, waiting = {}, later = {} }, {}), {})
  end)

  test("filter: any part of the id or title, ignoring case", function()
    local i = item("app-12", { title = "Fix the Login (again)" })
    for _, text in ipairs{ "app-12", "P-1", "login", "THE LOG", "(again)", "  fix ", "", "  " } do eq(m.matches(i, text), true, text) end
    for _, text in ipairs{ "app-2", "log in", ".*", "bug" } do eq(m.matches(i, text), false, text) end
  end)

  test("filter: the list shows every match, with no Show more and no empty sections", function()
    local s = { progress = rows("p", 1), finished = rows("f", 1), ready = rows("r", m.FIRST + 3), waiting = {}, later = rows("l", m.FIRST) }
    local entries = m.list_entries(s, {}, "R-"); eq({ entries[1].key, entries[1].count, #entries }, { "ready", m.FIRST + 3, m.FIRST + 4 })
    eq(drawn(m.list_entries(s, {}, "f-1")), { "f-1" }); eq(m.list_entries(s, {}, "nothing like it"), {}); eq(m.list_entries(s, {}, "  "), m.list_entries(s, {}))
  end)
end
