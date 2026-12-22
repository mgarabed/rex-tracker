-- Runs every test with Rex's own Lua: rex do test/run.lua
local here = rex.fs.script_dir()
package.path = here .. "/../lua/?.lua;" .. here .. "/?.lua;" .. package.path

local function show(v, depth)
  if type(v) == "string" then return ("%q"):format(v) end
  if type(v) ~= "table" or (depth or 0) > 6 then return tostring(v) end
  local keys, out = {}, {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for _, k in ipairs(keys) do out[#out + 1] = (type(k) == "number" and "" or tostring(k) .. "=") .. show(v[k], (depth or 0) + 1) end
  return "{" .. table.concat(out, ", ") .. "}"
end

local function same(a, b)
  if type(a) ~= "table" or type(b) ~= "table" then return a == b end
  for k, v in pairs(a) do if not same(v, b[k]) then return false end end
  for k in pairs(b) do if a[k] == nil then return false end end
  return true
end

local t = {}
function t.eq(got, want, note)
  if not same(got, want) then error((note and note .. ": " or "") .. "got " .. show(got) .. ", want " .. show(want), 2) end
end
function t.ok(v, note) if not v then error(note or "not true", 2) end end
function t.map(list, fn)
  local out = {}
  for i, v in ipairs(list) do out[i] = fn(v) end
  return out
end

local ran, failed = 0, 0
local function test(name, fn)
  ran = ran + 1
  local ok, err = pcall(fn)
  if not ok then failed = failed + 1; print("FAIL  " .. name .. "\n      " .. tostring(err)) end
end

for _, name in ipairs{ "model_test", "pulls_test", "runner_test", "text_test", "view_test", "store_test", "privacy_test" } do
  if rex.fs.exists(here .. "/" .. name .. ".lua") then require(name)(test, t) end
end
print(("%d tests, %d failed"):format(ran, failed))
if failed > 0 then rex.stop(1) end
