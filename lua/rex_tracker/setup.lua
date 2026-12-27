-- For init.lua: require("rex_tracker.setup"){}. Adds two actions to the command palette that open the board on the
-- project of the pane you are in. `node` can be the full path of Node, for when Rex doesn't find it.
--
-- The shell is interactive so that Node, bd, git and gh are found where they are in the user's own terminal.
local TERMINAL = "com.superlogical.terminal"
-- This file's folder. rex.fs.script_dir gives it too, but stable Rex (Server 1.0.1) doesn't have that, and an error here stops
-- the user's whole init.lua. In Rex the source is the file's path; plain Lua puts an "@" before it.
local here = debug.getinfo(1, "S").source:match("^@?(.*)[/\\]")
local program = here .. "/../../bin/rex-tracker.js"

local function folder(session, block)
  local at = block and rex.call(TERMINAL .. ".process", { session_id = session, block_id = block, args = {} })
  return at and at.foreground and at.foreground.cwd
end

-- What to call a tab: its label, or its terminal's title when it has none. Rex then gives it one made from its id, such as
-- "Window 1a2b3c4d".
local function name(session, window)
  local label = window.label or ""
  local made = label:match("^Window (%x+)$")
  if label ~= "" and not (made and window.window_id:sub(-#made) == made) then return label end
  local at = rex.call(TERMINAL .. ".title", { session_id = session, block_id = window.focused_block_id, args = {} })
  return at and at.title and at.title ~= "" and at.title or "Terminal"
end

local function ios(ctx)
  local list = ctx.client_id and rex.call("client.list", {})
  for _, client in ipairs(list and list.clients or {}) do
    if client.client_id == ctx.client_id then return client.info ~= nil and client.info.platform == "ios" end
  end
  return false
end

-- Asks which tab, and returns its focused pane and its id, or nothing when the question was closed. With one tab it doesn't ask.
-- Rex only lets an action ask from functions it calls directly, so not through pcall.
local function choose(ctx, question)
  local view, err = rex.session.view{ session_id = ctx.session_id }
  if not view then error(err, 0) end
  local home, panes, items = os.getenv("HOME"), {}, {}
  for i, window in ipairs(view.windows or {}) do
    if window.focused_block_id then
      local at = folder(ctx.session_id, window.focused_block_id)
      local short = at and home and (at .. "/"):sub(1, #home + 1) == home .. "/" and "~" .. at:sub(#home + 1) or at
      panes[window.window_id] = window.focused_block_id
      items[#items + 1] = { id = window.window_id, title = name(ctx.session_id, window), subtitle = short, detail = "Tab " .. i, icon = "terminal" }
    end
  end
  if #items == 0 then error("Open the board from a terminal in your project.", 0) end
  local tab = items[1].id
  if #items > 1 then
    local why, detail
    tab, why, detail = rex.ui.pick{ title = question, placeholder = "Filter tabs", items = items }
    if not tab then
      if why == "cancelled" or why == "timeout" then return end
      error("Rex couldn't ask which tab: " .. (detail or why), 0)
    end
  end
  return panes[tab], tab
end

return function(options)
  for name in pairs(options or {}) do
    if name ~= "node" then error("rex-tracker: " .. tostring(name) .. " isn't an option of setup. Settings are in ~/.config/rex-tracker/settings.json", 0) end
  end
  local function layout(ctx, from)
    local cwd = folder(ctx.session_id, from)
    if not cwd then error("Open the board from a terminal in your project.", 0) end
    return rex.layout.block{ flavor = TERMINAL .. ".shell", options = { command = { options and options.node or "node", program, cwd }, cwd = cwd, interactive = true } }
  end
  -- `open` gets the pane to open the board from, and returns what Rex says it made.
  --
  -- Rex for iOS (seen in 1.0.4) gives the focused pane of the server's active tab, which often isn't the tab on its screen, and
  -- nothing in Rex says which one is. So there the action asks, and then has the app go to the board. Remove this once Rex
  -- for iOS gives the right pane.
  local function action(name, title, question, open)
    rex.action{
      name = name, title = title, category = "Beads", keywords = "tracker items issues tasks",
      run = function(ctx)
        local asks = ios(ctx)
        local from, tab = ctx.block_id, nil
        if asks then
          from, tab = choose(ctx, question)
          if not from then return end
        end
        local made, err = open(ctx, from)
        if not made then error(err, 0) end
        if asks then rex.client.queue("session.select", { session_id = ctx.session_id, window_id = made.window_id or tab }) end
      end,
    }
  end
  action("beads_board", "Beads Board", "Open the board in which tab?", function(ctx, from)
    return rex.session.new_split{ anchor_id = from, direction = "horizontal", side = "after", ratio = 0.6, focus = true, layout = layout(ctx, from) }
  end)
  action("beads_board_tab", "Beads Board in a New Tab", "Open the board on the project of which tab?", function(ctx, from)
    return rex.session.new_window{ window_label = "Beads", focus = true, layout = layout(ctx, from) }
  end)
end
