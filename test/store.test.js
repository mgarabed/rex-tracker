import { test } from "node:test";
import assert from "node:assert/strict";
import { Board } from "../src/board.js";
import { DEFAULTS } from "../src/model.js";
import { Rex, appOf, terminalsOf } from "../src/rex.js";
import { Store } from "../src/store.js";

const ITEMS = [
  { id: "app-1", title: "One", status: "in_progress", updated_at: "a" }, { id: "app-2", title: "Two", status: "open", updated_at: "a" },
];
const ok = (stdout) => ({ code: 0, stdout: typeof stdout === "string" ? stdout : JSON.stringify(stdout), stderr: "" });
const no = (stderr, over = {}) => ({ code: 1, stdout: "", stderr, ...over });
const terminal = (over) => ({ block: "b1", window: "w1", session: "s", name: "app-1 One", active: false, cwd: "/r", records: {}, ...over });

// A computer where every program answers from `says`: a value, or a function of the arguments. It has no files, so bd is
// always read, until `backlog` gives it bd's.
function computer(says = {}) {
  const state = { calls: [], files: {}, running: 0, most: 0, now: 1e6, terminals: [terminal({ block: "me", window: "w0", name: "Beads", active: true })] };
  const answers = {
    "git worktree": ok("worktree /r\nbranch refs/heads/main\n\nworktree /r/.worktrees/app-1-one\nbranch refs/heads/app-1-one\n"),
    "git rev-list": ok("3\n"), "bd list": ok(ITEMS), "bd ready": ok([{ id: "app-2" }]), "bd show": ([, , id]) => ok([{ id, description: `About ${id}` }]),
    "git for-each-ref": ok(""), "gh repo": ok({ url: "https://github.com/o/r" }), "gh api": ok({ data: { repository: { b0: { nodes: [] } } } }), "rex do": () => ok({ terminals: state.terminals }), "rex window": ok({ window_id: "w9", block_ids: ["b9"] }), "rex focus": ok(""), ...says,
  };
  const run = async (command, args, options) => {
    state.calls.push([command, ...args]);
    const name = `${command} ${args.find((a) => !a.startsWith("--"))}`;
    if (command === "bd") state.most = Math.max(state.most, ++state.running);
    await new Promise((r) => setImmediate(r));
    if (command === "bd") state.running--;
    const answer = answers[name] ?? no(`no answer for ${name}`);
    return typeof answer === "function" ? answer(args, options) : answer;
  };
  const rex = new Rex({ run, block: "me", wait: async () => {} });
  const read = (path) => {
    if (path in state.files) return state.files[path];
    throw new Error(`no file ${path}`);
  };
  const store = new Store({ run, rex, read, settings: () => ({ ...DEFAULTS }), now: () => state.now });
  store.progress = () => store.items.filter((i) => i.status === "in_progress");
  return Object.assign(state, { store, rex, answers, count: (name) => state.calls.filter((c) => c.join(" ").includes(name)).length });
}

test("open: finds the project from a worktree and reads it, without ever writing to beads", async () => {
  const c = computer();
  await c.store.open("/r/.worktrees/app-1-one/src");
  assert.deepEqual(c.store.project, { main: "/r", name: "r" });
  assert.equal(c.store.items.length, 2);
  assert.deepEqual([...c.store.ahead], [["app-1-one", 3]]);
  await c.store.readDetail(c.store.items[1]);
  assert.equal(c.store.details.get("app-2").data.description, "About app-2");
  for (const call of c.calls.filter(([name]) => name === "bd")) assert.equal(call[1], "--readonly");
});

test("bd runs one at a time, and a slow read doesn't pile up", async () => {
  const c = computer();
  await c.store.open("/r");
  await Promise.all([c.store.refresh(), c.store.refresh(), c.store.readDetail(c.store.items[0]), c.store.readDetail(c.store.items[1])]);
  assert.equal(c.most, 1);
  assert.equal(c.count("bd --readonly list"), 2);
});

test("a failed read keeps the last good items and says why, and the next good one clears it", async () => {
  const c = computer();
  await c.store.open("/r");
  for (const [answer, text] of [[no("warning: no role\n  Fix: set one\nError: database is locked\nmore"), /database is locked/], [no('warning: no role\n{\n  "error": "database is at v74, binary knows up to v66",\n  "hint": "x"\n}\n'), /^database is at v74, binary knows up to v66$/], [ok("not json"), /what bd printed/], [no("", { code: 127, missing: true }), /Install beads/]]) {
    c.answers["bd list"] = answer;
    await c.store.refresh();
    assert.match(c.store.problem.text, text);
    assert.equal(c.store.items.length, 2);
    assert.equal(c.store.loaded, true);
  }
  c.answers["bd list"] = ok(ITEMS);
  await c.store.refresh();
  assert.equal(c.store.problem, null);
});

test("an item's text is read once, again when it changes, and a failure isn't asked about over and over", async () => {
  const c = computer();
  await c.store.open("/r");
  const [item] = c.store.items;
  await c.store.readDetail(item);
  await c.store.readDetail(item);
  assert.equal(c.count("bd --readonly show"), 1);
  await c.store.readDetail({ ...item, updated: "b" });
  assert.equal(c.count("bd --readonly show"), 2);
  c.answers["bd show"] = no("Error: gone");
  for (let i = 0; i < 3; i++) await c.store.readDetail({ ...item, updated: "c" });
  assert.equal(c.count("bd --readonly show"), 3);
  assert.match(c.store.details.get(item.id).error, /gone/);
  c.now += 10000;
  await c.store.readDetail({ ...item, updated: "c" });
  assert.equal(c.count("bd --readonly show"), 4);
});

test("tick: reads what is due, and less often while the board's tab isn't showing", async () => {
  const c = computer();
  await c.store.open("/r");
  const reads = async (ms) => {
    const before = c.count("bd --readonly list");
    c.now += ms;
    c.store.tick();
    await new Promise((r) => setTimeout(r, 20));
    return c.count("bd --readonly list") - before;
  };
  assert.deepEqual([await reads(5000), await reads(5000)], [0, 1]);
  c.terminals[0].active = false;
  await c.store.readTerminals();
  assert.deepEqual([await reads(20000), await reads(30000)], [0, 1]);
});

const META = "/r/.beads/metadata.json";
const MANIFEST = "/r/.beads/embeddeddolt/app/.dolt/noms/manifest";

// A computer with bd's files, open on its project. `reads` counts the times bd is read in a tick after `ms`.
async function backlog() {
  delete process.env.BEADS_DIR;
  const c = computer();
  c.files = { [META]: JSON.stringify({ dolt_mode: "embedded", dolt_database: "app" }), [MANIFEST]: "v1" };
  await c.store.open("/r");
  c.reads = async (ms) => {
    const before = c.count("bd --readonly list");
    c.now += ms;
    c.store.tick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(c.count("bd --readonly list"), c.count("bd --readonly ready"));
    return c.count("bd --readonly list") - before;
  };
  return c;
}

test("an unchanged backlog: bd is skipped, and worktrees, commits and pushes are still read", async () => {
  const c = await backlog();
  c.store.progress = () => c.store.items.slice(0, 1).map((i) => ({ ...i, work: { tree: c.store.worktrees[1] } }));
  c.answers["git rev-list"] = ok("4\n");
  const git = () => ["git worktree", "git rev-list", "git for-each-ref"].map(c.count);
  const before = git();
  assert.equal(await c.reads(10000), 0);
  assert.deepEqual(git(), before.map((n) => n + 1));
  assert.deepEqual([...c.store.ahead], [["app-1-one", 4]]);
  assert.deepEqual([c.store.items.length, c.store.ready.has("app-2"), c.store.problem], [2, true, null]);
  c.now += 6000;
  c.store.back();
  assert.equal(await c.reads(0), 0);
});

test("a changed backlog: it shows within about two seconds, hidden or not", async () => {
  const c = await backlog();
  for (const active of [true, false]) {
    c.terminals[0].active = active;
    await c.store.readTerminals();
    assert.equal(await c.reads(2000), 0);
    c.files[MANIFEST] += "+";
    assert.deepEqual([await c.reads(1000), await c.reads(1000), await c.reads(2000)], [0, 1, 0]);
  }
});

test("a write while bd is being read is noticed next time", async () => {
  const c = await backlog();
  c.answers["bd ready"] = () => {
    c.files[MANIFEST] = "v3";
    return ok([]);
  };
  c.files[MANIFEST] = "v2";
  assert.deepEqual([await c.reads(2000), await c.reads(2000), await c.reads(2000)], [1, 1, 0]);
});

test("an unchanged backlog is still read every 5 minutes, for deferred items, hidden or not", async () => {
  const c = await backlog();
  for (const active of [true, false]) {
    c.terminals[0].active = active;
    await c.store.readTerminals();
    assert.deepEqual([await c.reads(299000), await c.reads(1000)], [0, 1]);
  }
});

test("bd is read as before when its version can't be told, after a failed read, and with r", async () => {
  const c = await backlog();
  const { [META]: meta, [MANIFEST]: manifest } = c.files;
  for (const files of [{ [META]: meta }, { [MANIFEST]: manifest }, { [META]: "{", [MANIFEST]: manifest }, { [META]: meta, [MANIFEST]: "" },
    { [META]: JSON.stringify({ dolt_mode: "server", dolt_database: "app" }), [MANIFEST]: manifest }]) {
    c.files = files;
    assert.deepEqual([await c.reads(2000), await c.reads(8000), await c.reads(2000), await c.reads(8000)], [0, 1, 0, 1]);
  }
  c.files = { [META]: meta, [MANIFEST]: manifest };
  assert.deepEqual([await c.reads(10000), await c.reads(10000)], [1, 0]);

  c.answers["bd ready"] = no("Error: database is locked");
  c.files[MANIFEST] = "v2";
  assert.equal(await c.reads(2000), 1);
  assert.match(c.store.problem.text, /locked/);
  c.answers["bd ready"] = ok([]);
  assert.deepEqual([await c.reads(2000), await c.reads(8000), await c.reads(10000)], [0, 1, 0]);
  assert.equal(c.store.problem, null);

  const before = c.count("bd --readonly list");
  c.store.refresh(); // one that skips bd is running when r is pressed
  await c.store.renew();
  assert.equal(c.count("bd --readonly list"), before + 1);
});

test("tick: the wall's screens follow their tabs, slower but never stopped while the board seems hidden", async () => {
  const c = computer();
  let n = 0;
  c.answers["rex do"] = (args) => ok(args.join(" ").includes("screens") ? { screens: [{ block: "b1", text: `line ${++n}` }] } : { terminals: c.terminals });
  c.terminals.push(terminal());
  c.store.tiles = () => [{ work: { pane: { pane: "b1" } } }];
  await c.store.open("/r");
  const reads = async (ms, wall = true) => {
    const before = n;
    c.now += ms;
    c.store.tick(wall);
    await new Promise((r) => setTimeout(r, 20));
    return n - before;
  };
  assert.deepEqual([await reads(3000, false), await reads(0), await reads(2000), await reads(1000)], [0, 1, 0, 1]);
  c.terminals[0].active = false;
  await c.store.readTerminals();
  assert.equal(c.store.hidden, true);
  assert.deepEqual([await reads(3000), await reads(12000)], [0, 1]);
  assert.deepEqual(c.store.screens.get("b1"), ["line 3"]);
});

test("a resting board reads five times less often, and no less when it is hidden too", async () => {
  for (const active of [true, false]) {
    const c = await backlog();
    let screens = 0;
    c.answers["rex do"] = (args) => (args.join(" ").includes("screens") ? (screens++, ok({ screens: [] })) : ok({ terminals: c.terminals }));
    c.terminals.push(terminal());
    c.store.tiles = () => [{ work: { pane: { pane: "b1" } } }];
    c.terminals[0].active = active;
    await c.store.readTerminals();
    await c.store.readScreens();
    c.store.resting = () => true;
    const counts = () => [c.count("rex do") - screens, screens, c.count("git worktree")];
    const reads = async (ms) => {
      const before = counts();
      c.now += ms;
      c.store.tick(true);
      await new Promise((r) => setTimeout(r, 20));
      return counts().map((n, i) => n - before[i]);
    };
    assert.deepEqual([await reads(9000), await reads(1000), await reads(5000), await reads(34000), await reads(1000)],
      [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1]]);
    c.files[MANIFEST] += "+";
    assert.equal(await c.reads(2000), 1, "a changed backlog is noticed as soon");
    assert.deepEqual([await c.reads(299000), await c.reads(1000)], [0, 1]);
  }
});

const PULL = { number: 3, url: "https://github.com/o/r/pull/3", headRefName: "app-1-one", state: "OPEN" };
const settle = () => new Promise((r) => setTimeout(r, 20));

test("pull requests: asks about the branches of the items in progress, again after a push, and never without any", async () => {
  const c = computer({ "gh api": ok({ data: { repository: { b0: { nodes: [PULL] } } } }) });
  c.store.progress = () => c.store.items.filter((i) => i.status === "in_progress").map((i) => ({ ...i, work: { tree: c.store.worktrees[1], pull: c.store.pulls[0] } }));
  await c.store.open("/r");
  await settle();
  assert.equal(c.store.pulls[0].number, 3);
  assert.equal(c.count("gh api"), 1);
  assert.deepEqual(c.calls.find((x) => x[1] === "for-each-ref").slice(2), ["--format=%(objectname) %(refname)", "refs/remotes/*/app-1-one"]);
  const asks = async (ms) => {
    const before = c.count("gh api");
    c.now += ms;
    c.store.tick();
    await settle();
    return c.count("gh api") - before;
  };
  assert.equal(await asks(10000), 0);
  c.answers["git for-each-ref"] = ok("c1 refs/remotes/origin/app-1-one\n");
  assert.equal(await asks(10000), 1);
  c.answers["git for-each-ref"] = no("");
  assert.equal(await asks(10000), 0, "git failing isn't a push");
  c.answers["bd list"] = ok(ITEMS.map((i) => ({ ...i, status: "closed" })));
  assert.equal(await asks(9000000), 0, "the worktree is still there");
});

test("a finished item whose tab is open: its screen is read, and GitHub isn't asked about it", async () => {
  const c = computer({ "gh api": ok({ data: { repository: { b0: { nodes: [PULL] } } } }) });
  const asked = [];
  c.answers["bd list"] = ok(ITEMS.map((i) => (i.id === "app-1" ? { ...i, status: "closed" } : i)));
  c.answers["rex do"] = (args) => {
    const screens = args.join(" ").includes("screens");
    if (screens) asked.push(args.join(" "));
    return ok(screens ? { screens: [{ block: "b1", text: "All done." }] } : { terminals: c.terminals });
  };
  c.terminals.push(terminal({ cwd: "/r/.worktrees/app-1-one" }));
  const board = new Board(c.store);
  c.store.progress = () => (board.update(), board.sections.progress); // as app.js does
  c.store.tiles = () => (board.update(), board.tiles());
  await c.store.open("/r");
  await c.store.readScreens();
  await settle();
  assert.deepEqual(board.tiles().map((i) => i.id), ["app-1"]);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /b1/);
  assert.deepEqual(c.store.screens.get("b1"), ["All done."]);
  c.now += 9000000;
  await c.store.renew();
  assert.deepEqual([c.count("gh "), c.count("for-each-ref")], [0, 0]);
});

test("pull requests: r asks at once and waits for the answer, and coming back asks after a minute", async () => {
  const c = computer({ "gh api": ok({ data: { repository: { b0: { nodes: [PULL] } } } }) });
  c.store.progress = () => c.store.items.slice(0, 1).map((i) => ({ ...i, work: { tree: c.store.worktrees[1], pull: c.store.pulls[0] } }));
  c.store.back(); // before the project is known
  await c.store.open("/r");
  await settle();
  c.now += 1000;
  c.answers["gh api"] = ok({ data: { repository: { b0: { nodes: [{ ...PULL, state: "MERGED" }, { ...PULL, number: 4, url: PULL.url.replace("3", "4") }] } } } });
  await c.store.renew();
  assert.equal(c.count("gh api"), 2);
  assert.equal(c.store.pulls.length, 2);
  c.now += 60000;
  await c.store.refresh();
  await settle();
  assert.equal(c.count("gh api"), 2);
  c.now += 6000;
  c.store.back();
  await settle();
  assert.equal(c.count("gh api"), 3);
});

test("pull requests: a resting board asks at most every 5 minutes, and as usual once it is used", async () => {
  const running = { ...PULL, commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } };
  const c = computer({ "gh api": ok({ data: { repository: { b0: { nodes: [running] } } } }) });
  c.store.progress = () => c.store.items.slice(0, 1).map((i) => ({ ...i, work: { tree: c.store.worktrees[1], pull: c.store.pulls[0] } }));
  await c.store.open("/r");
  await settle();
  assert.equal(c.store.pulls[0].checks, "running");
  const asks = async (ms) => {
    const before = c.count("gh api");
    c.now += ms;
    c.store.tick();
    await settle();
    return c.count("gh api") - before;
  };
  assert.equal(await asks(60000), 1);
  c.store.resting = () => true;
  assert.deepEqual([await asks(60000), await asks(239000), await asks(50000), await asks(60000)], [0, 0, 1, 0]);
  c.answers["git for-each-ref"] = ok("c1 refs/remotes/origin/app-1-one\n");
  assert.deepEqual([await asks(60000), await asks(180000)], [0, 1], "a push waits too");
  c.now += 60000;
  c.store.resting = () => false;
  c.store.back();
  await settle();
  assert.equal(await asks(0), 0);
  assert.equal(c.count("gh api"), 5);
});

test("no git, no gh and no Rex: beads alone still works", async () => {
  const c = computer({ "git worktree": no("not a git repository"), "gh repo": no("", { missing: true }), "rex do": no("", { missing: true }) });
  await c.store.open("/r");
  assert.equal(c.store.project.main, "/r");
  assert.equal(c.store.items.length, 2);
  assert.deepEqual([c.store.pulls, c.store.panes, c.store.hidden], [[], [], false]);
  assert.match(await c.store.start({ id: "app-2", name: "app-2 Two", folder: "/r", argv: ["agent"] }), /isn't running in Rex/);
});

test("Rex: the most urgent agent of a terminal, tabs nobody named, and not the board itself", () => {
  const t = terminalsOf([
    terminal({ block: "me", window: "w0" }),
    terminal({ records: [{ state: "idle" }, { state: "blocked", updated_at: "2026-01-01T00:00:00Z" }, { state: "odd" }] }),
    terminal({ block: "b2", window: "w2", name: "Window 1ff06d9a" }),
  ], "me");
  assert.equal(t.self.window, "w0");
  assert.deepEqual(t.panes.map((p) => p.pane), ["b1", "b2"]);
  assert.deepEqual(t.agents, [{ pane: "b1", status: "blocked", since: Date.parse("2026-01-01T00:00:00Z") }]);
  assert.deepEqual(t.spaces[0].tabs.map((x) => x.named), [true, false]);
  assert.deepEqual(terminalsOf({}, "me").panes, []); // Lua's empty list
  assert.equal(terminalsOf([terminal({ records: [{ state: "working" }, { state: "error" }] })], "me").agents[0].status, "error");
});

const plan = { id: "app-2", name: "app-2 Two\x1b[2J", folder: "/r", argv: ["agent", "--x", "it's; $(rm) `all`"] };

test("build: opens a background tab with the arguments as they are, once", async () => {
  const c = computer();
  await c.store.open("/r");
  c.terminals.push(terminal({ block: "b9", window: "w9", name: "something else" }));
  assert.equal(await c.store.start(plan), null);
  const call = c.calls.find((x) => x[1] === "window");
  assert.deepEqual(call, ["rex", "window", "new", "app-2 Two", "-s", "s", "-c", "/r", "--focus=false", "--interactive", "--json", "--", ...plan.argv]);
  assert.match(await c.store.start(plan), /a moment ago/);
  c.now += 120000;
  assert.equal(await c.store.start(plan), null);
});

test("build: says why nothing started, closes the tab that failed, and can be tried again", async () => {
  const c = computer();
  await c.store.open("/r");
  assert.match(await c.store.start(plan), /ended straight away/);
  c.terminals.push(terminal({ block: "b9", window: "w9", exit: { exit_code: 127 } }));
  c.answers["rex do"] = (args) => ok(args.join(" ").includes("screens") ? { screens: [{ block: "b9", text: "\nagent: \x1b[31mnot found\n\n" }] } : { terminals: c.terminals });
  assert.equal(await c.store.start(plan), "agent: not found");
  assert.deepEqual(c.calls.filter((x) => x[2] === "close"), [["rex", "window", "close", "w9", "-s", "s"]]);
  c.answers["rex window"] = no("Error: no such folder\n");
  assert.equal(await c.store.start(plan), "Error: no such folder");
});

test("build: a failure after a slow shell is still seen, and an agent that speaks ends the wait", async () => {
  for (const [end, answer, looks] of [[{ exit: { exit_code: 127 } }, "It ended with exit code 127.", 7], [{ records: [{ state: "idle" }] }, null, 7], [{}, null, 10]]) {
    const c = computer();
    await c.store.open("/r");
    const tab = terminal({ block: "b9", window: "w9", exit: null, records: [] });
    c.terminals.push(tab);
    let n = 0;
    c.rex.wait = async () => ++n === 7 && Object.assign(tab, end);
    assert.equal(await c.store.start(plan), answer);
    assert.equal(n, looks);
  }
});

// Rex with an app that shows what it is asked to, in a computer with a tab in another session.
function shown(says = {}) {
  const c = computer({
    "rex client": () => ok({ clients: c.clients }),
    "rex -C": (args) => {
      const wanted = args.find((a) => a.startsWith("window_id=")).slice(10);
      const { session } = c.terminals.find((t) => t.window === wanted);
      for (const t of c.terminals) if (t.session === session) t.active = t.window === wanted;
      return ok("");
    },
    ...says,
  });
  c.terminals.push(terminal({ session: "s2" }));
  c.clients = [{ client_id: "mac", info: { kind: "app" }, connection_state: "connected" }];
  c.did = () => c.calls.filter((x) => x[1] === "-C" || x[1] === "focus");
  return c;
}

test("go: has the app show the tab, in any session, and then picks its pane", async () => {
  for (const session of ["s", "s2"]) {
    const c = shown();
    c.terminals[1].session = session;
    assert.equal(await c.rex.go({ session, block: "b1" }), null);
    assert.deepEqual(c.did(), [
      ["rex", "-C", "mac", "do", "session.select", `session_id=${session}`, "window_id=w1"], ["rex", "focus", "b1", "-s", session],
    ]);
  }
});

test("go: says why the tab isn't showing, and then leaves the active tab alone", async () => {
  const at = { session: "s2", block: "b1" };
  const go = async (says, change = () => {}) => {
    const c = shown(says);
    change(c);
    const said = await c.rex.go(at);
    assert.equal(c.count("rex focus"), 0);
    return said;
  };
  assert.match(await go({ "rex -C": no("Error: Turn on Remote Control in Settings under General.") }), /^To go to tabs, turn on Remote Control/);
  assert.equal(await go({ "rex -C": no("Error: no\x1b[2J window\n") }), "Rex didn't show the tab: no window");
  assert.equal(await go({ "rex -C": ok("") }), "Rex didn't show the tab.");
  assert.match(await go({}, (c) => (c.clients = [{ client_id: "cli", info: { kind: "cli" }, connection_state: "connected" }, { client_id: "x" }])), /^No Rex app/);
  assert.match(await go({ "rex client": no("Error: no server") }), /no server$/);
  assert.match(await go({ "rex do": no("") }), /isn't answering/);
  assert.equal(await go({}, (c) => c.terminals.pop()), "That tab has closed.");
  assert.equal(await go({ "rex -C": () => ok("") }, (c) => {
    c.rex.wait = async () => c.terminals.splice(1);
  }), "That tab has closed.");
});

test("go: waits for an app that is slow to show the tab", async () => {
  const c = shown({ "rex -C": ok("") });
  let n = 0;
  c.rex.wait = async () => ++n === 3 && (c.terminals[1].active = true);
  assert.equal(await c.rex.go({ session: "s2", block: "b1" }), null);
  assert.equal(n, 3);
});

test("go: uses the app the board is used from, then the newest in its session, then the newest", () => {
  const app = (client_id, connected_at, session_ids, over) => ({ client_id, info: { kind: "app" }, connection_state: "connected", connected_at, session_ids, ...over });
  const apps = [
    app("mac", "2026-01-01T09:00:00Z", ["s"]), app("phone", "2026-01-01T12:00:00+05:00", ["s"]),
    app("other", "2026-01-03T00:00:00Z"), app("lost", "2026-01-04T00:00:00Z", ["s"], { connection_state: "reconnecting" }),
  ];
  assert.equal(appOf(apps, { session: "s", owner: "phone" }).client_id, "phone");
  assert.equal(appOf(apps, { session: "s", owner: "lost" }).client_id, "mac");
  assert.equal(appOf(apps, { session: "s9" }).client_id, "other");
  assert.equal(appOf(apps, null).client_id, "other");
  assert.equal(appOf({}, null), null);
});
