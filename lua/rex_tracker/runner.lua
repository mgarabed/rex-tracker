-- Runs commands without holding up the board. Rex stops a command when the callback that started it returns, and waiting
-- for one blocks every key. So one shell script is started while the plugin loads, and lives as long as the plugin.
local Runner = {}
Runner.__index = Runner

-- Start this with { "sh", "-c", Runner.SCRIPT } and its stdin open. It runs one command at a time.
-- A request is lines on stdin: a number, a folder, how many words the command has, then a word per line. The words are
-- passed on as they are; the shell never reads them as code. The answer is "<number> <exit code> <bytes> <bytes>", then
-- that many bytes of output and of errors. It ends when stdin closes.
Runner.SCRIPT = [==[
dir=$(mktemp -d "${TMPDIR:-/tmp}/rex-tracker.XXXXXX") || exit 1
trap 'rm -rf "$dir"' EXIT
trap 'exit 0' HUP INT TERM
while IFS= read -r number && IFS= read -r folder && IFS= read -r count; do
  set --
  while [ "$count" -gt 0 ]; do
    IFS= read -r word || exit 0
    set -- "$@" "$word"
    count=$((count - 1))
  done
  (cd -- "$folder" && exec "$@") >"$dir/out" 2>"$dir/err" </dev/null
  code=$?
  echo "$number $code $(($(wc -c <"$dir/out"))) $(($(wc -c <"$dir/err")))"
  cat "$dir/out" "$dir/err"
done
]==]

-- `write` sends text to the script. Give what it prints to `feed`.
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
