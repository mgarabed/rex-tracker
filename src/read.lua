-- Run with `rex do`: every terminal in every session, with its folder and what its agent says. With `screens`, a list of
-- { session, block }, it returns what those terminals show instead. The only Rex calls are reads.
local TERMINAL = "com.superlogical.terminal"
local function ask(method, session, block, args)
  return rex.call(TERMINAL .. "." .. method, { session_id = session, block_id = block, args = args or {} })
end

if rex.args.screens then
  local out = {}
  for _, at in ipairs(rex.args.screens) do
    rex.call("session.attach", { session_id = at.session })
    local r = ask("format", at.session, at.block, { format = "text", area = { from = { tag = "active", x = 0, y = 0 } } })
    out[#out + 1] = { block = at.block, text = r and r.content }
  end
  return { screens = out }
end

local out = {}
local list = rex.call("session.list", {})
for _, s in ipairs(list and list.sessions or {}) do
  local id = s.session_id
  rex.call("session.attach", { session_id = id }) -- a session's terminals can't be read before this
  local view = rex.call("session.view", { session_id = id })
  for _, w in ipairs(view and view.windows or {}) do
    for _, layer in ipairs(w.layers or {}) do
      for _, b in ipairs(layer.blocks or {}) do
        if b.creator_name == TERMINAL then
          local process, status = ask("process", id, b.block_id), ask("program_status", id, b.block_id)
          out[#out + 1] = {
            block = b.block_id, window = w.window_id, session = id, sessionName = view.label, name = w.label,
            active = w.window_id == view.active_window_id, cwd = process and process.foreground and process.foreground.cwd,
            exit = process and process.last_exit, records = status and status.records,
          }
        end
      end
    end
  end
end
return { terminals = out }
