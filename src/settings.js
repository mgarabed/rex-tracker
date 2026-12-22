// Reads the settings file. Every setting has a default, so there doesn't have to be one.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { settingsFor } from "./model.js";

export const FILE = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "rex-tracker", "settings.json");

// Returns a function from a project's folder to its settings. Throws when the file is there but can't be used.
export function readSettings(file = FILE) {
  let all = null;
  try {
    all = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw new Error(`Couldn't read the settings in ${file}: ${e.message}`);
  }
  return (project) => settingsFor(all, project, homedir());
}
