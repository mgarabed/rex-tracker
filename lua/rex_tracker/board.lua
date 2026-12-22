-- The block: keys, mouse, timers and drawing. rex.plugin loads this; see setup.lua.
local model = require("rex_tracker.model")
local text = require("rex_tracker.text")
local view = require("rex_tracker.view")
local Store = require("rex_tracker.store")

-- The terminal's own 16 colours, so the board matches any theme.
local STYLES = {
  bold = { bold = true }, dim = { dim = true }, heading = { fg = "cyan", bold = true }, cursor = { fg = "cyan", bold = true },
  key = { fg = "cyan" }, code = { fg = "magenta" }, you = { fg = "yellow", bold = true }, fail = { fg = "red", bold = true },
  run = { fg = "blue" }, done = { fg = "green" }, idle = { dim = true }, screen = { dim = true },
}
local paint = {}
for name, style in pairs(STYLES) do paint[name] = rex.tui.style(style) end

local function span(s)
  if s[2] == "link" then return rex.tui.style{ fg = "cyan", underline = true, link = s[1] }(s[1]) end
  local style = paint[s[2]]
  return style and style(s[1]) or s[1]
end

-- ---- what a board remembers. b.state is kept when Rex reloads its configuration, so the place in the list is too.

local function board_of(b) return Store.boards[b.id] end

local function keep(b, m)
  b.state.mode, b.state.selected, b.state.filter = m.mode == "build" and "list" or m.mode, m.selected, m.filter
end

local function say(b, m, message, bad)
  m.message, m.bad, m.said = message, bad, (m.said or 0) + 1
  local mine = m.said
  b:after(6, function() if m.said == mine then m.message = nil; b:redraw() end end)
  b:redraw()
end

local function tiles_of(m)
  local out, sections = {}, m.project and m.project.sections
  for _, key in ipairs{ "progress", "finished" } do
    for _, i in ipairs(sections and sections[key] or {}) do if i.work and i.work.tab then out[#out + 1] = i end end
  end
  return out
end

-- The rows that can be selected, in order, as keys.
local function stops(m)
  local out = {}
  if m.mode == "wall" then for _, i in ipairs(tiles_of(m)) do out[#out + 1] = i.id end return out end
  for _, e in ipairs(m.entries or {}) do local key = view.key_of(e); if key then out[#out + 1] = key end end
  return out
end

-- Brings the entries up to date and keeps the selection on something that is shown.
local function settle(m)
  local p = m.project
  if not (p and p.sections) then return end
  m.entries = model.list_entries(p.sections, m.expanded, m.filter)
  if m.mode == "detail" then return end
  local list, found = stops(m), false
  for _, key in ipairs(list) do found = found or key == m.selected end
  if not found then m.selected = list[math.min(m.position or 1, #list)]; m.follow = true end
  for n, key in ipairs(list) do if key == m.selected then m.position = n end end
end

-- The selected item, as a row of the list when it is in one.
local function chosen(m)
  local p = m.project
  if not (p and p.sections and m.selected) then return nil end
  for _, key in ipairs(model.SECTIONS) do for _, i in ipairs(p.sections[key]) do if i.id == m.selected then return i end end end
  return p.by_id[m.selected]
end

local function select(b, m, key)
  if m.selected ~= key then m.selected, m.detail_scroll = key, 0 end
  m.follow = true
  settle(m); keep(b, m)
  local item = chosen(m)
  local reading = item and (m.mode == "detail" or (m.width or 0) >= view.PREVIEW) and item.id or nil
  if reading ~= m.reading then
    m.reading = reading
    if reading then Store.read_detail(m.project) end
  end
  b:redraw()
end

local function move(b, m, by)
  local list = stops(m)
  if #list == 0 then return end
  local at = 1
  for n, key in ipairs(list) do if key == m.selected then at = n end end
  select(b, m, list[math.max(1, math.min(#list, at + by))])
end

local function show(b, m, mode)
  m.mode, m.message, m.follow = mode, nil, true
  if mode == "wall" then settle(m); Store.read_screens(b, tiles_of(m)) end
  select(b, m, m.selected)
end

-- ---- actions

local function toggle(b, m, section) m.expanded[section] = not m.expanded[section]; select(b, m, m.selected) end

local function open(b, m)
  local section = m.selected and m.selected:match("^more:(.+)$")
  if section then return toggle(b, m, section) end
  if chosen(m) then m.detail_scroll = 0; show(b, m, "detail") end
end

local function go(b, m)
  local item = chosen(m)
  local tab = item and item.work and item.work.tab
  if not tab then return say(b, m, "No tab is open for this item.", true) end
  Store.go(b, m, tab, function(message, bad) say(b, m, message, bad) end)
end

local function start(b, m)
  local plan = m.build.plan
  if m.starting then return end
  m.starting, m.mode = true, m.build.from
  say(b, m, "Starting " .. plan.id .. "…")
  Store.start(b, m, plan, function(failed)
    m.starting = false
    if failed then m.build, m.mode, m.message = { plan = plan, failed = failed, from = m.mode == "build" and "list" or m.mode }, "build", nil; b:redraw()
    else say(b, m, "Started " .. plan.id .. " in a background tab.") end
  end)
end

local function copy(b, m, what, message) b:copy(what); say(b, m, message) end

local function build(b, m)
  local item, p = chosen(m), m.project
  if not item or m.starting then return end
  if item.status == "closed" then return say(b, m, item.id .. " is closed.", true) end
  local plan = model.build_plan({ id = item.id, title = text.line(item.title) }, p.settings, p.main)
  if p.settings.target == "copy" then return copy(b, m, plan.line, "Copied the command for " .. item.id .. ".") end
  local waits, note = model.neighbours(p.items, item.id).waits, nil
  if item.work and item.work.tab then note = "It already has a tab open."
  elseif #waits > 0 then note = "It still waits on " .. waits[1].id .. (#waits > 1 and " and " .. #waits - 1 .. " more" or "") .. "." end
  m.build = { plan = plan, title = item.title, note = note, from = m.mode }
  if not p.settings.confirm and not note then return start(b, m) end
  m.mode, m.message = "build", nil
  b:redraw()
end

-- ---- keys and mouse

local function typed(b, m, k)
  if k.key == "enter" then m.typing = false
  elseif k.key == "esc" then m.typing, m.filter = false, ""
  elseif k.key == "backspace" then m.filter = m.filter:gsub("[%z\1-\127\194-\244][\128-\191]*$", "")
  elseif k.key == "ctrl+u" then m.filter = ""
  elseif k.key == "up" then return move(b, m, -1)
  elseif k.key == "down" then return move(b, m, 1)
  elseif k.text and not k.text:find("%c") then m.filter = m.filter .. k.text
  else return end
  select(b, m, m.selected)
end

local STEPS = { up = -1, k = -1, down = 1, j = 1, pageup = -10, pagedown = 10, home = -1e6, ["end"] = 1e6 }

local function key(b, k)
  local m = board_of(b)
  if not m then return end
  if m.typing then return typed(b, m, k) end
  local name = k.key
  if m.mode == "build" then
    if name == "esc" or name == "q" then m.mode = m.build.from; b:redraw()
    elseif name == "c" then copy(b, m, m.build.plan.line, "Copied the command.")
    elseif name == "enter" and not m.build.failed then start(b, m) end
    return
  end
  local step = STEPS[name]
  if step and m.mode == "detail" then m.detail_scroll = math.max(0, (m.detail_scroll or 0) + step); return b:redraw() end
  if step then return move(b, m, step) end
  if name == "enter" then if m.mode == "wall" then go(b, m) elseif m.mode == "list" then open(b, m) end
  elseif name == "esc" or name == "q" then
    if m.mode ~= "list" then show(b, m, "list")
    elseif m.filter ~= "" then m.filter = ""; select(b, m, m.selected) end
  elseif name == "b" then build(b, m)
  elseif name == "g" then go(b, m)
  elseif name == "w" then show(b, m, m.mode == "wall" and "list" or "wall")
  elseif name == "/" then m.mode, m.typing = "list", true; b:redraw()
  elseif name == "c" then local i = chosen(m); if i then copy(b, m, i.id, "Copied " .. i.id .. ".") end
  elseif name == "r" and m.project then Store.refresh(m.project); Store.read_terminals(b); say(b, m, "Refreshing…") end
end

local function mouse(b, ev)
  local m = board_of(b)
  if not m then return end
  local line = m.drawn and m.drawn[ev.y]
  local right = line and line.split and ev.x > line.split
  if ev.kind == "wheel" then
    local by = (ev.dy or 0) > 0 and 3 or -3
    if m.mode == "detail" and not (line and line.split) or right then m.detail_scroll = math.max(0, (m.detail_scroll or 0) + by)
    elseif m.mode == "wall" then m.wall_scroll, m.follow = math.max(0, (m.wall_scroll or 0) + by), false
    else m.scroll, m.follow = math.max(0, (m.scroll or 0) + by), false end
    return b:redraw()
  end
  if ev.kind ~= "press" or (ev.button and ev.button ~= "left") or not line or m.mode == "build" then return end
  local hit = line.hit
  if right then hit = line.right end
  if not hit then return end
  local again = m.selected == hit.key
  if hit.kind == "more" then m.selected = hit.key; toggle(b, m, hit.section)
  elseif hit.kind == "item" then select(b, m, hit.key); open(b, m)
  elseif hit.kind == "go" then go(b, m)
  else
    select(b, m, hit.key)
    if again then if hit.kind == "tile" then go(b, m) else open(b, m) end end
  end
end

-- ---- the block type

local function changed_terminal(b) Store.terminal_changed(b) end

rex.block_type{
  name = "rex-tracker.beads.board",
  title = "Beads board",
  description = "The beads items of a project, and the agents working on them.",
  options = { dir = "string?" },

  create = function(b)
    local kept = b.state
    local m = {
      mode = kept.mode or "list", selected = kept.selected, filter = kept.filter or "", expanded = {}, follow = true,
      changed = function() b:redraw() end,
    }
    Store.boards[b.id] = m
    b:after(0, function()
      Store.read_terminals(b)
      Store.ensure_helpers(m.session or rex.session.view{}.session_id)
      local folder = b.options.dir or Store.folder_near(m)
      if folder then Store.open(m, folder) else m.problem = "No project folder. Open the board from a pane that is in one."; b:redraw() end
    end)
    b:every(3, function()
      Store.tick(b, m)
      if m.mode == "wall" and m.shown ~= false then Store.read_screens(b, tiles_of(m)); b:redraw() end
    end)
    b:every(1, function()
      if m.project and not m.titled then m.titled = true; b:set_title("Beads: " .. text.line(m.project.name)) end
      -- A pane that grows wide enough for the preview, or a first read, has an item to open.
      if m.project and m.project.sections then
        local item = chosen(m)
        if item and item.id ~= m.reading and (m.mode == "detail" or (m.width or 0) >= view.PREVIEW) then select(b, m, m.selected) end
      end
    end)
  end,
  close = function(b) Store.boards[b.id] = nil end,

  key = key,
  on = {
    mouse = mouse,
    focus = function(b) local m = board_of(b); if m then Store.tick(b, m) end end,
    ["terminal.program_status_changed"] = changed_terminal,
    ["terminal.process_changed"] = changed_terminal,
  },

  draw = function(b, f)
    local m = board_of(b)
    if not m then return end
    m.width = f.width
    settle(m)
    local p, item = m.project, chosen(m)
    if item and item.work and item.work.tab then item.work.tab.here = item.work.tab.session == m.session end
    local labels = p and p.settings.labels or model.DEFAULTS.labels
    local held = item and p.details[item.id]
    local out = view.screen({
      mode = m.mode, typing = m.typing, filter = m.filter, message = m.message, bad = m.bad, now = rex.time.now(), labels = labels,
      name = p and p.name, problem = p and p.problem or m.problem, sections = p and p.sections, entries = m.entries,
      selected = m.selected, follow = m.follow, scroll = m.scroll, detail_scroll = m.detail_scroll, wall_scroll = m.wall_scroll,
      tiles = m.mode == "wall" and tiles_of(m) or {}, screens = Store.screens, build = m.build,
      detail = (item or m.mode == "detail") and { item = item, data = held and held.data, error = held and held.error,
        near = item and model.neighbours(p.items, item.id), now = rex.time.now(), labels = labels } or nil,
    }, f.width, f.height)
    m.scroll, m.detail_scroll, m.wall_scroll, m.drawn = out.scroll, out.detail_scroll, out.wall_scroll, out.lines
    for y, line in ipairs(out.lines) do
      local x = 1
      for _, s in ipairs(line) do if s[1] ~= "" then x = f:print(x, y, span(s)) end end
    end
  end,
}

-- Runs the boards' commands. See store.lua.
rex.block_type{
  name = Store.HELPER,
  title = "Beads board helper",
  description = "Runs bd, git and gh for the beads boards. It opens and closes by itself.",
  options = { kind = "string", session = "string" },
  create = Store.helper_opened,
  close = Store.helper_closed,
  draw = function(_, f) f:print(1, 1, "This block runs commands for the beads boards.") end,
}
