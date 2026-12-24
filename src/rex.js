// The only file that talks to Rex, always through its `rex` command.
import { fileURLToPath } from "node:url";
import { safe, screenLines } from "./text.js";

const READ = fileURLToPath(new URL("./read.lua", import.meta.url));
const URGENCY = ["blocked", "error", "working", "done", "idle"];
// A command that can't start still opens a tab, so it is watched until its agent says something or this long has passed.
const LOOK_MS = 500;
const LOOKS = 10;
const SHOWN_MS = 100; // between looks at whether the app has shown a tab

const list = (v) => (Array.isArray(v) ? v : []); // Lua has one kind of table, so an empty list arrives as {}

// What Rex says, in the shapes `joinWork` takes. A terminal's agent is its most urgent record. The board's own terminal is
// left out, or a board opened in a tab named after an item would look like that item's agent.
export function terminalsOf(rows, own) {
  const all = list(rows).map((t) => {
    const record = list(t.records).filter((r) => URGENCY.includes(r.state)).sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state))[0];
    return { ...t, name: safe(t.name), status: record?.state ?? null, since: Date.parse(record?.updated_at) || null };
  });
  const others = all.filter((t) => t.block !== own);
  // Rex names a tab nobody has named after its id, as "Window 1ff06d9a".
  const tabs = new Map(others.map((t) => [t.window, { id: t.window, name: t.name, named: Boolean(t.name) && !/^Window [0-9a-f]{8}$/.test(t.name) }]));
  return {
    self: all.find((t) => t.block === own) ?? null,
    terminals: new Map(others.map((t) => [t.block, t])),
    panes: others.map((t) => ({ pane: t.block, terminal: t.block, tab: t.window, cwd: t.cwd ?? null })),
    agents: others.filter((t) => t.status).map((t) => ({ pane: t.block, status: t.status, since: t.since })),
    spaces: [{ id: "rex", tabs: [...tabs.values()] }],
  };
}

// The app to show a tab in. A Mac and a phone can both be connected, so it is the one the board is being used from, which
// Rex calls the owner of its pane. Failing that, the last to connect of those showing the board's session, then of all.
export function appOf(clients, self) {
  const apps = list(clients).filter((c) => c.info?.kind === "app" && c.connection_state === "connected")
    .sort((a, b) => (Date.parse(b.connected_at) || 0) - (Date.parse(a.connected_at) || 0));
  return apps.find((c) => c.client_id === self?.owner) ?? apps.find((c) => list(c.session_ids).includes(self?.session)) ?? apps[0] ?? null;
}

// Rex's own words for why a tab wasn't shown.
function refusal(r) {
  if (r.missing) return "The rex command isn't on your PATH.";
  const said = safe(r.stderr).trim().replace(/^Error: /, "");
  return said ? `Rex didn't show the tab: ${said}` : "Rex didn't show the tab.";
}

export class Rex {
  constructor({ run, block = null, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { run, block, wait });
  }

  async ask(args) {
    const r = await this.run("rex", ["do", READ, "--args", JSON.stringify(args), "--json"], { timeout: 10000 });
    try {
      return r.code === 0 ? JSON.parse(r.stdout) : null;
    } catch {
      return null;
    }
  }

  // Null when Rex doesn't answer. The board then keeps what it had.
  async read() {
    const found = await this.ask({ list: true });
    return found && terminalsOf(found.terminals, this.block);
  }

  async screens(terminals) {
    if (!terminals.length) return new Map();
    const found = await this.ask({ screens: terminals.map(({ session, block }) => ({ session, block })) });
    return found && new Map(list(found.screens).map((s) => [s.block, s.text == null ? null : screenLines(s.text)]));
  }

  // Starts a plan's command in a background tab, in a shell set up as the user's own: agents are often put on PATH in
  // ~/.zshrc, which only an interactive shell reads. Resolves to null, or to why it didn't start.
  async start(plan, session) {
    if (!session) return "The board isn't running in Rex.";
    const r = await this.run("rex", ["window", "new", safe(plan.name), "-s", session, "-c", plan.folder, "--focus=false", "--interactive", "--json", "--", ...plan.argv]);
    if (r.missing) return "The rex command isn't on your PATH.";
    let tab;
    try {
      tab = r.code === 0 && JSON.parse(r.stdout);
    } catch {
      tab = null;
    }
    if (!tab) return safe(r.stderr).trim() || "Rex didn't open a tab.";
    const block = tab.block_ids?.[0];
    let terminal;
    for (let n = 0; n < LOOKS && !terminal?.exit; n++) {
      await this.wait(LOOK_MS);
      const found = await this.read();
      if (!found) return null; // it opened; only the check is missing
      terminal = found.terminals.get(block);
      if (!terminal) return "It ended straight away, and its tab closed.";
      if (terminal.status) return null;
    }
    if (!terminal.exit) return null;
    const said = (await this.screens([{ session, block }]))?.get(block)?.filter((l) => l.trim()).slice(-3).join(" ");
    await this.run("rex", ["window", "close", tab.window_id, "-s", session]);
    return said || `It ended with exit code ${terminal.exit.exit_code}.`;
  }

  // Shows a terminal's tab. Every app chooses for itself what it shows, so the app is asked, which it only allows with
  // Remote Control on. Resolves to null, or to why the tab isn't showing.
  async go({ session, block }) {
    const before = await this.read();
    if (!before) return "Rex isn't answering.";
    const terminal = before.terminals.get(block);
    if (!terminal) return "That tab has closed."; // the app would say nothing
    const listed = await this.run("rex", ["client", "ls", "--json"]);
    let clients;
    try {
      clients = listed.code === 0 && JSON.parse(listed.stdout).clients;
    } catch {
      clients = null;
    }
    if (!clients) return refusal(listed);
    const app = appOf(clients, before.self);
    if (!app) return "No Rex app is connected, so there is nowhere to show the tab.";
    const r = await this.run("rex", ["-C", app.client_id, "do", "session.select", `session_id=${session}`, `window_id=${terminal.window}`]);
    if (r.code !== 0) return /remote control/i.test(r.stderr) ? "To go to tabs, turn on Remote Control in Rex's settings, under General." : refusal(r);
    // The app can also agree and do nothing. When it does show a tab, it makes it the session's active one.
    for (let n = 0; n < LOOKS; n++) {
      if (n) await this.wait(SHOWN_MS);
      const now = await this.read();
      if (!now) continue;
      const there = now.terminals.get(block);
      if (!there) return "That tab has closed.";
      if (!there.active) continue;
      // The right pane, when the tab is split. This comes last: it changes the active tab for every app, shown or not.
      await this.run("rex", ["focus", block, "-s", session]);
      return null;
    }
    return "Rex didn't show the tab.";
  }
}
