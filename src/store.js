// What the board knows about one project. All of it is read live and none is saved. Programs are run with `run`, and files
// read with `read`, so test/store.test.js can answer for them.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { basename, bdProblem, itemIn, parseIds, parseItems, parseRemotes, parseWorktrees } from "./model.js";
import { Pulls } from "./pulls.js";
import { safe } from "./text.js";

const ITEMS_MS = 10000;
const BACKLOG_MS = 2000; // how often to look whether the backlog has changed, which costs next to nothing
const BD_MS = 300000; // how long bd can be skipped: deferred items become ready without a change
const CAUGHT_UP_MS = 5000;
const TERMINALS_MS = 2000;
const SCREENS_MS = 3000;
const SLOWER = 5; // how many times slower while the board's tab isn't the one showing, or nobody uses the board
const REST_GITHUB_MS = 300000; // the least between questions to GitHub while nobody uses the board
const SENT_MS = 120000; // how long Build stays off after a press, while the agent makes its worktree

// What bd says went wrong: the `error` of the object it can print with --json, or else the first line that isn't a warning, or
// the indented advice under one.
function problemIn(text) {
  const s = String(text);
  try {
    const { error } = JSON.parse(s.slice(s.search(/^\{/m)));
    if (typeof error === "string") return safe(error);
  } catch {} // it is plain text
  return safe(s.split("\n").find((l) => l.trim() && !/^(?:\s|warning:)/i.test(l)));
}

export class Store {
  constructor({ run, rex, settings, read = (path) => readFileSync(path, "utf8"), now = Date.now, changed = () => {} }) {
    Object.assign(this, { run, rex, read, now, changed, settingsOf: settings });
    this.project = null; // { main, name }: the first worktree
    this.settings = settings(null);
    this.problem = null; // { kind, text }
    this.loaded = false;
    this.items = [];
    this.ready = new Set();
    this.worktrees = [];
    this.ahead = new Map();
    this.details = new Map(); // id -> { data } or { error }, with the item's `updated`
    this.screens = new Map(); // block -> lines
    Object.assign(this, { self: null, terminals: new Map(), panes: [], agents: [], spaces: [] });
    this.resting = () => false; // given by app.js: whether nobody has used the board for a while
    this.requests = new Pulls(async (args) => {
      this.last.github = this.now();
      const r = await run("gh", args, { cwd: this.project.main }); // no gh, no login or no GitHub remote: no pull requests
      return r.code === 0 ? r.stdout : null;
    }, async (branches) => {
      const r = await run("git", ["for-each-ref", "--format=%(objectname) %(refname)", ...branches.map((b) => `refs/remotes/*/${b}`)], { cwd: this.project.main });
      return r.code === 0 ? parseRemotes(r.stdout) : null;
    }, now);
    this.reading = new Map(); // kind of read -> the one that is running
    this.held = null; // the backlog's version that `items` and `ready` are from, or null when bd has to be read
    this.last = { items: -Infinity, backlog: -Infinity, bd: -Infinity, terminals: -Infinity, screens: -Infinity, github: -Infinity };
    this.queue = Promise.resolve();
    this.sent = new Map(); // id -> when Build last started it
  }

  get pulls() {
    return this.settings.github ? this.requests.all : [];
  }
  get hidden() {
    return this.self ? !this.self.active : false;
  }

  async open(folder) {
    await this.find(folder);
    this.settings = this.settingsOf(this.project.main);
    this.changed();
    await Promise.all([this.refresh(), this.readTerminals()]);
  }

  // The project a folder is in, from any of its worktrees.
  async find(folder) {
    const r = await this.run("git", ["worktree", "list", "--porcelain"], { cwd: folder });
    const trees = r.code === 0 ? parseWorktrees(r.stdout) : [];
    this.worktrees = trees.length ? trees : [{ path: folder, branch: null }]; // no git: beads alone still works
    this.project = { main: this.worktrees[0].path, name: basename(this.worktrees[0].path) };
  }

  // One kind of read at a time: a slow one must not pile up behind itself. Resolves when the one that is running is done.
  once(kind, read) {
    const running = this.reading.get(kind);
    if (running) return running;
    this.last[kind] = this.now();
    const next = read().finally(() => this.reading.get(kind) === next && this.reading.delete(kind));
    this.reading.set(kind, next);
    return next;
  }

  // Called every second or so. `wall` says whether the screens are being looked at. Nothing stops while the board is hidden or
  // resting, because someone can still be looking at it.
  tick(wall = false) {
    if (!this.project) return;
    const due = (kind, ms) => this.now() - this.last[kind] >= ms * (this.hidden || this.resting() ? SLOWER : 1);
    if (due("terminals", TERMINALS_MS)) this.readTerminals();
    if (due("items", ITEMS_MS) || this.now() - this.last.bd >= BD_MS || this.moved()) this.refresh();
    if (wall && due("screens", SCREENS_MS)) this.readScreens();
  }

  // Changes with every write to beads and with no `--readonly` read, on bd 1.3.4 and 1.4.2. Only its contents do: reads change its time.
  // Null when it can't be told, as with a Dolt server or a bd that keeps its files elsewhere.
  version() {
    try {
      const folder = resolve(this.project.main, process.env.BEADS_DIR || ".beads");
      const { dolt_mode: mode, dolt_database: name } = JSON.parse(this.read(resolve(folder, "metadata.json")));
      return mode === "embedded" ? this.read(resolve(folder, "embeddeddolt", name, ".dolt/noms/manifest")) || null : null;
    } catch {
      return null;
    }
  }

  // Whether the backlog has changed since bd was read. It is looked at as often while the board is hidden or resting.
  moved() {
    if (!this.held || this.now() - this.last.backlog < BACKLOG_MS) return false;
    this.last.backlog = this.now();
    const version = this.version();
    return version !== null && version !== this.held;
  }

  // One bd at a time: it locks its database, and someone else may be writing.
  bd(args) {
    const answer = this.queue.then(async () => {
      const r = await this.run("bd", ["--readonly", ...args], { cwd: this.project.main });
      if (r.missing) throw { kind: "no-bd", text: "Couldn't run bd. Install beads and make sure bd is on your PATH." };
      if (r.code !== 0) throw bdProblem(problemIn(r.stderr) || problemIn(r.stdout));
      return r.stdout;
    });
    this.queue = answer.catch(() => {});
    return answer;
  }

  // bd is most of what a board costs, so it is skipped while the backlog hasn't changed. git is always read.
  // The last good items stay when a later read fails, and `problem` says that they are old.
  refresh() {
    return this.once("items", async () => {
      try {
        const version = this.version(); // before bd, so that a write during the reads is noticed next time
        let { items, ready } = this;
        if (!version || version !== this.held || this.now() - this.last.bd >= BD_MS) {
          this.held = null; // until these reads have worked
          this.last.bd = this.now();
          items = parseItems(await this.bd(["list", "--json", "--all", "-n", "0", "--brief"]));
          ready = parseIds(await this.bd(["ready", "--json", "-n", "0"]));
        }
        await this.find(this.project.main);
        const ahead = await this.countCommits(items);
        Object.assign(this, { items, ready, ahead, held: version, problem: null, loaded: true });
      } catch (e) {
        this.problem = e.kind ? e : { kind: "error", text: "Couldn't read what bd printed." };
      }
      this.changed();
      if (!this.problem) this.readPulls();
    });
  }

  // The user came back to the board. Reads are slower while its tab isn't showing or nobody uses it, so catch up.
  back() {
    if (!this.project) return;
    this.requests.back();
    if (this.now() - this.last.items > CAUGHT_UP_MS) this.refresh();
  }

  // Everything again, bd and GitHub too, however new it is.
  async renew() {
    this.requests.renew();
    const items = async () => {
      await this.reading.get("items"); // it may be one that skips bd
      this.held = null;
      await this.refresh();
    };
    await Promise.all([items(), this.readTerminals()]);
    if (!this.problem) await this.readPulls();
  }

  async countCommits(items) {
    const ids = items.map((i) => i.id);
    const base = this.worktrees[0].branch;
    const branches = this.worktrees.slice(1).map((w) => w.branch).filter((b) => base && b && itemIn(b, ids));
    return new Map(await Promise.all(branches.map(async (b) => {
      const r = await this.run("git", ["rev-list", "--count", `refs/heads/${base}..refs/heads/${b}`], { cwd: this.project.main });
      return [b, r.code === 0 ? Number(r.stdout.trim()) || 0 : 0];
    })));
  }

  // `progress` is given by the board, which joins the items with what is known so far. Finished items aren't in it, so that
  // GitHub isn't asked about them.
  async readPulls() {
    if (!this.settings.github || !this.progress) return;
    if (this.resting() && this.now() - this.last.github < REST_GITHUB_MS) return;
    return this.once("pulls", async () => {
      await this.requests.read(this.progress);
      this.changed();
    });
  }

  readTerminals() {
    return this.once("terminals", async () => {
      const found = await this.rex.read();
      if (!found) return;
      const sign = JSON.stringify([found.panes, found.agents, found.spaces, found.self?.active]);
      Object.assign(this, found);
      if (sign !== this.sign) this.changed(); // most reads find nothing new
      this.sign = sign;
    });
  }

  // `tiles` is given by the board too: the items on the wall.
  readScreens() {
    return this.once("screens", async () => {
      const wanted = this.tiles?.().map((i) => this.terminals.get(i.work?.pane?.pane)).filter(Boolean) ?? [];
      const found = await this.rex.screens(wanted);
      if (!found || JSON.stringify([...found]) === JSON.stringify([...this.screens])) return;
      this.screens = found;
      this.changed();
    });
  }

  // An item's full text, when it isn't here yet or the item has changed since.
  async readDetail(item) {
    const held = this.details.get(item.id);
    if (held && held.updated === item.updated && !(held.error && this.now() - held.at >= ITEMS_MS)) return;
    this.details.set(item.id, { ...held, updated: item.updated, at: this.now() }); // the old text stays until the new one is here
    let next;
    try {
      next = { data: JSON.parse(await this.bd(["show", item.id, "--json"]))[0] };
    } catch (e) {
      next = { error: e.text ?? "Couldn't read this item." };
    }
    this.details.set(item.id, { ...next, updated: item.updated, at: this.now() });
    this.changed();
  }

  justSent(id) {
    return this.now() - (this.sent.get(id) ?? -Infinity) < SENT_MS;
  }

  // Whether a Build may not have a tab of its own yet. Only this board knows, so it mustn't be forgotten.
  get starting() {
    return [...this.sent.keys()].some((id) => this.justSent(id));
  }

  // Resolves to null, or to why nothing was started.
  async start(plan) {
    if (this.justSent(plan.id)) return "It was started a moment ago.";
    this.sent.set(plan.id, this.now());
    const reason = await this.rex.start(plan, this.self?.session);
    this.reading.delete("terminals"); // one that began before the tab opened wouldn't have it
    await this.readTerminals();
    if (reason || this.spaces.some((s) => s.tabs.some((t) => t.name === safe(plan.name)))) this.sent.delete(plan.id); // it shows by itself now
    return reason;
  }
}
