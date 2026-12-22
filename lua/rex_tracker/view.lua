-- What the board shows, as lines of text. Takes the state board.lua keeps and returns { lines =, scroll = }. Each line is a
-- list of { text, style } spans, and may have `hit`, what a click on it means, and `selected`.
local model = require("rex_tracker.model")
local text = require("rex_tracker.text")

local M = {}

M.PREVIEW = 88 -- from this width the list has the selected item beside it
M.WIDE = 70 -- from this width an item in progress fits on one line
M.WALL = 100 -- from this width the wall has two columns

local TITLES = { progress = "In progress", finished = "Finished", ready = "Ready", waiting = "Waiting on others", later = "Later" }
local MARKS = { you = "!", fail = "✗", run = "●", done = "✓", idle = "–" }
local DOTS = { done = "●", run = "◐", fail = "✗", none = "○" }

local function add(list, line, extra)
  for k, v in pairs(extra or {}) do line[k] = v end
  list[#list + 1] = line
  return line
end

function M.dots(work)
  local out = ""
  for _, s in ipairs(model.stages_of(work)) do out = out .. DOTS[s] end
  return out
end

local function state_words(item, now)
  local ago = model.ago(item.state.since, now)
  return item.state.text .. (ago ~= "" and " " .. ago or "")
end

local function pull_words(work)
  local p = work and work.pull
  if not p then return "" end
  return (p.draft and "draft " or "") .. "#" .. tostring(p.number)
end

-- What tells two entries of the list apart, so the selection stays put when the list changes.
function M.key_of(entry) return entry.kind == "row" and entry.item.id or entry.kind == "more" and "more:" .. entry.key or nil end

-- ---- the list

local function row_lines(entry, s, width)
  local i, selected = entry.item, s.selected == M.key_of(entry)
  local bar = { selected and "▌" or " ", "cursor" }
  local title = text.line(i.title)
  if i.state then
    local style = i.state.kind
    if width >= M.WIDE then
      local pull = pull_words(i.work)
      return { text.compose(width, {
        bar, { MARKS[style] .. " ", style }, { i.id .. "  ", "dim" }, { title, selected and "bold" or nil, flex = true },
        { pull ~= "" and "  " .. pull or "", "dim", opt = true }, { "  " .. M.dots(i.work), "dim", opt = true }, { "  " .. state_words(i, s.now) .. " ", style },
      }, 24) }
    end
    return {
      text.compose(width, { bar, { MARKS[style] .. " ", style }, { i.id .. "  ", "dim" }, { title, selected and "bold" or nil, flex = true } }),
      text.compose(width, { bar, { "  " }, { state_words(i, s.now), style, flex = true }, { "  " .. pull_words(i.work), "dim", opt = true }, { "  " .. M.dots(i.work) .. " ", "dim", opt = true } }),
    }
  end
  local side = ""
  if entry.key == "waiting" and #i.waits > 0 then
    side = "waits on " .. i.waits[1] .. (#i.waits > 1 and " +" .. #i.waits - 1 or "")
  else side = model.hint_of(i, s.labels) or "" end
  return { text.compose(width, {
    bar, { "  " }, { i.id .. "  ", "dim" }, { title, selected and "bold" or nil, flex = true },
    { side ~= "" and "  " .. side or "", side == "you" and "you" or "dim", opt = true }, { "  P" .. i.priority .. " ", i.priority == 0 and "fail" or "dim" },
  }) }
end

local function notice(message, width)
  local out = {}
  for _, l in ipairs(rex.text.wrap(message, math.max(1, width - 2))) do out[#out + 1] = { { " " .. l, "dim" } } end
  return out
end

-- `follow` keeps the selected row on screen. Scrolling with the wheel turns it off.
function M.list(s, width, height)
  if not s.entries then return { lines = notice(s.problem or "Reading the items…", width), scroll = 0 } end
  if #s.entries == 0 then
    return { lines = notice(model.trim(s.filter or "") ~= "" and "No item matches." or "No open items.", width), scroll = 0 }
  end
  local lines, first, last = {}, nil, nil
  for n, e in ipairs(s.entries) do
    if e.kind == "heading" then
      if n > 1 then add(lines, {}) end
      add(lines, text.compose(width, { { " " .. TITLES[e.key], "heading" }, { "  " .. e.count, "dim", flex = true } }))
    else
      local mine = e.kind == "row" and row_lines(e, s, width) or { text.compose(width, {
        { s.selected == M.key_of(e) and "▌" or " ", "cursor" }, { "  " .. (e.all and "Show fewer" or "Show " .. e.hidden .. " more"), "key", flex = true } }) }
      if s.selected == M.key_of(e) then first, last = #lines + 1, #lines + #mine end
      for _, l in ipairs(mine) do add(lines, l, { hit = { kind = e.kind, key = M.key_of(e), section = e.key }, selected = s.selected == M.key_of(e) }) end
    end
  end
  local scroll = s.scroll or 0
  if s.follow and first then
    if first <= 3 then first = 1 end -- show the heading above the first row
    if last > scroll + height then scroll = last - height end
    if first <= scroll then scroll = first - 1 end
  end
  return M.window(lines, scroll, height)
end

function M.window(lines, scroll, height)
  scroll = math.max(0, math.min(scroll or 0, #lines - height))
  local out = {}
  for i = 1, math.min(height, #lines) do out[i] = lines[scroll + i] end
  return { lines = out, scroll = scroll, total = #lines }
end

-- ---- one item

local function neighbour(list, label, items, width)
  for n, i in ipairs(items) do
    if n > 8 then add(list, { { "           +" .. #items - 8 .. " more", "dim" } }); break end
    add(list, text.compose(width, { { n == 1 and label or (" "):rep(11), "dim" }, { i.id .. "  ", "key" }, { text.line(i.title), i.status == "closed" and "dim" or nil, flex = true }, { i.status == "closed" and "  closed" or "", "dim" } }),
      { hit = { kind = "item", key = i.id } })
  end
end

-- s: item (a row of the list or a plain item), data (what bd show gave), error, near (model.neighbours), now, labels
function M.detail_lines(s, width)
  local i, out, inner = s.item, {}, math.max(1, width - 1)
  if not i then return notice("This item is gone.", width) end
  local function put(line, extra) table.insert(line, 1, { " " }); return add(out, line, extra) end
  for _, l in ipairs(rex.text.wrap(text.line(i.title), inner)) do put{ { l, "bold" } } end
  local hint = model.hint_of(i, s.labels)
  put(text.compose(inner, { { ("%s · %s · P%d · %s%s"):format(i.id, text.line(i.type), i.priority, text.line((i.status:gsub("_", " "))), hint and " · " .. hint or ""), "dim" } }))
  put{}
  local mine = {}
  local w = i.work
  if i.state then add(mine, text.compose(inner, { { "State      ", "dim" }, { MARKS[i.state.kind] .. " " .. state_words(i, s.now), i.state.kind }, { "  " .. M.dots(w), "dim", opt = true } })) end
  if w and w.tab and w.tab.message and w.tab.message ~= "" then
    for n, l in ipairs(rex.text.wrap(text.line(w.tab.message), math.max(1, inner - 11))) do if n <= 3 then add(mine, { { (" "):rep(11) }, { l } }) end end
  end
  if w and w.tab then add(mine, text.compose(inner, { { "Tab        ", "dim" }, { (model.named(w.tab.label) and text.line(w.tab.label) or "unnamed") .. (w.tab.here and "" or "  in " .. text.line(w.tab.session_label or "another session")), "key" } }), { hit = { kind = "go", key = i.id } }) end
  if w and w.tree then add(mine, text.compose(inner, { { "Worktree   ", "dim" }, { text.line(w.tree.branch or w.tree.path) }, { w.ahead > 0 and ("  %d commit%s"):format(w.ahead, w.ahead == 1 and "" or "s") or "", "dim", opt = true } })) end
  if w and w.pull then add(mine, text.compose(inner, { { "Pull       ", "dim" }, { w.pull.url, "link" }, { "  " .. w.pull.state .. (w.pull.checks and ", checks " .. w.pull.checks or ""), "dim", opt = true } }))
  elseif i.link then add(mine, text.compose(inner, { { "Pull       ", "dim" }, { i.link, "link" } })) end
  local near = s.near or { waits = {}, unblocks = {}, children = {} }
  if near.parent then neighbour(mine, "Part of    ", { near.parent }, inner) end
  neighbour(mine, "Waits on   ", near.waits, inner)
  neighbour(mine, "Unblocks   ", near.unblocks, inner)
  neighbour(mine, "Contains   ", near.children, inner)
  for _, l in ipairs(mine) do put(l) end
  if #mine > 0 then put{} end
  if s.error then for _, l in ipairs(rex.text.wrap(text.line(s.error), inner)) do put{ { l, "fail" } } end
  elseif not s.data then put{ { "Reading…", "dim" } }
  else
    local fields = model.fields(s.data)
    if #fields == 0 then put{ { "No description.", "dim" } } end
    for n, f in ipairs(fields) do
      if n > 1 then put{} end
      put{ { f.title, "heading" } }
      for _, l in ipairs(text.flow(f.text, inner)) do put(l) end
    end
  end
  return out
end

-- ---- build

-- s.plan is model.build_plan's; s.note is a reason to think twice; s.failed is why the agent didn't start
function M.build_lines(s, width)
  local p, out, inner = s.plan, {}, math.max(1, width - 1)
  local function put(line) table.insert(line, 1, { " " }); add(out, line) end
  local function words(value, style)
    -- A command has no safe place to break, so it is cut at the edge, not at spaces.
    value = text.line(value)
    repeat
      local piece = rex.text.truncate(value, inner)
      if piece == "" then break end
      put{ { piece, style } }
      value = value:sub(#piece + 1)
    until value == ""
  end
  if s.failed then
    put{ { "The agent didn't start", "fail" } }
    for _, l in ipairs(rex.text.wrap(text.line(s.failed), inner)) do put{ { l } } end
    put{}
    put{ { "To start it yourself, press c to copy this line:", "dim" } }
    words(p.line, "code")
    return out
  end
  put{ { "Build " .. p.id, "bold" } }
  for _, l in ipairs(rex.text.wrap(text.line(s.title or ""), inner)) do put{ { l } } end
  if s.note then for _, l in ipairs(rex.text.wrap(text.line(s.note), inner)) do put{ { l, "you" } } end end
  put{}
  put{ { "Starts in a new background tab, in", "dim" } }
  words(p.folder)
  put{}
  put{ { "Runs", "dim" } }
  words(p.command, "code")
  return out
end

-- ---- the wall

-- s.tiles is a list of items with a tab; s.screens holds the text of each terminal by block id
function M.wall(s, width, height)
  if #s.tiles == 0 then return { lines = notice("No agents to show. The wall has the screen of every tab in progress.", width), scroll = 0 } end
  local across = width >= M.WALL and #s.tiles > 1 and 2 or 1
  local rows = math.ceil(#s.tiles / across)
  local tall = math.max(7, math.floor(height / rows))
  local wide = across == 1 and width or math.floor((width - 1) / 2)
  local lines, at = {}, 1
  for r = 1, rows do
    local row = {}
    for c = 1, across do
      local i = s.tiles[(r - 1) * across + c]
      local w = c == across and width - (across - 1) * (wide + 1) or wide
      local tile = {}
      if i then
        local on, hit = s.selected == i.id, { kind = "tile", key = i.id }
        if on then at = #lines + 1 end
        add(tile, text.compose(w, { { on and "▌" or " ", "cursor" }, { MARKS[i.state.kind] .. " ", i.state.kind }, { i.id .. "  ", "dim" }, { text.line(i.title), "bold", flex = true }, { "  " .. state_words(i, s.now) .. " ", i.state.kind, opt = true } }), { hit = hit })
        local screen = s.screens[i.work.tab.block]
        local shown = screen and text.tail(screen, tall - 2) or { "Reading…" }
        for _, l in ipairs(shown) do add(tile, text.compose(w, { { on and "▌" or " ", "cursor" }, { " " .. l, screen and "screen" or "dim", flex = true } }), { hit = hit }) end
      end
      while #tile < tall do add(tile, {}, { hit = tile[1] and tile[1].hit }) end
      row[c] = tile
    end
    for n = 1, tall do lines[#lines + 1] = across == 1 and row[1][n] or M.beside(row[1][n], row[2][n], wide, " ") end
  end
  local scroll = s.scroll or 0
  if s.follow then
    if at + tall - 1 > scroll + height then scroll = at + tall - 1 - height end
    if at <= scroll then scroll = at - 1 end
  end
  return M.window(lines, scroll, height)
end

-- Two lines side by side, the left one `wide` columns. `split` tells a click which one it is on.
function M.beside(left, right, wide, between)
  local out, used = { hit = left and left.hit, right = right and right.hit, split = wide }, 0
  for _, s in ipairs(left or {}) do out[#out + 1] = s; used = used + text.width(s[1]) end
  out[#out + 1] = { (" "):rep(wide - used) .. between, "dim" }
  for _, s in ipairs(right or {}) do out[#out + 1] = s end
  return out
end

-- ---- the whole block

-- The last word on width, for blocks too narrow for the parts above.
local function clip(line, width)
  local left = width
  for i = 1, #line do
    local s = left > 0 and text.fit(line[i][1], left) or ""
    line[i] = { s, line[i][2] }
    left = left - text.width(s)
  end
end

local HINTS = {
  list = { { "↵", "open" }, { "b", "build" }, { "g", "go to tab" }, { "w", "wall" }, { "/", "filter" }, { "r", "refresh" } },
  detail = { { "esc", "back" }, { "b", "build" }, { "g", "go to tab" }, { "↑↓", "scroll" }, { "c", "copy id" } },
  wall = { { "↵", "go to tab" }, { "esc", "back" }, { "↑↓", "choose" } },
  build = { { "↵", "start" }, { "c", "copy command" }, { "esc", "cancel" } },
  failed = { { "c", "copy" }, { "esc", "back" } },
  typing = { { "↵", "keep" }, { "esc", "clear" } },
}

function M.hints(which, width)
  local out, used = {}, 1
  for _, h in ipairs(HINTS[which]) do
    local wide = text.width(h[1] .. " " .. h[2]) + 2
    if used + wide > width + 2 then break end
    out[#out + 1] = { (used == 1 and " " or "  ") .. h[1], "key" }
    out[#out + 1] = { " " .. h[2], "dim" }
    used = used + wide
  end
  return out
end

local function header(s, width)
  local need, run = 0, 0
  for _, i in ipairs(s.sections and s.sections.progress or {}) do
    if i.state.kind == "you" then need = need + 1 elseif i.state.kind == "run" then run = run + 1 end
  end
  return text.compose(width, {
    { " " .. text.line(s.name or "Beads"), "bold", flex = true },
    { run > 0 and "  " .. run .. " working" or "", "run", opt = true }, { need > 0 and "  " .. need .. (need == 1 and " needs you" or " need you") or "", "you" }, { " " },
  }, 8)
end

-- s: mode ("list", "detail", "wall" or "build"), typing, filter, message, and what the parts above take.
-- `detail` is the state for detail_lines. Returns exactly `height` lines, and the scroll positions after limits.
function M.screen(s, width, height)
  local lines = { header(s, width) }
  local out = { lines = lines, scroll = s.scroll, detail_scroll = s.detail_scroll, wall_scroll = s.wall_scroll }
  if s.mode == "list" and (s.typing or model.trim(s.filter or "") ~= "") then
    lines[#lines + 1] = text.compose(width, { { " / ", "key" }, { text.line(s.filter) .. (s.typing and "▏" or ""), flex = true } })
  end
  if s.problem and s.entries then for _, l in ipairs(rex.text.wrap(text.line(s.problem), math.max(1, width - 2))) do lines[#lines + 1] = { { " " .. l, "fail" } } end end
  local room = math.max(0, height - #lines - 2)
  lines[#lines + 1] = {}
  local body
  if s.mode == "build" then body = M.window(M.build_lines(s.build, width), 0, room).lines
  elseif s.mode == "wall" then
    local w = M.wall({ tiles = s.tiles, screens = s.screens, selected = s.selected, now = s.now, scroll = s.wall_scroll, follow = s.follow }, width, room)
    body, out.wall_scroll = w.lines, w.scroll
  elseif s.mode == "detail" and width < M.PREVIEW then
    local d = M.window(M.detail_lines(s.detail, width), s.detail_scroll, room)
    body, out.detail_scroll = d.lines, d.scroll
  elseif width >= M.PREVIEW and s.entries and #s.entries > 0 then
    local wide = math.floor(width * 0.48)
    local l = M.list(s, wide, room)
    local d = s.detail and M.window(M.detail_lines(s.detail, width - wide - 1), s.detail_scroll, room) or { lines = {}, scroll = 0 }
    body, out.scroll, out.detail_scroll = {}, l.scroll, d.scroll
    for i = 1, room do body[i] = M.beside(l.lines[i], d.lines[i], wide, "│") end
  else
    local l = M.list(s, width, room)
    body, out.scroll = l.lines, l.scroll
  end
  for i = 1, room do lines[#lines + 1] = body[i] or {} end
  local which = s.typing and "typing" or s.mode == "build" and s.build.failed and "failed" or s.mode
  lines[#lines + 1] = s.message and text.compose(width, { { " " .. text.line(s.message), s.bad and "fail" or "done", flex = true } }) or M.hints(which, width)
  while #lines > height do table.remove(lines, math.max(1, #lines - 1)) end
  for _, l in ipairs(lines) do clip(l, width) end
  return out
end

return M
