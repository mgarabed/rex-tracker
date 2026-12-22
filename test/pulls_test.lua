local model = require("rex_tracker.model")
local Pulls = require("rex_tracker.pulls")

local function url(n, repo) return ("https://github.com/o/%s/pull/%d"):format(repo or "r", n) end
local function pr(number, branch, state, repo) return { number = number, headRefName = branch, state = state or "OPEN", isDraft = false, url = url(number, repo) } end

return function(test, t)
  local eq = t.eq

  -- A board with a pretend GitHub. `hub` is what it answers (false: gh fails); `read` returns the calls that were made.
  local function board(...)
    local hub, calls, now, all = { open = {}, merged = {}, view = {} }, {}, 1e6, {}
    for n, i in ipairs{ ... } do
      all[n] = { id = i.id, title = "", priority = 2, labels = {}, blockers = {}, status = i.status or "in_progress", link = i.link }
    end
    local pulls = Pulls.new(function(args)
      local kind = args[2] == "view" and "view" or model.item_in("merged", args) and "merged" or "open"
      calls[#calls + 1] = kind == "view" and "view " .. args[3] or kind
      eq(args[#args]:find("statusCheckRollup") ~= nil, kind ~= "merged")
      if kind == "view" then return hub.view[args[3]] end
      return hub[kind] or nil
    end, function() return now end)
    local function rows() return model.sections(all, {}, model.join_work{ items = all, worktrees = { { path = "/r", branch = "main" } }, pulls = pulls:all() }).progress end
    return {
      hub = hub,
      read = function(seconds) now = now + (seconds or 0); calls = {}; pulls:read(rows); return calls end,
      says = function() return rows()[1].state.text end,
      pull = function() local w = rows()[1].work; return w and w.pull end,
    }
  end

  test("nothing in progress: GitHub isn't asked", function() eq(board({ id = "app-1", status = "open" }).read(), {}) end)

  test("no worktree: a merged one is found, remembered and not looked up again", function()
    local b = board{ id = "app-1" }
    b.hub.merged = { pr(3, "app-1-x", "MERGED") }
    eq(b.read(), { "open", "merged" }); eq(b.says(), "Merged")
    b.hub.merged = {}
    eq(b.read(10), {}); eq(b.read(600), { "open" }); eq(b.pull().url, url(3))
  end)

  test("no pull request yet: open ones every minute, merged ones every five", function()
    local b = board{ id = "app-1" }
    eq(b.read(), { "open", "merged" }); eq(b.read(59), {}); eq(b.read(1), { "open" }); eq(b.read(239), { "open" }); eq(b.read(1), { "merged" })
  end)

  test("a known one that leaves the open list is looked for straight away", function()
    local b = board({ id = "app-1" }, { id = "app-2" })
    b.hub.open = { pr(3, "app-1-x") }; b.read()
    b.hub.open = false
    eq(b.read(60), { "open" }, "a failed call doesn't mean it left"); eq(b.pull().number, 3)
    b.hub.open, b.hub.merged = {}, false
    eq(b.read(60), { "open", "merged" })
    b.hub.merged = { pr(3, "app-1-x", "MERGED") }
    eq(b.read(60), { "open", "merged" }, "asked again after a failure"); eq(b.says(), "Merged"); eq(b.read(60), { "open" })
  end)

  test("closed without merging isn't merged", function()
    local b = board{ id = "app-1", link = url(3) }
    b.hub.open = { pr(3, "app-1-x") }; b.read()
    b.hub.open, b.hub.view[url(3)] = {}, pr(3, "app-1-x", "CLOSED")
    eq(b.read(60), { "open", "merged", "view " .. url(3) }); eq(b.pull(), nil); eq(b.says(), "No worktree or tab"); eq(b.read(10), {})
  end)

  test("pr_url outside the lists is looked up alone, and a merge only once", function()
    local far = url(8, "other")
    local b = board{ id = "app-1", link = far }
    b.hub.view[far] = pr(8, "any", "OPEN", "other")
    eq(b.read(), { "open", "merged", "view " .. far }); eq(b.pull().number, 8); eq(b.read(30), {})
    b.hub.view[far] = pr(8, "any", "MERGED", "other")
    eq(b.read(30), { "open", "view " .. far }); eq(b.says(), "Merged"); eq(b.read(6000), { "open" })
  end)

  test("pr_url in a list needs no lookup; one that can't be read waits five minutes", function()
    local b = board{ id = "app-1", link = url(3) }
    b.hub.open = { pr(3, "odd") }
    eq(b.read(), { "open" })
    local c = board{ id = "app-1", link = url(4) }
    eq(c.read(), { "open", "merged", "view " .. url(4) }); eq(c.read(299), { "open" }); eq(c.read(1), { "merged", "view " .. url(4) })
  end)

  test("pr_url on an unknown site is never asked for; the project's own site is", function()
    for _, host in ipairs{ "evil.example", "github.com.evil.example", "github.com:8443", "x.ghe.com" } do
      eq(board({ id = "app-1", link = "https://" .. host .. "/o/r/pull/9" }).read(), { "open", "merged" }, host)
    end
    local function own(n) return "https://git.example/o/r/pull/" .. n end
    local b = board{ id = "app-1", link = own(9) }
    local other, mine = pr(3, "other", "MERGED"), pr(9, "any", "MERGED"); other.url, mine.url = own(3), own(9)
    b.hub.merged, b.hub.view[own(9)] = { other }, mine
    eq(b.read(), { "open", "merged", "view " .. own(9) }); eq(b.says(), "Merged")
  end)
end
