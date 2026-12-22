-- When to ask GitHub, and what is remembered between times. `gh` and the clock are passed in, so test/pulls_test.lua
-- covers it.
local model = require("rex_tracker.model")

local OPEN_S, MERGED_S = 60, 300
local FIELDS = "number,url,headRefName,isDraft,state"
local CHECKS = FIELDS .. ",statusCheckRollup" -- checks are the slow part

local Pulls = {}
Pulls.__index = Pulls

-- `gh` takes a list of arguments and returns decoded JSON, or nil when it fails.
function Pulls.new(gh, now)
  return setmetatable({
    gh = gh, now = now, open = {}, open_at = -math.huge,
    merged = {}, merged_at = -math.huge, -- by key. A merge is final, so these stay.
    owed = false, -- a known one left the open list, and the merged ones haven't been read since
    linked = {}, -- link -> { pull, at }: looked up one by one
    busy = false,
  }, Pulls)
end

-- Every open or merged pull request known, once each. One closed without merging is neither.
function Pulls:all()
  local by, out = {}, {}
  for link, held in pairs(self.linked) do
    if held.pull and held.pull.state ~= "closed" then
      local p = {}
      for k, v in pairs(held.pull) do p[k] = v end
      p.key, p.linked = link, true
      by[link] = p
    end
  end
  for _, p in ipairs(self.open) do by[p.key] = p end
  for key, p in pairs(self.merged) do by[key] = p end
  for _, p in pairs(by) do out[#out + 1] = p end
  table.sort(out, function(a, b) return a.key < b.key end)
  return out
end

function Pulls:ask(args)
  local rows = self.gh(args)
  return type(rows) == "table" and model.parse_pulls(rows) or nil
end

-- `progress` joins the items in progress with what is known so far. It is called again after each answer.
function Pulls:read(progress, worktrees)
  if self.busy or (#progress() == 0 and not worktrees) then return end
  self.busy = true
  local listed = self.now() - self.open_at >= OPEN_S and self:read_open(progress)
  local missing = false
  for _, i in ipairs(progress()) do missing = missing or not (i.work and i.work.pull) end
  if (listed and self.owed) or (missing and self.now() - self.merged_at >= MERGED_S) then self:read_merged() end
  self:read_links(progress())
  self.busy = false
end

function Pulls:read_open(progress)
  self.open_at = self.now()
  local found = self:ask{ "pr", "list", "--limit", "100", "--json", CHECKS }
  if not found then return false end
  local still, used = {}, {}
  for _, p in ipairs(found) do still[p.key] = true end
  for _, i in ipairs(progress()) do if i.work and i.work.pull then used[i.work.pull.key] = true end end
  for _, p in ipairs(self.open) do if used[p.key] and not still[p.key] then self.owed = true end end
  self.open = found
  return true
end

function Pulls:read_merged()
  self.merged_at = self.now()
  local found = self:ask{ "pr", "list", "--state", "merged", "--limit", "100", "--json", FIELDS }
  if not found then return end
  self.owed = false
  for _, p in ipairs(found) do self.merged[p.key] = p end
end

-- Links that aren't in either list: another repository, or an old pull request. Anyone who can edit an item writes the
-- link, and gh sends an Enterprise token to any site it doesn't know. So only GitHub itself, or the site the project's
-- own pull requests are on.
function Pulls:read_links(items)
  local function site(link) return link:match("^https://([^/]+)") end
  local listed, known, seen = {}, { ["github.com"] = true }, {}
  for _, p in ipairs(self.open) do listed[p.key] = true; known[site(p.key)] = true end
  for key in pairs(self.merged) do listed[key] = true; known[site(key)] = true end
  for _, i in ipairs(items) do
    local link = i.link
    if link and not listed[link] and known[site(link)] and not seen[link] then
      seen[link] = true
      local held = self.linked[link]
      local state = held and held.pull and held.pull.state
      local wait = state == "merged" and math.huge or state == "open" and OPEN_S or MERGED_S
      if not held or self.now() - held.at >= wait then
        local at = self.now()
        local found = self:ask{ "pr", "view", link, "--json", CHECKS }
        local pull
        if found then pull = found[1] else pull = held and held.pull end
        self.linked[link] = { pull = pull, at = at }
      end
    end
  end
end

return Pulls
