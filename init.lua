-- For plugin managers, which load this folder by name and call setup, with or without options:
-- require("plugins.rex-tracker").setup(). The options are those of lua/rex_tracker/setup.lua.
return { setup = dofile(rex.fs.script_dir() .. "/lua/rex_tracker/setup.lua") }
