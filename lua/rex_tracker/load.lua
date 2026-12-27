-- For extension stores that only run a file: dofile(".../lua/rex_tracker/load.lua"). Adds the palette's actions, without options.
local here = debug.getinfo(1, "S").source:match("^@?(.*)[/\\]")
dofile(here .. "/setup.lua"){}
