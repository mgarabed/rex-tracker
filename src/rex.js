// The only file that talks to Rex, always through its `rex` command.
import { fileURLToPath } from "node:url";
import { safe, screenLines } from "./text.js";

const READ = fileURLToPath(new URL("./read.lua", import.meta.url));
const URGENCY = ["blocked", "error", "working", "done", "idle"];
// A command that can't start still opens a tab, so it is watched until its agent says something or this long has passed.
const LOOK_MS = 500;
const LOOKS = 10;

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

  // Shows a tab. Only the app can switch to another session, so there it can only be made the active one. Resolves to what
  // to say about it: { text, bad }, or null.
  async go(terminal, session) {
    const r = await this.run("rex", ["focus", terminal.block, "-s", terminal.session]);
    if (r.code !== 0) return { text: "That tab has closed.", bad: true };
    if (terminal.session === session) return null;
    return { text: `It's in another session${terminal.sessionName ? `, ${safe(terminal.sessionName)}` : ""}, and is the active tab there.`, bad: false };
  }
}
