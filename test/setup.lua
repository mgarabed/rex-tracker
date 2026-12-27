-- Runs the palette's actions with a Rex that isn't there. test/setup.test.js starts it with the path of this project's folder.
local root = arg[1]
local actions, bound, opened, queued, asked, clients, windows, answer, fails

-- Only what stable Rex has too: anything else, such as rex.fs, would stop the user's init.lua there.
rex = {
  bind = function(key) bound[#bound + 1] = key end,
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

-- Two of the ways to load it: the line for init.lua in the README, and a plugin manager's.
package.path = root .. "/lua/?.lua;" .. package.path
local function by_hand() require("rex_tracker.setup"){} end
local function by_manager() dofile(root .. "/init.lua").setup() end
local load = by_hand

-- Loads a file as Rex does. As measured there, its source is its path, without the "@" that plain Lua puts before it.
local function as_rex(path)
  local file = assert(io.open(path))
  local text = file:read("*a")
  file:close()
  return assert((loadstring or _G.load)(text, path))()
end

local function run(action, client, given)
  actions, bound, opened, queued, asked = {}, {}, {}, {}, {}
  load()
  assert(#bound == 0, "bound a key")
  return pcall(actions[action].run, { session_id = "s", block_id = given, client_id = client, origin = "palette" })
end

-- Runs both actions. They open the board from the pane `want`, and an iPad then goes to the tab `to` or to the new one.
local function opens(name, client, given, want, to)
  for _, action in ipairs{ "beads_board", "beads_board_tab" } do
    local ok, err = run(action, client, given)
    local where = name .. ", " .. action .. ": "
    assert(ok, where .. tostring(err))
    assert(#opened == 1, where .. "opened " .. #opened)
    local command, cwd = opened[1].layout.options.command, opened[1].layout.options.cwd
    local program = io.open(command[2])
    assert(command[1] == "node" and program, where .. "runs " .. command[1] .. " " .. command[2])
    program:close()
    assert(cwd == os.getenv("HOME") .. "/work/" .. want and command[3] == cwd, where .. "in " .. cwd)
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

-- A plugin manager's way adds the same two actions, and takes the same options.
load, clients = by_manager, { { client_id = "mac", info = { platform = "macos" } } }
opens("Mac, plugin manager", "mac", "a", "a")
local count = 0
for _ in pairs(actions) do count = count + 1 end
assert(count == 2, "added " .. count .. " actions")

-- So does an extension store's, which only runs a file.
load = function() dofile(root .. "/lua/rex_tracker/load.lua") end
opens("Mac, extension store", "mac", "a", "a")

-- All three again, with files loaded as Rex loads them.
local plain = dofile
dofile = as_rex
opens("Mac, plugin manager in Rex", "mac", "a", "a")
load = function() dofile(root .. "/lua/rex_tracker/setup.lua"){} end
opens("Mac, by hand in Rex", "mac", "a", "a")
load = function() dofile(root .. "/lua/rex_tracker/load.lua") end
opens("Mac, extension store in Rex", "mac", "a", "a")
dofile = plain

load = function() dofile(root .. "/init.lua").setup{ node = "/opt/node" } end
assert(run("beads_board", "mac", "a") and opened[1].layout.options.command[1] == "/opt/node")
local ok, err = pcall(dofile(root .. "/init.lua").setup, { key = "b" })
assert(not ok and err:find("key isn't an option", 1, true), tostring(err))
