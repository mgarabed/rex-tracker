-- What the boards share: each project's items, worktrees and pull requests, and every terminal in Rex. All of it is read
-- live and none is saved. Every block of a plugin runs in one Lua state, so two boards on a project share one read of it.
--
-- Rex stops a command when the callback that started it returns, and a block's keys wait while a callback does. Other
-- blocks carry on, though. So bd, git and gh run in helper blocks: ones no window shows, opened with the first board and
-- closed after the last. Rex's API can't be called in a coroutine or in pcall, so nothing here uses either around it.
local model = require("rex_tracker.model")
local text = require("rex_tracker.text")
local Pulls = require("rex_tracker.pulls")

local ITEMS_S, HIDDEN_S = 10, 60
local TERMINALS_S = 3 -- Rex says when an agent's state changes, but not when a tab closes
local STUCK_S = 90 -- a read that never came back is given up on after this
local TERMINAL = "com.superlogical.terminal"

local Store = { HELPER = "rex-tracker.beads.helper", boards = {}, screens = {} }
local projects, terminals, attached = {}, {}, {}
local terminals_at, soon = -math.huge, -math.huge
local now = rex.time.monotonic
local path = rex.exec.login_path()

-- ---- helpers

local helpers = {} -- by kind: { b =, asked = }
local queues = { items = {}, github = {} } -- GitHub can take seconds, so it has its own

local function run(argv, folder)
  return rex.exec(argv, { cwd = folder, env = { PATH = path }, timeout = 30 })
end

local function work(kind)
  local h = helpers[kind]
  if not (h and h.b) or h.busy then return end
  h.busy = true
  h.b:after(0, function()
    while #queues[kind] > 0 do table.remove(queues[kind], 1)() end
    h.busy = false
  end)
end

-- Runs `fn` in a helper. Never waits for it.
local function job(kind, fn)
  table.insert(queues[kind], fn)
  work(kind)
end

-- Opens the helpers that are missing. A block has to ask, because only its callback can call Rex.
function Store.ensure_helpers(session)
  for kind in pairs(queues) do
    local h = helpers[kind]
    if not h or not h.b and now() - h.asked > 5 then
      helpers[kind] = { asked = now() }
      local ok, err = rex.call("session.new_block", { session_id = session, flavor = Store.HELPER, options = { kind = kind, session = session }, label = "Beads helper" })
      if not ok then rex.log("rex-tracker: helper: " .. tostring(err)) end
    end
  end
end

function Store.helper_opened(b)
  local kind = b.options.kind
  local spare = not queues[kind] or helpers[kind] and helpers[kind].b
  if not spare then helpers[kind] = { b = b, asked = now() } end
  local alone = 0
  b:every(5, function()
    alone = next(Store.boards) and 0 or alone + 1
    if spare or alone > 3 then rex.call("block.close", { session_id = b.options.session, block_id = b.id }) else work(kind) end
  end)
  if not spare then work(kind) end
end

function Store.helper_closed(b)
  for kind, h in pairs(helpers) do if h.b and h.b.id == b.id then helpers[kind] = nil end end
end

local function redraw(p) for _, board in pairs(Store.boards) do if board.project == p then board.changed() end end end

local function decode(s)
  local ok, value = pcall(rex.json.decode, s)
  return ok and value or nil
end

-- ---- a project

local function join(p)
  if not p.items then return end
  p.work = model.join_work{ items = p.items, worktrees = p.worktrees, terminals = terminals, pulls = p.pulls:all(), ahead = p.ahead }
  p.sections = model.sections(p.items, p.ready, p.work)
end

local function bd(p, ...)
  local r = run({ "bd", "--readonly", ... }, p.main)
  if not r then return nil, "Couldn't run bd. Install beads and make sure bd is on your PATH." end
  if r.timed_out then return nil, "bd took too long to answer." end
  if r.code ~= 0 then return nil, model.bd_problem(text.clean(r.stderr ~= "" and r.stderr or r.stdout)) end
  local rows = decode(r.stdout)
  if type(rows) ~= "table" then return nil, "Couldn't read what bd printed." end
  return rows
end

local function read_worktrees(folder)
  local r = run({ "git", "worktree", "list", "--porcelain" }, folder)
  local trees = r and r.code == 0 and model.parse_worktrees(r.stdout) or {}
  return #trees > 0 and trees or { { path = folder } } -- no git: beads alone still works
end

local function count_commits(p)
  local ids, out, base = {}, {}, p.worktrees[1].branch
  for _, i in ipairs(p.items) do ids[#ids + 1] = i.id end
  for n = 2, #p.worktrees do
    local branch = p.worktrees[n].branch
    if base and branch and model.item_in(branch, ids) then
      local r = run({ "git", "rev-list", "--count", "refs/heads/" .. base .. "..refs/heads/" .. branch }, p.main)
      out[branch] = r and r.code == 0 and tonumber(model.trim(r.stdout)) or 0
    end
  end
  return out
end

-- The full text of the items the boards have open, when it isn't here or the item has changed.
local function read_details(p)
  for _, board in pairs(Store.boards) do
    local item = board.project == p and board.reading and p.by_id[board.reading]
    if item and (not p.details[item.id] or p.details[item.id].updated ~= item.updated) then
      local rows, err = bd(p, "show", item.id, "--json")
      p.details[item.id] = { data = rows and rows[1], error = not rows and err or nil, updated = item.updated }
      redraw(p)
    end
  end
end

local function read_pulls(p)
  if not p.settings.github or p.asking and now() - p.asking < STUCK_S then return end
  p.asking = now()
  job("github", function()
    local any = false
    for _, n in pairs(p.ahead) do any = any or n > 0 end
    p.pulls.busy = false
    p.pulls:read(function() join(p); return p.sections.progress end, any)
    p.asking = nil
    join(p); redraw(p)
  end)
end

function Store.refresh(p)
  if p.loading and now() - p.loading < STUCK_S then return end
  p.loading, p.read_at = now(), now()
  job("items", function()
    -- One at a time: bd locks its database, and someone else may be writing.
    local all, err = bd(p, "list", "--json", "--all", "-n", "0", "--brief")
    local ready
    if all then ready, err = bd(p, "ready", "--json", "-n", "0") end
    if ready then
      local worktrees = read_worktrees(p.main)
      p.items, p.ready, p.worktrees, p.problem, p.by_id = model.parse_items(all), model.parse_ids(ready), worktrees, nil, {}
      for _, i in ipairs(p.items) do p.by_id[i.id] = i end
      p.ahead = count_commits(p)
      join(p)
    else p.problem = err or "Couldn't read the items." end
    p.loading = nil
    redraw(p)
    if ready then read_pulls(p); read_details(p) end
  end)
end

-- Finds the project a folder is in, from any of its worktrees, and gives it to the board.
function Store.open(board, folder)
  job("items", function()
    local trees = read_worktrees(folder)
    local main = trees[1].path
    local p = projects[main]
    if not p then
      p = { main = main, name = model.basename(main), worktrees = trees, ahead = {}, details = {}, by_id = {}, read_at = -math.huge }
      p.settings = model.settings_for(rex.settings, main, os.getenv("HOME"))
      p.pulls = Pulls.new(function(args)
        local r = run({ "gh", unpack(args) }, main) -- no gh, no login or no GitHub remote: no pull requests
        return r and r.ok and decode(r.stdout) or nil
      end, now)
      projects[main] = p
    end
    board.project = p
    board.changed()
    if now() - p.read_at >= ITEMS_S then Store.refresh(p) end
  end)
end

function Store.read_detail(p) job("items", function() read_details(p) end) end

-- ---- Rex

-- Reads every terminal in every session: 16 of them take about 25 ms.
function Store.read_terminals(b)
  local list = rex.call("session.list", {})
  if not list then return end
  terminals_at = now()
  local found = {}
  for _, s in ipairs(list.sessions) do
    local id = s.session_id
    if not attached[id] then attached[id] = rex.call("session.attach", { session_id = id }) and true or nil end
    local view = rex.call("session.view", { session_id = id })
    if not view then attached[id] = nil end
    for _, w in ipairs(view and view.windows or {}) do
      for _, layer in ipairs(w.layers or {}) do
        for _, block in ipairs(layer.blocks or {}) do
          local board = Store.boards[block.block_id]
          if board then board.session, board.window, board.shown = id, w.window_id, w.window_id == view.active_window_id end
          if block.creator_name == TERMINAL then
            local at = { session_id = id, block_id = block.block_id, args = {} }
            local process = rex.call(TERMINAL .. ".process", at)
            local status = rex.call(TERMINAL .. ".program_status", at)
            local record = status and model.status_of(status.records)
            found[#found + 1] = {
              block = block.block_id, window = w.window_id, session = id, session_label = view.label, label = w.label,
              cwd = process and process.foreground and process.foreground.cwd or nil,
              status = record and record.state, message = record and record.msg,
              since = record and record.updated_at and rex.time.parse(record.updated_at) or nil,
            }
          end
        end
      end
    end
  end
  terminals = found
  for _, p in pairs(projects) do join(p); redraw(p) end
end

-- A terminal somewhere changed. Changes come in bursts, so one read a moment later covers them all.
function Store.terminal_changed(b)
  if now() < soon then return end
  soon = now() + 0.3
  b:after(0.3, function() Store.read_terminals(b) end)
end

-- Called by every board on a timer; the first to notice that something is due reads it for them all.
function Store.tick(b, board)
  if board.session then Store.ensure_helpers(board.session) end
  if now() - terminals_at >= (board.shown == false and ITEMS_S or TERMINALS_S) - 0.5 then Store.read_terminals(b) end
  local p = board.project
  if not p then return end
  local shown = false
  for _, other in pairs(Store.boards) do shown = shown or other.project == p and other.shown ~= false end
  if now() - p.read_at >= (shown and ITEMS_S or HIDDEN_S) - 1 then Store.refresh(p) end
end

-- A folder for a board that wasn't given one: that of a terminal in the same tab, or else the same session.
function Store.folder_near(board)
  local near
  for _, x in ipairs(terminals) do
    if x.cwd and x.window == board.window then return x.cwd end
    if x.cwd and x.session == board.session then near = near or x.cwd end
  end
  return near
end

function Store.read_screens(b, items)
  for _, i in ipairs(items) do
    local tab = i.work.tab
    local r = rex.call(TERMINAL .. ".format", { session_id = tab.session, block_id = tab.block, args = {} })
    if r then Store.screens[tab.block] = r.content end
  end
end

-- Starts a plan's agent in a background tab. `done` gets nil, or why it didn't start.
function Store.start(b, board, plan, done)
  local tab, err = rex.session.new_window{
    window_label = text.fit(text.line(plan.label), 80), focus = false,
    layout = rex.layout.block{ flavor = TERMINAL .. ".shell", options = { command = plan.argv, cwd = plan.folder } },
  }
  if not tab then return done(tostring(err)) end
  -- A command that can't start still opens a tab, so look at it a moment later.
  local at = { session_id = board.session, block_id = tab.block_ids[1], args = {} }
  b:after(2, function()
    local process = rex.call(TERMINAL .. ".process", at)
    local exit = process and process.last_exit
    if not process then done("It ended straight away, and its tab closed.")
    elseif exit then
      local screen = rex.call(TERMINAL .. ".format", at)
      local said = text.tail(screen and screen.content or "", 3)
      rex.call("session.close_window", { session_id = board.session, window_id = tab.window_id })
      done(#said > 0 and table.concat(said, " ") or "It ended with exit code " .. tostring(exit.exit_code) .. ".")
    else done(nil) end
    Store.read_terminals(b)
  end)
end

-- Shows a tab. Only an app can switch to another session, and only when the key or click came from it. rex.client.queue
-- raises an error otherwise, which Rex would draw over the board.
function Store.go(b, board, tab, say)
  local ok = rex.call("session.focus_block", { session_id = tab.session, block_id = tab.block })
  if not ok then
    say("That tab has closed.", true)
    return Store.read_terminals(b)
  end
  if tab.session == board.session then return end
  local asked = pcall(rex.client.queue, "session.select", { session_id = tab.session, window_id = tab.window })
  if not asked then say("It's in the session " .. text.line(tab.session_label) .. ", on its active tab.") end
end

return Store
