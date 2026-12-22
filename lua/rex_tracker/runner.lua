-- Runs commands without holding up the board. Rex stops a command when the callback that started it returns, and waiting
-- for one blocks every key. So runner.sh is started once, while the plugin loads, and lives as long as the plugin.
local Runner = {}
Runner.__index = Runner

-- `write` sends text to runner.sh. Give what it prints to `feed`.
function Runner.new(write) return setmetatable({ write = write, buffer = "", last = 0, waiting = {} }, Runner) end

-- Calls `done` with { code, stdout, stderr }, or with nil and a message when the command can't be sent.
function Runner:run(argv, folder, done)
  for _, word in ipairs{ folder, unpack(argv) } do
    if word:find("[\n%z]") then return done(nil, "A command can't hold a line break.") end
  end
  self.last = self.last + 1
  self.waiting[tostring(self.last)] = done
  local sent, err = self.write(table.concat({ self.last, folder, #argv, unpack(argv) }, "\n") .. "\n")
  if not sent then
    self.waiting[tostring(self.last)] = nil
    done(nil, err or "The board's helper has stopped.")
  end
end

-- Output arrives in pieces of any size.
function Runner:feed(data)
  self.buffer = self.buffer .. data
  while true do
    local number, code, out, err, from = self.buffer:match("^(%d+) (%d+) (%d+) (%d+)\n()")
    if not number then return end
    out, err = tonumber(out), tonumber(err)
    if #self.buffer < from - 1 + out + err then return end
    local result = { code = tonumber(code), stdout = self.buffer:sub(from, from + out - 1), stderr = self.buffer:sub(from + out, from + out + err - 1) }
    self.buffer = self.buffer:sub(from + out + err)
    local done = self.waiting[number]
    self.waiting[number] = nil
    if done then done(result) end
  end
end

return Runner
