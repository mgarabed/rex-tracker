-- Runs the palette's actions with a Rex that isn't there. test/setup.test.js starts it with the path of setup.lua.
local actions, opened, queued, asked, clients, windows, answer, fails

rex = {
  fs = { script_dir = function() return "/tracker/lua/rex_tracker" end },
  layout = { block = function(block) return block end },
  action = function(action) actions[action.name] = action end,
  call = function(method, args)
    if method == "client.list" then return clients and { clients = clients } end
    assert(args.session_id == "s")
    if method == "com.superlogical.terminal.title" then return { title = "title of " .. args.block_id } end
    assert(method == "com.superlogical.terminal.process", method)
    return args.block_id and args.block_id ~= "web" and { foreground = { cwd = os.getenv("HOME") .. "/work/" .. args.block_id } } or nil
  end,
  session = {
    view = function() if windows then return { windows = windows } end return nil, "no view" end,
    new_split = function(args) opened[#opened + 1] = args if fails then return nil, "no room" end return { block_ids = { "new" } } end,
    new_window = function(args) opened[#opened + 1] = args if fails then return nil, "no room" end return { window_id = "new", block_ids = { "new" } } end,
  },
  ui = { pick = function(question) asked[#asked + 1] = question return answer[1], answer[2], answer[3] end },
  client = { queue = function(action, args) queued[#queued + 1] = { action, args } end },
}

local function run(action, client, given)
  actions, opened, queued, asked = {}, {}, {}, {}
  dofile(arg[1]){}
  return pcall(actions[action].run, { session_id = "s", block_id = given, client_id = client, origin = "palette" })
end

-- Runs both actions. They open the board from the pane `want`, and an iPad then goes to the tab `to` or to the new one.
local function opens(name, client, given, want, to)
  for _, action in ipairs{ "beads_board", "beads_board_tab" } do
    local ok, err = run(action, client, given)
    local where = name .. ", " .. action .. ": "
    assert(ok, where .. tostring(err))
    assert(#opened == 1, where .. "opened " .. #opened)
    local cwd = opened[1].layout.options.cwd
    assert(cwd == os.getenv("HOME") .. "/work/" .. want and opened[1].layout.options.command[3] == cwd, where .. "in " .. cwd)
    assert(opened[1].anchor_id == (action == "beads_board" and want or nil), where .. "beside " .. tostring(opened[1].anchor_id))
    assert(#queued == (to and 1 or 0), where .. "went to " .. #queued)
    if to then
      assert(queued[1][1] == "session.select" and queued[1][2].session_id == "s", where .. "did " .. queued[1][1])
      assert(queued[1][2].window_id == (action == "beads_board" and to or "new"), where .. "went to " .. queued[1][2].window_id)
    end
  end
end

-- Runs both actions. They open nothing, with an error that contains `why`, or without one.
local function refuses(name, client, given, why)
  for _, action in ipairs{ "beads_board", "beads_board_tab" } do
    local ok, err = run(action, client, given)
    local where = name .. ", " .. action .. ": "
    if why then assert(not ok and tostring(err):find(why, 1, true), where .. tostring(err)) else assert(ok, where .. tostring(err)) end
    assert(#opened == (fails and 1 or 0) and #queued == 0, where .. "opened something")
  end
end

clients = {
  { client_id = "mac", info = { platform = "macos" } }, { client_id = "ipad", info = { platform = "ios" } },
  { client_id = "cli", info = { platform = "macos" } }, { client_id = "quiet" },
}
local one = { window_id = "window:1", label = "app-12 Login", focused_block_id = "a" }
local two = { window_id = "window:00c0ffee", label = "Window 00c0ffee", focused_block_id = "b" }
local three = { window_id = "window:3", label = "Window 12", focused_block_id = "c" }

-- An iPad on tab 2 is given the pane of tab 1.
windows, answer = { one, two, three }, { "window:00c0ffee" }
opens("iPad, tab chosen", "ipad", "a", "b", "window:00c0ffee")
assert(#asked == 1 and #asked[1].items == 3)
for i, want in ipairs{ { "app-12 Login", "~/work/a" }, { "title of b", "~/work/b" }, { "Window 12", "~/work/c" } } do
  local item = asked[1].items[i]
  assert(item.id == windows[i].window_id and item.title == want[1] and item.subtitle == want[2] and item.detail == "Tab " .. i, item.title .. " " .. item.subtitle)
end

answer = { nil, "cancelled" } refuses("iPad, question closed", "ipad", "a")
answer = { nil, "timeout" } refuses("iPad, no answer", "ipad", "a")
answer = { nil, "busy" } refuses("iPad, another question open", "ipad", "a", "busy")
answer = { nil, "failed", "a sentence" } refuses("iPad, question failed", "ipad", "a", "a sentence")

windows, answer = { two }, {}
opens("iPad, one tab", "ipad", "b", "b", "window:00c0ffee")
assert(#asked == 0, "asked about one tab")
fails = true refuses("iPad, no room", "ipad", "b", "no room") refuses("Mac, no room", "mac", "b", "no room") fails = false
windows = { { window_id = "window:4", focused_block_id = "web" } } refuses("iPad, not a terminal", "ipad", "web", "Open the board from a terminal")
windows = { { window_id = "window:5" } } refuses("iPad, a tab without panes", "ipad", nil, "Open the board from a terminal")
windows = nil refuses("iPad, no view", "ipad", "a", "no view")

-- Everyone else gets the pane Rex gives, and isn't asked or taken anywhere.
windows = { one, two, three }
opens("Mac", "mac", "a", "a")
opens("rex do", "cli", "a", "a")
opens("an app that doesn't say what it is", "quiet", "a", "a")
opens("an app the server doesn't list", "other", "a", "a")
opens("no app", nil, "a", "a")
assert(#asked == 0)
refuses("no pane", "mac", nil, "Open the board from a terminal")
clients = nil
opens("no list of apps", "ipad", "a", "a")
