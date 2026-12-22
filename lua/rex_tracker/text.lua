-- Text from items, tools and screens, made safe to draw and cut to width. A line is a list of spans, each { text, style },
-- where style is a name board.lua turns into colours.
local M = {}

-- Removes what a terminal would act on: escape sequences, control characters, and the marks that reorder text.
-- Line breaks stay.
function M.clean(s)
  s = tostring(s or "")
  s = s:gsub("\r\n", "\n"):gsub("\t", "  ")
  s = s:gsub("\27[%]PX^_].-\7", ""):gsub("\27[%]PX^_].-\27\\", "") -- titles, links and other strings
  s = s:gsub("\27%[[0-?]*[ -/]*[@-~]", ""):gsub("\27[ -/]*[0-~]", "")
  s = s:gsub("\194[\128-\159]", ""):gsub("\226\128[\142\143\168-\174]", ""):gsub("\226\129[\166-\169]", "")
  return (s:gsub("[%z\1-\9\11-\31\127]", ""))
end

-- The same, on one line.
function M.line(s) return (M.clean(s):gsub("%s+", " "):gsub("^ ", ""):gsub(" $", "")) end

function M.width(s) return rex.text.width(s) end

-- Cuts to `width` columns, with an ellipsis when something was left out.
function M.fit(s, width)
  if width <= 0 then return "" end
  if rex.text.width(s) <= width then return s end
  return rex.text.truncate(s, width - 1) .. "…"
end

local function pad(s, width) return s .. (" "):rep(width - rex.text.width(s)) end

-- One line from parts, exactly as wide as asked when one part is `flex`. A part is { text, style, flex =, opt = }. The
-- flex part takes the room that is left. When that is under `min`, `opt` parts are dropped, the last one first.
function M.compose(width, parts, min)
  local used, flex = 0, nil
  local keep = {}
  for i, p in ipairs(parts) do
    keep[i] = p
    if p.flex then flex = p else used = used + rex.text.width(p[1]) end
  end
  local need = flex and math.min(min or 16, rex.text.width(flex[1])) or 0
  for i = #parts, 1, -1 do
    if parts[i].opt and width - used < need then keep[i] = false; used = used - rex.text.width(parts[i][1]) end
  end
  local out, left = {}, width
  local room = math.max(0, width - used)
  for i = 1, #parts do
    local p = keep[i]
    if p and left > 0 then
      local s = p.flex and pad(M.fit(p[1], room), room) or p[1]
      s = M.fit(s, left)
      left = left - rex.text.width(s)
      if s ~= "" then out[#out + 1] = { s, p[2] } end
    end
  end
  return out
end

-- Cuts a line that has no spaces to break at, such as code, keeping its indent.
local function chop(s, width)
  local out = {}
  repeat
    local piece = rex.text.truncate(s, width)
    if piece == "" then break end
    out[#out + 1] = piece
    s = s:sub(#piece + 1)
  until s == ""
  if #out == 0 then out[1] = "" end
  return out
end

-- `code` in a line of prose.
local function inline(s)
  local out, at = {}, 1
  while true do
    local i, j, code = s:find("`([^`]+)`", at)
    if not i then break end
    if i > at then out[#out + 1] = { s:sub(at, i - 1) } end
    out[#out + 1] = { code, "code" }
    at = j + 1
  end
  if at <= #s then out[#out + 1] = { s:sub(at) } end
  return out
end

-- An item's text as lines: headings, lists, quotes and code blocks. The rest of Markdown is left as typed.
function M.flow(source, width)
  local out, para, fenced = {}, {}, nil
  width = math.max(1, width)
  local function add(prefix, rest, text)
    for i, s in ipairs(rex.text.wrap(text, math.max(1, width - #prefix))) do
      local spans = inline(s)
      if prefix ~= "" then table.insert(spans, 1, { i == 1 and prefix or rest, "dim" }) end
      out[#out + 1] = spans
    end
  end
  local function flush()
    if #para > 0 then add("", "", table.concat(para, " ")) end
    para = {}
  end
  for line in (M.clean(source) .. "\n"):gmatch("(.-)\n") do
    local fence = line:match("^%s*(```+)") or line:match("^%s*(~~~+)")
    if fenced then
      if fence and fence:sub(1, #fenced) == fenced then fenced = nil
      else for _, s in ipairs(chop(line, math.max(1, width - 2))) do out[#out + 1] = { { "  " }, { s, "code" } } end end
    elseif fence then flush(); fenced = fence
    elseif line:find("^%s*$") then
      flush()
      if #out > 0 and #out[#out] > 0 then out[#out + 1] = {} end
    else
      local heading = line:match("^#+%s+(.+)$")
      local indent, mark, text = line:match("^(%s*)([-*+])%s+(.+)$")
      if not mark then indent, mark, text = line:match("^(%s*)(%d+[.)])%s+(.+)$") end
      local quote = line:match("^>%s?(.*)$")
      if heading then
        flush()
        for _, s in ipairs(rex.text.wrap(heading, width)) do out[#out + 1] = { { s, "bold" } } end
      elseif mark then
        flush()
        indent = indent:sub(1, 8)
        if #mark == 1 then mark = "-" end
        add(indent .. mark .. " ", indent .. (" "):rep(#mark + 1), text)
      elseif quote then flush(); add("| ", "| ", quote)
      else para[#para + 1] = (line:gsub("^%s+", "")) end
    end
  end
  flush()
  while #out > 0 and #out[#out] == 0 do out[#out] = nil end
  return out
end

-- The last `count` lines of a screen that hold anything, with blank ones at the bottom left out.
function M.tail(screen, count)
  local all, out = {}, {}
  for line in (M.clean(screen) .. "\n"):gmatch("(.-)\n") do all[#all + 1] = (line:gsub("%s+$", "")) end
  while #all > 0 and all[#all] == "" do all[#all] = nil end
  for i = math.max(1, #all - count + 1), #all do out[#out + 1] = all[i] end
  return out
end

return M
