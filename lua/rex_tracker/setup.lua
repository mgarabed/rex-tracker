-- For init.lua: require("rex_tracker.setup"){}. Adds two actions to the command palette that open the board on the
-- project of the pane you are in. `node` can be the full path of Node, for when Rex doesn't find it.
--
-- The shell is interactive so that Node, bd, git and gh are found where they are in the user's own terminal.
local TERMINAL = "com.superlogical.terminal"
local program = rex.fs.script_dir() .. "/../../bin/rex-tracker.js"

return function(options)
  for name in pairs(options or {}) do
    if name ~= "node" then error("rex-tracker: " .. tostring(name) .. " isn't an option of setup. Settings are in ~/.config/rex-tracker/settings.json", 0) end
  end
  local function layout(ctx)
    local at = ctx.block_id and rex.call(TERMINAL .. ".process", { session_id = ctx.session_id, block_id = ctx.block_id, args = {} })
    local folder = at and at.foreground and at.foreground.cwd
    if not folder then error("Open the board from a terminal in your project.", 0) end
    return rex.layout.block{ flavor = TERMINAL .. ".shell", options = { command = { options and options.node or "node", program, folder }, cwd = folder, interactive = true } }
  end
  local function action(name, title, open)
    rex.action{
      name = name, title = title, category = "Beads", keywords = "tracker items issues tasks",
      run = function(ctx)
        local ok, err = open(ctx)
        if not ok then error(err, 0) end
      end,
    }
  end
  action("beads_board", "Beads Board Beside This Pane", function(ctx)
    return rex.session.new_split{ anchor_id = ctx.block_id, direction = "horizontal", side = "after", ratio = 0.6, focus = true, layout = layout(ctx) }
  end)
  action("beads_board_tab", "Beads Board in a New Tab", function(ctx)
    return rex.session.new_window{ window_label = "Beads", focus = true, layout = layout(ctx) }
  end)
end
