-- This repository is public and its backlog is not. These fail before something private is committed.
return function(test, t)
  local root = rex.fs.script_dir() .. "/.."
  local function git(...)
    local r = assert(rex.exec({ "git", ... }, { cwd = root }))
    assert(r.ok, r.stderr)
    return r.stdout
  end

  test("privacy: only bd's setup files are tracked, never items", function()
    local allowed = { [".beads/.gitignore"] = true, [".beads/README.md"] = true, [".beads/config.yaml"] = true, [".beads/metadata.json"] = true }
    for path in git("ls-files", "--cached", ".beads"):gmatch("[^\n]+") do t.ok(allowed[path], path .. " must not be committed") end
    for _, path in ipairs{ ".beads/issues.jsonl", ".beads/backup/x", ".beads/embeddeddolt/x" } do
      t.ok(rex.exec({ "git", "check-ignore", "-q", path }, { cwd = root }).ok, path .. " isn't ignored")
    end
  end)

  test("privacy: no home folders, addresses or item ids in files or commit messages", function()
    local function check(text, where)
      for line in text:gmatch("[^\n]+") do
        t.ok(not line:find("/" .. "Users/%w") and not line:find("/" .. "home/%w"), where .. " has a home folder: " .. line)
        t.ok(not line:find("%f[%w]rt%-%w%w%w%f[%W]"), where .. " has an item id: " .. line)
        for address in line:gmatch("[%w._%-]+@[%w%-]+%.[%w.]+") do
          t.ok(address:find("^noreply@") or address:find("^git@") or address:find("example"), where .. " has an address: " .. address)
        end
      end
    end
    for path in git("ls-files", "--cached", "--others", "--exclude-standard"):gmatch("[^\n]+") do
      if not path:find("%.png$") and not path:find("^%.beads/") then check(rex.fs.read(root .. "/" .. path) or "", path) end
    end
    check(git("log", "--format=%B"), "a commit message")
  end)
end
