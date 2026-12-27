-- For plugin managers, which load this folder by name and call setup, with or without options:
-- require("plugins.rex-tracker").setup(). The options are those of lua/rex_tracker/setup.lua.
local folder = debug.getinfo(1, "S").source:match("^@?(.*)[/\\]")
return { setup = dofile(folder .. "/lua/rex_tracker/setup.lua") }
