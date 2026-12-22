-- The board's logic: plain data in, plain data out. Nothing here talks to Rex, bd or git, so test/model_test.lua covers it.
local M = {}

M.DEFAULTS = {
  target = "tab", -- what Build does: "tab" (a new background tab) or "copy" (copy the command)
  confirm = true,
  command = "claude",
  prompt = "Work on beads item {id}. Run `bd show {id}` to read it, then work in a git worktree on a branch that starts with {id}.",
  labels = { build = "build", shape = "shape", you = "you" },
  github = true,
}
M.TARGETS = { tab = true, copy = true }
M.HINTS = { "build", "shape", "you" }

local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
local function has(list, v)
  for _, x in ipairs(list) do if x == v then return true end end
  return false
end
M.trim = trim

-- ---- settings

-- People write these by hand, so every field is checked on its own.
function M.normalize_settings(raw, base)
  local r = type(raw) == "table" and raw or {}
  base = base or M.DEFAULTS
  local function text(v, fallback) return type(v) == "string" and trim(v) ~= "" and trim(v) or fallback end
  local function bool(v, fallback) if type(v) == "boolean" then return v end return fallback end
  local labels = type(r.labels) == "table" and r.labels or {}
  local out = {
    target = M.TARGETS[r.target] and r.target or base.target,
    confirm = bool(r.confirm, base.confirm),
    command = text(r.command, base.command),
    prompt = text(r.prompt, base.prompt),
    github = bool(r.github, base.github),
    labels = {},
  }
  for _, h in ipairs(M.HINTS) do out.labels[h] = text(labels[h], base.labels[h]) end
  return out
end

-- `raw.projects` holds a section per project, by the folder of its main checkout. It wins over the settings around it.
function M.settings_for(raw, project, home)
  local all = M.normalize_settings(raw)
  local projects = type(raw) == "table" and type(raw.projects) == "table" and raw.projects or {}
  for folder, own in pairs(projects) do
    if type(folder) == "string" then
      local path = folder:gsub("^~", function() return home or "~" end):gsub("(.)/+$", "%1")
      if path == project then return M.normalize_settings(own, all) end
    end
  end
  return all
end

-- ---- beads

local BLOCKING = { blocks = true, ["conditional-blocks"] = true, ["waits-for"] = true }

local function link_of(row) return M.pr_link(type(row.metadata) == "table" and row.metadata.pr_url or nil) end

function M.parse_items(rows)
  if type(rows) ~= "table" then error("bd did not return a list.") end
  local out = {}
  for _, r in ipairs(rows) do
    if type(r) == "table" and type(r.id) == "string" and r.id:find("^[A-Za-z0-9][A-Za-z0-9._-]*$") then
      local blockers, parent = {}, type(r.parent) == "string" and r.parent ~= "" and r.parent or nil
      for _, d in ipairs(type(r.dependencies) == "table" and r.dependencies or {}) do
        if d.issue_id == r.id then
          if BLOCKING[d.type] then blockers[#blockers + 1] = d.depends_on_id end
          if d.type == "parent-child" then parent = parent or d.depends_on_id end
        end
      end
      local labels = {}
      for _, l in ipairs(type(r.labels) == "table" and r.labels or {}) do labels[#labels + 1] = tostring(l) end
      out[#out + 1] = {
        id = r.id, title = tostring(r.title or ""), type = tostring(r.issue_type or "task"),
        priority = type(r.priority) == "number" and r.priority or 2, status = tostring(r.status or "open"),
        labels = labels, parent = parent, blockers = blockers, created = r.created_at, updated = r.updated_at, closed = r.closed_at, link = link_of(r),
      }
    end
  end
  return out
end

function M.parse_ids(rows)
  local out = {}
  for _, r in ipairs(type(rows) == "table" and rows or {}) do if type(r) == "table" and r.id then out[r.id] = true end end
  return out
end

function M.hint_of(item, labels)
  for _, h in ipairs(M.HINTS) do if has(item.labels, labels[h]) then return h end end
end

-- ---- git

function M.parse_worktrees(text)
  local out = {}
  for block in (text .. "\n\n"):gmatch("(.-)\n\n+") do
    local path, branch, skip
    for line in (block .. "\n"):gmatch("(.-)\n") do
      path = path or line:match("^worktree (.+)$")
      branch = branch or line:match("^branch (.+)$")
      if line == "bare" or line:find("^prunable") then skip = true end
    end
    if path and not skip then out[#out + 1] = { path = path, branch = branch and branch:gsub("^refs/heads/", "") or nil } end
  end
  return out
end

-- The item a branch, folder or tab name is about. An id must stand alone, so "app-1" is not in "app-12" or "app-1.2".
-- The longest id wins.
function M.item_in(text, ids)
  local s, best = tostring(text or ""):lower(), nil
  for _, id in ipairs(ids) do
    if not best or #id > #best then
      local needle, from = id:lower(), 1
      while true do
        local i, j = s:find(needle, from, true)
        if not i then break end
        local before, after = i > 1 and s:sub(i - 1, i - 1) or "", s:sub(j + 1)
        if not before:find("[a-z0-9.]") and not after:find("^[a-z0-9]") and not after:find("^%.[a-z0-9]") then
          best = id
          break
        end
        from = i + 1
      end
    end
  end
  return best
end

function M.within(path, folder)
  return path ~= nil and path ~= "" and folder ~= nil and (path == folder or path:sub(1, #folder + 1) == folder .. "/")
end
function M.basename(path) return tostring(path or ""):match("([^/]+)/*$") or "" end

-- ---- pull requests (`gh pr list --json …` and `gh pr view --json …`)

-- A web link to a pull request in one spelling, or nil for anything else. People and tools write pr_url, so only what is
-- rebuilt here is ever used.
function M.pr_link(text)
  if type(text) ~= "string" then return nil end
  local host, owner, repo, number, rest = trim(text):match("^[hH][tT][tT][pP][sS]://([%w.:-]+)/([%w_.-]+)/([%w_.-]+)/[pP][uU][lL][lL]/(%d+)(.*)$")
  if not host or not (host:find("^%w[%w.-]*$") or host:find("^%w[%w.-]*:%d+$")) then return nil end
  if rest ~= "" and not rest:find("^[/?#]%S*$") then return nil end
  return ("https://%s/%s/%s/pull/%s"):format(host, owner, repo, number):lower()
end

local FAILED = { FAILURE = true, ERROR = true, TIMED_OUT = true, CANCELLED = true, ACTION_REQUIRED = true, STARTUP_FAILURE = true }
local PASSED = { SUCCESS = true, NEUTRAL = true, SKIPPED = true }

local function checks_of(rollup)
  if type(rollup) ~= "table" or #rollup == 0 then return nil end
  local all = true
  for _, c in ipairs(rollup) do
    local word = ""
    for _, k in ipairs{ "conclusion", "state", "status" } do if word == "" and type(c[k]) == "string" then word = c[k]:upper() end end
    if FAILED[word] then return "failed" end
    all = all and PASSED[word] or false
  end
  return all and "passed" or "running"
end

-- Takes the list `gh pr list` prints, or the one object `gh pr view` does.
function M.parse_pulls(rows)
  if type(rows) ~= "table" then return {} end
  local out = {}
  for _, p in ipairs(rows.url and { rows } or rows) do
    local key = M.pr_link(p.url)
    if key then
      out[#out + 1] = {
        key = key, number = p.number, url = key, branch = p.headRefName, draft = p.isDraft and true or false,
        state = tostring(p.state or "open"):lower(), checks = checks_of(p.statusCheckRollup),
      }
    end
  end
  return out
end

-- An item's pull request: the one its pr_url names, else one from the branch its worktree is on. One from another branch
-- is earlier work. With no worktree, or one on no branch, it is one whose branch has the item's id. An open one wins, then
-- the newest. `linked` ones were looked up for a pr_url, so their branches say nothing here.
local function pull_of(item, tree, pulls, ids)
  local named, own
  for _, p in ipairs(pulls) do if item.link and p.key == item.link then named = named or p end end
  if named and named.state == "open" then return named end
  for _, p in ipairs(pulls) do
    if not p.linked and p.branch then
      local ours
      if tree and tree.branch then ours = p.branch == tree.branch else ours = M.item_in(p.branch, ids) == item.id end
      if ours then
        local better = not own or (p.state == "open") ~= (own.state == "open") and p.state == "open"
          or (p.state == "open") == (own.state == "open") and p.number > own.number
        if better then own = p end
      end
    end
  end
  if own and own.state == "open" then return own end
  return named or own
end

-- ---- what is being worked on

local URGENCY = { blocked = 1, error = 2, working = 3, done = 4, idle = 5 }

-- A terminal can hold several status records, such as one for each subagent. The most urgent one speaks for it.
function M.status_of(records)
  local best
  for _, r in ipairs(records or {}) do
    if URGENCY[r.state] and (not best or URGENCY[r.state] < URGENCY[best.state]) then best = r end
  end
  return best
end

-- Rex names a tab nobody named after its id, as "Window 1ff06d9a".
function M.named(label) return label ~= nil and label ~= "" and not label:find("^Window %x%x%x%x%x%x%x%x$") end

-- Joins items to worktrees and terminals. Nothing is stored: a terminal belongs to an item when its live folder is in the
-- item's worktree, or when its tab is named after the item (a tab opened before the worktree exists). A pull request alone
-- counts only for an item in progress, so an old merge doesn't make a ready item look started. A terminal still reports
-- its folder after its worktree is removed, so a closed item also keeps one whose folder path has its id.
--
-- terminals: { block, window, session, label, cwd, status, since, message }
function M.join_work(o)
  local items, worktrees, terminals, pulls, ahead = o.items, o.worktrees, o.terminals or {}, o.pulls or {}, o.ahead or {}
  local main = worktrees[1] and worktrees[1].path
  local ids, closed = {}, {}
  for _, i in ipairs(items) do ids[#ids + 1] = i.id; if i.status == "closed" then closed[i.id] = true end end
  local trees, owner = {}, {}
  for n = 2, #worktrees do
    local w = worktrees[n]
    local id = M.item_in(w.branch, ids) or M.item_in(M.basename(w.path), ids)
    if id and not trees[id] then trees[id] = w; owner[w] = id end
  end
  local held = {}
  for _, p in ipairs(terminals) do
    local tree
    for n = 2, #worktrees do
      local w = worktrees[n]
      if M.within(p.cwd, w.path) and (not tree or #w.path > #tree.path) then tree = w end
    end
    local inside, id = M.within(p.cwd, main), nil
    if tree then id = owner[tree]
    elseif inside and M.named(p.label) then id = M.item_in(p.label, ids) end
    if not tree and not id then
      local left = M.item_in(inside and p.cwd:sub(#main + 1) or p.cwd, ids)
      if left and closed[left] then id = left end
    end
    if id then
      local rank, old = URGENCY[p.status] or 9, held[id] and (URGENCY[held[id].status] or 9)
      if not old or rank < old then held[id] = p end
    end
  end
  local out = {}
  for _, item in ipairs(items) do
    local tree, live = trees[item.id], trees[item.id] ~= nil or held[item.id] ~= nil
    if live or item.status == "in_progress" then
      local pull = pull_of(item, tree, pulls, ids)
      if live or pull then
        out[item.id] = { tree = tree, tab = held[item.id], pull = pull, ahead = tree and tree.branch and ahead[tree.branch] or 0 }
      end
    end
  end
  return out
end

M.STAGES = { "worktree", "commits", "pull request", "checks" }

-- One state per stage: done, run, fail or none. A merge is past them all, even once the worktree is gone.
function M.stages_of(w)
  w = w or {}
  if w.pull and w.pull.state == "merged" then return { "done", "done", "done", "done" } end
  local checks = w.pull and ({ passed = "done", failed = "fail", running = "run" })[w.pull.checks] or "none"
  local commits = (w.ahead or 0) > 0 or w.pull
  return { w.tree and "done" or "none", commits and "done" or "none", w.pull and "done" or "none", checks }
end

-- What to say about an item in progress, most urgent first. "Blocked" is never used: to a terminal it means a person is
-- needed, to beads that another item is. "Merged" never becomes "Complete": a merge doesn't prove the item is finished.
-- Closing it does, whatever its agent is doing. "Finished" means the agent reported it, not that anyone has looked.
function M.state_of(w, closed)
  if closed then return { kind = "done", text = "Complete" } end
  w = w or {}
  local agent, since, pull = w.tab and w.tab.status, w.tab and w.tab.since, w.pull or {}
  if agent == "blocked" then return { kind = "you", text = "Needs you", since = since } end
  local merged = pull.state == "merged"
  if agent == "error" and not merged then return { kind = "fail", text = "Agent failed", since = since } end
  if not merged and pull.checks == "failed" then return { kind = "fail", text = "Checks failed" } end
  if agent == "working" then return { kind = "run", text = "Working", since = since } end
  if merged then return { kind = "done", text = "Merged" } end
  if pull.checks == "passed" and not pull.draft then return { kind = "done", text = "Checks passed" } end
  if agent == "done" then return { kind = "done", text = "Finished", since = since } end
  if agent == "idle" then return { kind = "idle", text = "Idle", since = since } end
  if w.tab then return { kind = "idle", text = "Tab open, no agent" } end
  return { kind = "idle", text = w.tree and "No tab open" or "No worktree or tab" }
end
local KINDS = { you = 1, fail = 2, run = 3, done = 4, idle = 5 }

M.SECTIONS = { "progress", "finished", "ready", "waiting", "later" }

-- The board's sections. `ready` is bd's own answer, so its rules (gates, deferrals) are not repeated here.
function M.sections(items, ready, work)
  local function order(a, b)
    if a.priority ~= b.priority then return a.priority < b.priority end
    if a.created ~= b.created then return tostring(a.created) < tostring(b.created) end
    return a.id < b.id
  end
  local function row(item, over)
    local out = {}
    for k, v in pairs(item) do out[k] = v end
    for k, v in pairs(over) do out[k] = v end
    return out
  end
  local open, list = {}, {}
  local out = { progress = {}, finished = {}, ready = {}, waiting = {}, later = {} }
  for _, i in ipairs(items) do
    local w = work[i.id]
    if i.status ~= "closed" then open[i.id] = i; list[#list + 1] = i
    elseif w and w.tab then out.finished[#out.finished + 1] = row(i, { waits = {}, work = w, state = M.state_of(w, true) }) end
  end
  table.sort(out.finished, function(a, b)
    if a.closed ~= b.closed then return tostring(a.closed) > tostring(b.closed) end
    return order(a, b)
  end)
  table.sort(list, order)
  for _, i in ipairs(list) do
    local waits = {}
    for _, b in ipairs(i.blockers) do if open[b] then waits[#waits + 1] = b end end
    local r = row(i, { waits = waits, work = work[i.id] })
    if i.status == "in_progress" or r.work then r.state = M.state_of(r.work); out.progress[#out.progress + 1] = r
    elseif i.type == "epic" then -- a container, not something to start
    elseif ready[i.id] then out.ready[#out.ready + 1] = r
    elseif #waits > 0 or i.status == "blocked" then out.waiting[#out.waiting + 1] = r
    else out.later[#out.later + 1] = r end
  end
  table.sort(out.progress, function(a, b)
    if a.state.kind ~= b.state.kind then return KINDS[a.state.kind] < KINDS[b.state.kind] end
    return order(a, b)
  end)
  return out
end

M.FIRST = 12 -- rows a section shows before "Show more"

-- Whether an item's id or title contains what was typed, ignoring case. Typing nothing matches everything.
function M.matches(item, filter)
  local text = trim(filter or ""):lower()
  return item.id:lower():find(text, 1, true) ~= nil or item.title:lower():find(text, 1, true) ~= nil
end

-- What the list draws, top to bottom: each section's heading, the rows it shows, then "Show more" if it has more.
-- A filter shows every match, so there is nothing more to show.
-- The arrow keys and scrolling use this too, so they can't reach a row that isn't drawn.
function M.list_entries(sections, expanded, filter)
  local out, filtering = {}, trim(filter or "") ~= ""
  for _, key in ipairs(M.SECTIONS) do
    local rows = {}
    for _, i in ipairs(sections[key]) do if M.matches(i, filter) then rows[#rows + 1] = i end end
    if #rows > 0 then
      local all = filtering or expanded[key] or false
      out[#out + 1] = { kind = "heading", key = key, count = #rows }
      for n, i in ipairs(rows) do if all or n <= M.FIRST then out[#out + 1] = { kind = "row", key = key, item = i } end end
      if #rows > M.FIRST and not filtering then out[#out + 1] = { kind = "more", key = key, all = all, hidden = #rows - M.FIRST } end
    end
  end
  return out
end

-- What an item is tied to: its epic, what it waits on, what waits on it, and its own children. Closed blockers are left out.
function M.neighbours(items, id)
  local by, out = {}, { waits = {}, unblocks = {}, children = {} }
  for _, i in ipairs(items) do by[i.id] = i end
  local me = by[id]
  if not me then return out end
  out.parent = me.parent and by[me.parent]
  for _, b in ipairs(me.blockers) do if by[b] and by[b].status ~= "closed" then out.waits[#out.waits + 1] = by[b] end end
  for _, i in ipairs(items) do
    if i.status ~= "closed" and has(i.blockers, id) then out.unblocks[#out.unblocks + 1] = i end
    if i.parent == id then out.children[#out.children + 1] = i end
  end
  return out
end

-- ---- build

-- Splits a command the way people expect ("a 'b c'"), with no shell involved.
function M.split_command(text)
  local out, word, quote = {}, nil, nil
  for c in tostring(text):gmatch(".") do
    if quote then
      if c == quote then quote = nil else word = word .. c end
    elseif c == "'" or c == '"' then quote = c; word = word or ""
    elseif c:find("%s") then
      if word then out[#out + 1] = word end
      word = nil
    else word = (word or "") .. c end
  end
  if word then out[#out + 1] = word end
  return out
end

local function quoted(s)
  if s:find("^[%w_@%%+=:,./-]+$") then return s end
  return "'" .. s:gsub("'", "'\\''") .. "'"
end

-- `argv` is what runs. `line` is only for a person to paste.
function M.build_plan(item, settings, folder)
  local prompt = settings.prompt:gsub("{(%a+)}", { id = item.id, title = item.title })
  local argv, words = M.split_command(settings.command), {}
  argv[#argv + 1] = prompt
  for i, a in ipairs(argv) do words[i] = quoted(a) end
  local command = table.concat(words, " ")
  return { id = item.id, label = item.id .. " " .. item.title, folder = folder, argv = argv, command = command, line = "cd " .. quoted(folder) .. " && " .. command }
end

-- ---- words

function M.ago(since, now)
  if not since then return "" end
  local m = math.max(0, math.floor((now - since) / 60))
  if m < 1 then return "now" end
  return m < 60 and m .. "m" or m < 1440 and math.floor(m / 60) .. "h" or math.floor(m / 1440) .. "d"
end

-- An item's long text, field by field, as bd show orders it.
function M.fields(d)
  local out = {}
  for _, f in ipairs{ { "Description", "description" }, { "Design", "design" }, { "Acceptance criteria", "acceptance_criteria" }, { "Notes", "notes" } } do
    local text = d and d[f[2]]
    if type(text) == "string" and trim(text) ~= "" then out[#out + 1] = { title = f[1], text = trim(text) } end
  end
  return out
end

-- Why bd failed, for a person.
function M.bd_problem(text)
  local s = trim(tostring(text or ""))
  if s:lower():find("no beads database", 1, true) then return "No beads database here. Run `bd init` in the project to start one." end
  if s:lower():find("unknown flag", 1, true) then return "This version of bd is too old for the board. Update bd and try again." end
  return s ~= "" and s:match("^[^\n]+") or "bd failed without saying why."
end

return M
