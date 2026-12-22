-- For init.lua: require("rex_tracker.setup")(settings). Adds the block and two actions to the command palette.
local BLOCK = "rex-tracker.beads.board"

local function layout(ctx)
  local at = ctx.block_id and rex.call("com.superlogical.terminal.process", { session_id = ctx.session_id, block_id = ctx.block_id, args = {} })
  local folder = at and at.foreground and at.foreground.cwd -- nil when the pane isn't a terminal; the board then looks around it
  return rex.layout.block{ flavor = BLOCK, options = { dir = folder } }
end

return function(settings)
  rex.plugin{ name = "rex-tracker", module = "rex_tracker.board", settings = settings or {} }
  rex.action{
    name = "beads_board", title = "Beads Board Beside This Pane", category = "Beads", keywords = "tracker items issues tasks",
    run = function(ctx)
      local ok, err = rex.session.new_split{ anchor_id = ctx.block_id, direction = "horizontal", side = "after", ratio = 0.6, focus = true, layout = layout(ctx) }
      if not ok then error(err, 0) end
    end,
  }
  rex.action{
    name = "beads_board_tab", title = "Beads Board in a New Tab", category = "Beads", keywords = "tracker items issues tasks",
    run = function(ctx)
      local ok, err = rex.session.new_window{ window_label = "Beads", focus = true, layout = layout(ctx) }
      if not ok then error(err, 0) end
    end,
  }
end
