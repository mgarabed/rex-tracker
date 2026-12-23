#!/usr/bin/env node
import { appendFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { start } from "../src/app.js";
import { VIEWS } from "../src/board.js";
import { demo } from "../src/demo.js";
import { Rex } from "../src/rex.js";
import { run } from "../src/run.js";
import { FILE, readSettings } from "../src/settings.js";
import { Store } from "../src/store.js";
import { rehearse } from "../src/update.js";

const HELP = `Usage: rex-tracker [FOLDER] [--view list|map|wall] [--demo]

A beads board for the project FOLDER is in, or this folder's. Run it in a Rex pane.

  --view VIEW   start on this view
  --demo        show a made-up project; nothing is read or started
  --help        show this

Settings: ${FILE}`;

function fail(text) {
  console.error(text);
  process.exit(1);
}

// Set by an open board whose files have changed (src/update.js): what it was showing, and whether this is only a trial.
const { REX_TRACKER_STATE: handed, REX_TRACKER_TRIAL: trial } = process.env;
delete process.env.REX_TRACKER_STATE; // not for the programs this one runs
const state = handed ? JSON.parse(handed) : null;

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { view: { type: "string" }, demo: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
} catch (e) {
  fail(`${e.message}\n\n${HELP}`);
}
const { values, positionals } = args;
if (values.help) {
  console.log(HELP);
  process.exit(0);
}
const view = values.view ?? "list";
if (!VIEWS.some(([v]) => v === view) || positionals.length > 1) fail(HELP);
if (!trial && (!process.stdin.isTTY || !process.stdout.isTTY)) fail("The board needs a terminal. Run it in a Rex pane.");
const folder = resolve(positionals[0] ?? ".");
if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) fail(`${folder} isn't a folder.`);

// For working on the board: a file that gets a line about each frame.
const file = process.env.REX_TRACKER_LOG;
const log = file ? (line) => appendFileSync(file, `${line}\n`) : undefined;

if (values.demo && !trial) start({ store: demo(), view, state, log });
else {
  let settings;
  try {
    settings = readSettings();
  } catch (e) {
    fail(e.message);
  }
  const rex = new Rex({ run, block: process.env.REX_BLOCK ?? null });
  const store = new Store({ run, rex, settings });
  if (trial) rehearse(start, { rex, view, state });
  else {
    start({ store, rex, view, state, log });
    store.open(folder);
  }
}
