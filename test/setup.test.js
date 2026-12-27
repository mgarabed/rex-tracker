import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const path = (name) => fileURLToPath(new URL(name, import.meta.url));
const lua = ["lua5.1", "luajit", "lua"].find((name) => !spawnSync(name, ["-v"]).error);

test("the palette's actions open the board from the pane Rex gives, and on an iPad from the tab that is chosen", { skip: !lua && "needs Lua" }, () => {
  // Loaded in three ways: as the README says, through init.lua, as a plugin manager does, and by a store that only runs a file.
  const ran = spawnSync(lua, [path("setup.lua"), path("..")], { encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
});
