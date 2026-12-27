import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";

const item = (id, over = {}) => ({
  id, title: `Title ${id}`, type: "task", priority: 2, status: "open", labels: [], parent: null,
  created: "2026-01-01T00:00:00Z", closed: null, blockers: [], ...over,
});
const trees = [{ path: "/r", branch: "main" }, { path: "/r/.worktrees/app-1-login", branch: "app-1-login" }];
const space = (tabs) => [{ id: "s", tabs: tabs.map(([id, name]) => ({ id, name, named: true })) }];

test("settings: each bad field falls back on its own", () => {
  const s = m.normalizeSettings({ target: "nope", confirm: false, command: "  ", labels: { you: "human" } });
  assert.deepEqual(s, { ...m.DEFAULTS, confirm: false, labels: { ...m.DEFAULTS.labels, you: "human" } });
  assert.deepEqual(m.normalizeSettings(null), m.DEFAULTS);
});

test("settings: each project keeps its own", () => {
  const all = { command: "agent", labels: { you: "human" }, projects: { "~/a/": { prompt: "A {id}", labels: { build: "go" } }, "/b": { target: "copy" }, "/c": 7 } };
  const a = m.settingsFor(all, "/home/a", "/home");
  assert.deepEqual([a.prompt, a.command, a.labels], ["A {id}", "agent", { build: "go", shape: "shape", you: "human" }]);
  assert.equal(m.settingsFor(all, "/b").target, "copy");
  assert.equal(m.settingsFor(all, "/b").prompt, m.DEFAULTS.prompt);
  assert.equal(m.settingsFor(all, "/c").command, "agent");
  const bad = { target: "copy", command: "mine", projects: { "/p": { target: "clipboard", command: "" } } };
  assert.deepEqual([m.settingsFor(bad, "/p").target, m.settingsFor(bad, "/p").command], ["copy", "mine"]); // not the defaults
  assert.deepEqual(m.settingsFor(null, "/new"), m.DEFAULTS);
  assert.deepEqual(m.settingsFor("broken", null), m.DEFAULTS);
});

test("fields: only those with text", () => {
  assert.deepEqual(m.fields({ design: " D ", notes: "" }), [{ title: "Design", text: "D" }]);
});

test("items: blockers and parent come from this item's own edges; odd ids are dropped", () => {
  const [a, ...rest] = m.parseItems(JSON.stringify([
    { id: "app-1", title: "A", priority: 0, status: "open", issue_type: "bug", dependencies: [
      { issue_id: "app-1", depends_on_id: "app-2", type: "blocks" },
      { issue_id: "app-1", depends_on_id: "app-3", type: "related" },
      { issue_id: "app-1", depends_on_id: "app-9", type: "parent-child" },
      { issue_id: "app-4", depends_on_id: "app-1", type: "blocks" }] },
    { id: "--force", title: "B" },
  ]));
  assert.deepEqual([a.blockers, a.parent, a.priority, a.labels], [["app-2"], "app-9", 0, []]);
  assert.equal(rest.length, 0);
});

test("ids match as whole words, longest first", () => {
  const ids = ["app-1", "app-1.2", "app-12"];
  assert.equal(m.itemIn("feat/app-1-login", ids), "app-1");
  assert.equal(m.itemIn("APP-12-x", ids), "app-12");
  assert.equal(m.itemIn("app-1.2-child", ids), "app-1.2");
  assert.equal(m.itemIn("app-1.3-child", ids), null);
  assert.equal(m.itemIn("myapp-1", ids), null);
  assert.equal(m.itemIn(null, ids), null);
});

test("worktrees: bare and prunable ones are skipped", () => {
  const text = "worktree /r\nHEAD a\nbranch refs/heads/main\n\nworktree /gone\nHEAD b\nprunable x\n\nworktree /r/w\nHEAD c\ndetached\n";
  assert.deepEqual(m.parseWorktrees(text), [{ path: "/r", branch: "main" }, { path: "/r/w", branch: null }]);
});

test("a pane joins its item by folder, or by tab name before a worktree exists", () => {
  const work = m.joinWork({
    items: [item("app-1"), item("app-2"), item("app-3")], worktrees: trees,
    panes: [
      { pane: "p1", terminal: "t1", tab: "a", cwd: "/r/.worktrees/app-1-login/src" },
      { pane: "p2", terminal: "t2", tab: "b", cwd: "/r" },
      { pane: "p3", terminal: "t3", tab: "c", cwd: "/elsewhere" },
    ],
    agents: [{ pane: "p1", status: "working", since: 5 }],
    spaces: space([["a", "x"], ["b", "app-2 Title"], ["c", "app-3 Title"]]),
  });
  assert.equal(work.get("app-1").pane.status, "working");
  assert.equal(work.get("app-2").pane.terminal, "t2");
  assert.equal(work.has("app-3"), false, "a tab in another project is not ours");
});

test("with several panes on an item, the most urgent agent wins", () => {
  const panes = ["p1", "p2", "p3"].map((p) => ({ pane: p, terminal: p, tab: "a", cwd: trees[1].path }));
  const work = m.joinWork({
    items: [item("app-1")], worktrees: trees, panes, spaces: space([["a", "x"]]),
    agents: [{ pane: "p1", status: "idle" }, { pane: "p3", status: "blocked" }],
  });
  assert.equal(work.get("app-1").pane.pane, "p3");
});

test("state: a person is needed before anything else; passed checks on a draft say nothing", () => {
  const pull = (checks, draft = false) => ({ number: 1, checks, draft });
  assert.equal(m.stateOf({ pane: { status: "blocked" }, pull: pull("failed") }).kind, "you");
  assert.equal(m.stateOf({ pane: { status: "working" }, pull: pull("failed") }).kind, "fail");
  assert.equal(m.stateOf({ pane: { status: "idle" }, pull: pull("passed") }).text, "Checks passed");
  assert.equal(m.stateOf({ pane: { status: "idle" }, pull: pull("passed", true) }).text, "Idle");
  assert.equal(m.stateOf(null).text, "No worktree or tab");
});

test("remote branches: the same one on two remotes, and names with slashes", () => {
  assert.deepEqual([...m.parseRemotes("c1 refs/remotes/origin/me/app-1\nc2 refs/remotes/fork/me/app-1\nc3 refs/remotes/origin/b\n\n")], [["me/app-1", " c1 c2"], ["b", " c3"]]);
  assert.equal(m.parseRemotes("").size, 0);
});

test("stages follow the worktree to the checks", () => {
  assert.deepEqual(m.stagesOf(null), ["none", "none", "none", "none"]);
  assert.deepEqual(m.stagesOf({ tree: {}, ahead: 2, pull: null }), ["done", "done", "none", "none"]);
  assert.deepEqual(m.stagesOf({ tree: {}, ahead: 2, pull: { checks: "running" } }), ["done", "done", "done", "run"]);
});

test("pull requests: check runs and commit statuses both count", () => {
  const of = (rollup) => m.parsePulls(JSON.stringify([{ url: "https://github.com/o/r/pull/1", headRefName: "b", number: 1, statusCheckRollup: rollup }]))[0].checks;
  assert.equal(of([]), null);
  assert.equal(of([{ status: "COMPLETED", conclusion: "SUCCESS" }, { state: "SUCCESS" }]), "passed");
  assert.equal(of([{ status: "IN_PROGRESS", conclusion: "" }, { state: "SUCCESS" }]), "running");
  assert.equal(of([{ status: "IN_PROGRESS", conclusion: "" }, { state: "FAILURE" }]), "failed");
});

const url = (n) => `https://github.com/o/r/pull/${n}`;
const pull = (number, branch, state = "open", over = {}) => ({ key: url(number), number, url: url(number), branch, state, draft: false, checks: null, ...over });
const pullFor = (it, pulls, worktrees = [trees[0]], others = []) => m.joinWork({ items: [it, ...others], worktrees, pulls }).get(it.id)?.pull?.number;
const busy = (over) => item("app-1", { status: "in_progress", ...over });

test("pr_url: only a web link to a pull request is kept, in one spelling", () => {
  const of = (pr_url) => m.parseItems(JSON.stringify([{ id: "a", metadata: { pr_url } }]))[0].link;
  for (const s of [url(7), `${url(7)}/files?w=1#x`, " https://GitHub.com/O/r/pull/7/ "]) assert.equal(of(s), url(7));
  for (const s of ["--web", "7", "http://github.com/o/r/pull/7", "file:///o/r/pull/7", "javascript:alert(1)", "https://u:p@github.com/o/r/pull/7",
    "https://github.com/o/r/issues/7", "https://github.com/o/r/pull/7x", `${url(7)} --web`, `x ${url(7)}`, 7, null, {}]) assert.equal(of(s), null, String(s));
  assert.equal(m.parseItems('[{"id":"a"}]')[0].link, null);
});

test("pull requests: found by id in the branch, with or without a worktree", () => {
  const merged = [pull(3, "app-1-login", "merged")];
  assert.equal(pullFor(busy(), merged), 3);
  assert.equal(pullFor(busy(), merged, trees), 3);
  assert.equal(pullFor(busy(), [pull(4, "app-1.2-child", "merged"), pull(5, "app-12-x")], trees, [item("app-1.2")]), undefined);
  assert.equal(pullFor(busy(), [pull(6, "odd")], [trees[0], { path: "/w/app-1", branch: "odd" }]), 6);
});

test("pull requests: with a worktree on a new branch, one from an earlier branch is earlier work", () => {
  const again = [trees[0], { path: "/w/app-1-again", branch: "app-1-again" }];
  const old = pull(3, "app-1-login", "merged");
  const work = m.joinWork({ items: [busy()], worktrees: again, pulls: [old] }).get("app-1");
  assert.equal(work.pull, null);
  assert.deepEqual(m.stagesOf(work), ["done", "none", "none", "none"]);
  assert.equal(m.stateOf(work).text, "No tab open");
  assert.equal(pullFor(busy(), [old, pull(4, "app-1-again")], again), 4);
  assert.equal(pullFor(busy(), [old, pull(4, "app-1-again", "merged")], again), 4);
  assert.equal(pullFor(busy({ link: url(3) }), [old], again), 3, "pr_url names it");
  assert.equal(pullFor(busy(), [old], [trees[0], { path: "/w/app-1", branch: null }]), 3, "no branch to go by");
});

test("pull requests: an open one wins, then the newest; pr_url comes first", () => {
  const b = "app-1-login";
  assert.equal(pullFor(busy(), [pull(9, b, "merged"), pull(4, b), pull(5, b)]), 5);
  assert.equal(pullFor(busy(), [pull(2, b, "merged"), pull(9, b, "merged")]), 9);
  assert.equal(pullFor(busy({ link: url(2) }), [pull(2, "other"), pull(9, b)]), 2);
  assert.equal(pullFor(busy({ link: url(2) }), [pull(2, "other", "merged"), pull(9, b, "merged")]), 2);
  assert.equal(pullFor(busy({ link: url(2) }), [pull(2, "other", "merged"), pull(9, b)]), 9, "a newer open one");
  assert.equal(pullFor(busy({ link: url(2) }), [pull(9, b)]), 9, "a link that can't be read");
});

test("an old merge doesn't move a ready item to In progress", () => {
  const items = [item("app-1")];
  const work = m.joinWork({ items, worktrees: [trees[0]], pulls: [pull(3, "app-1-login", "merged")] });
  assert.equal(m.sections(items, new Set(["app-1"]), work).ready.length, 1);
});

test("merged: says so and keeps its dots, after an agent that needs you or is working", () => {
  const w = (status, checks = null) => ({ tree: null, ahead: 0, pane: status && { status }, pull: pull(1, "b", "merged", { checks }) });
  const says = (...a) => m.stateOf(w(...a)).text;
  assert.deepEqual([says("blocked"), says("working"), says("done"), says("idle"), says(null)], ["Needs you", "Working", "Merged", "Merged", "Merged"]);
  assert.equal(says("idle", "failed"), "Merged");
  assert.deepEqual(m.stagesOf(w(null)), ["done", "done", "done", "done"]);
});

test("sections: bd decides what is ready; live work moves an item to In progress", () => {
  const items = [
    item("a", { priority: 3 }), item("b", { priority: 1 }), item("c", { blockers: ["a"] }), item("d", { blockers: ["z"] }),
    item("e", { status: "in_progress" }), item("f"), item("z", { status: "closed" }), item("g", { type: "epic" }),
  ];
  const s = m.sections(items, new Set(["a", "b", "f", "g"]), new Map([["f", { tree: {}, pane: { status: "blocked" } }]]));
  const ids = (k) => s[k].map((i) => i.id);
  assert.deepEqual([ids("progress"), ids("ready"), ids("waiting"), ids("later")], [["f", "e"], ["b", "a"], ["c"], ["d"]]);
  assert.deepEqual(s.waiting[0].waits, ["a"]);
});

// The sections of a board with app-1 in the given state, joined the way the board does it.
const boardOf = (over, { worktrees = [trees[0]], cwd, tab = "x", status = null } = {}) => {
  const items = [item("app-1", over), item("app-2")];
  const work = m.joinWork({
    items, worktrees, spaces: space([["a", tab]]),
    panes: cwd ? [{ pane: "p1", terminal: "t1", tab: "a", cwd }] : [],
    agents: status ? [{ pane: "p1", status, since: 5 }] : [],
  });
  return m.sections(items, new Set(["app-2"]), work);
};
const done = { status: "closed", closed: "2026-01-02T00:00:00Z" };
const finishedIds = (...a) => boardOf(...a).finished.map((i) => i.id);

test("finished: a closed item with an open tab is complete, whatever its agent is doing", () => {
  for (const status of ["idle", "done", "working", "blocked", null]) {
    const s = boardOf(done, { worktrees: trees, cwd: trees[1].path, status });
    assert.deepEqual([s.progress.length, s.finished.map((i) => [i.id, i.state.kind, i.state.text])], [0, [["app-1", "done", "Complete"]]], String(status));
    assert.equal(s.finished[0].work.pane.pane, "p1", "Go to tab has a pane to go to");
  }
  assert.deepEqual(finishedIds(done, { cwd: "/r", tab: "app-1 Title" }), ["app-1"], "a tab named after it");
});

test("finished: it leaves with its tab, and a leftover worktree doesn't keep it", () => {
  for (const worktrees of [trees, [trees[0]]]) {
    const s = boardOf(done, { worktrees });
    assert.deepEqual([s.progress, s.finished], [[], []]);
  }
});

test("finished: a tab outlives its removed worktree, for closed items only", () => {
  for (const cwd of [trees[1].path, "/w/app-1-login/src"]) {
    assert.deepEqual(finishedIds(done, { cwd }), ["app-1"]);
    const open = boardOf({}, { cwd });
    assert.deepEqual([open.progress, open.finished], [[], []]);
  }
  assert.deepEqual(finishedIds(done, { cwd: "/w/app-12-x" }), []);
  assert.deepEqual(finishedIds(done, { cwd: "/elsewhere", tab: "app-1 Title" }), [], "a tab in another project is not ours");
});

test("finished: last closed first", () => {
  const items = ["01", "03", "02"].map((d, n) => item(`app-${n}`, { status: "closed", closed: `2026-01-${d}T00:00:00Z` }));
  const work = new Map(items.map((i) => [i.id, { pane: { pane: i.id } }]));
  assert.deepEqual(m.sections(items, new Set(), work).finished.map((i) => i.id), ["app-1", "app-2", "app-0"]);
});

test("burn-up: running totals up to today", () => {
  const rows = m.burnup([item("a"), item("b", { created: "2026-01-02T10:00:00Z", status: "closed", closed: "2026-01-03T01:00:00Z" })], Date.parse("2026-01-04T12:00:00Z"));
  assert.deepEqual(rows.map((r) => [r.created, r.closed]), [[1, 0], [2, 0], [2, 1], [2, 1]]);
  assert.deepEqual(m.burnup([], 0), []);
});

test("map: columns are steps to go, unlinked items are only counted", () => {
  const map = m.layoutMap([item("a"), item("b", { blockers: ["a"] }), item("c", { blockers: ["b", "a"] }), item("lone"), item("old", { status: "closed" })]);
  assert.deepEqual(Object.fromEntries(map.nodes.map((n) => [n.id, n.x])), { a: 0, b: 1, c: 2 });
  assert.deepEqual([map.columns, map.rest, map.edges.length], [3, 1, 3]);
});

test("map: a folded epic stands in for its items", () => {
  const items = [item("e", { type: "epic" }), item("a", { parent: "e" }), item("b", { parent: "e", blockers: ["a"] }), item("c", { blockers: ["b"] })];
  const open = m.layoutMap(items);
  assert.deepEqual(open.lanes.map((l) => [l.id, l.w, l.folded]), [["e", 2, false]]);
  const folded = m.layoutMap(items, new Set(["e"]));
  assert.deepEqual(folded.nodes.map((n) => n.id), ["c"]);
  assert.deepEqual(folded.edges, [{ from: "e", to: "c" }]);
  assert.equal(folded.rest, 0);
});

test("map: links into and out of a folded epic run left to right", () => {
  const items = [
    item("e", { type: "epic" }), item("a", { parent: "e" }), item("b", { parent: "e", blockers: ["a", "x"] }),
    item("x"), item("y", { blockers: ["a"] }),
  ];
  const map = m.layoutMap(items, new Set(["e"]));
  const x = new Map([...map.nodes, ...map.lanes].map((n) => [n.id, n.x]));
  assert.equal(map.edges.length, 2);
  for (const e of map.edges) assert.ok(x.get(e.from) < x.get(e.to), `${e.from} -> ${e.to}`);
});

test("map: nodes never share a cell, and a loop in the data ends", () => {
  const items = Array.from({ length: 60 }, (_, i) => item(`n${i}`, { blockers: i ? [`n${Math.floor(i / 3)}`] : ["n59"] }));
  const cells = m.layoutMap(items).nodes.map((n) => `${n.x},${n.y}`);
  assert.equal(new Set(cells).size, 60);
});

test("trace follows both directions but not siblings", () => {
  const edges = [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "a", to: "d" }];
  assert.deepEqual([...m.trace(edges, "b")].sort(), ["a", "b", "c"]);
});

test("build: the prompt is one argument, whatever the title holds", () => {
  const s = { ...m.DEFAULTS, command: "agent --model 'big one'", prompt: "Do {id}: {title}" };
  const p = m.buildPlan(item("app-1", { title: "it's $(rm) $& done" }), s, "/my repo");
  assert.deepEqual(p.argv, ["agent", "--model", "big one", "Do app-1: it's $(rm) $& done"]);
  assert.equal(p.line, `cd '/my repo' && agent --model 'big one' 'Do app-1: it'\\''s $(rm) $& done'`);
  assert.ok(p.name.startsWith("app-1 "));
});

test("words", () => {
  assert.equal(m.dayName(Date.parse("2026-01-09T00:00:00Z") / 86400000), "9 Jan");
  assert.deepEqual([m.ago(null, 0), m.ago(1, 30000), m.ago(1, 300001), m.ago(1, 7200001), m.ago(1, 172800001)], ["", "now", "5m", "2h", "2d"]);
  assert.equal(m.bdProblem("Error: no beads database found\nHint").kind, "no-beads");
  const old = m.bdProblem("Error: failed to open database: schema version mismatch: database is at v66, binary expects v74; bd does not migrate a database without explicit consent — run `bd migrate schema` in that workspace to migrate, or set BD_IGNORE_SCHEMA_SKEW=1 to open it anyway");
  assert.equal(old.kind, "unmigrated");
  assert.match(old.text, /can't be undone, so back up .* before running .bd migrate schema.*at v66, and this bd expects v74/);
  assert.doesNotMatch(old.text, /BD_/);
  assert.equal(m.bdProblem("schema version mismatch: database is at v74, binary knows up to v66").kind, "error");
});

test("list: only the rows on screen can be selected, and each entry's place counts headings and Show more", () => {
  const rows = (name, n) => Array.from({ length: n }, (_, i) => item(`${name}-${i + 1}`));
  const s = { progress: rows("p", 1), finished: [], epics: [], ready: rows("r", m.FIRST + 3), waiting: [], later: rows("l", m.FIRST) };
  const ids = (entries) => entries.filter((e) => e.kind === "row").map((e) => e.item.id);
  const shut = m.listEntries(s, new Set());
  assert.deepEqual(ids(shut), ["p-1", ...s.ready.slice(0, m.FIRST).map((i) => i.id), ...s.later.map((i) => i.id)]);
  assert.deepEqual(shut.filter((e) => e.kind !== "row").map((e) => [e.kind, e.key]), [["heading", "progress"], ["heading", "ready"], ["more", "ready"], ["heading", "later"]]);
  assert.equal(shut.find((e) => e.kind === "more").hidden, 3);
  // Above the first Later row: 3 headings, the 1 + FIRST rows shown, and one Show more.
  assert.equal(shut.findIndex((e) => e.item?.id === "l-1"), 3 + 1 + m.FIRST + 1);
  const open = m.listEntries(s, new Set(["ready"]));
  assert.deepEqual(ids(open), [...s.progress, ...s.ready, ...s.later].map((i) => i.id));
  assert.equal(open.find((e) => e.kind === "more").all, true);
  assert.deepEqual(m.listEntries({ progress: [], finished: [], epics: [], ready: [], waiting: [], later: [] }, new Set()), []);
});

test("filter: any part of the id or title, ignoring case", () => {
  const i = item("app-12", { title: "Fix the Login (again)" });
  for (const text of ["app-12", "P-1", "login", "THE LOG", "(again)", "  fix ", "", "  "]) assert.equal(m.matches(i, text), true, text);
  for (const text of ["app-2", "log in", ".*", "bug"]) assert.equal(m.matches(i, text), false, text);
});

test("filter: the list shows every match, with no Show more and no empty sections", () => {
  const rows = (name, n) => Array.from({ length: n }, (_, i) => item(`${name}-${i + 1}`));
  const s = { progress: rows("p", 1), finished: rows("f", 1), epics: [], ready: rows("r", m.FIRST + 3), waiting: [], later: rows("l", m.FIRST) };
  const entries = m.listEntries(s, new Set(), "R-");
  assert.deepEqual(entries.map((e) => e.item?.id ?? [e.kind, e.key, e.count]), [["heading", "ready", m.FIRST + 3], ...s.ready.map((i) => i.id)]);
  assert.deepEqual(m.listEntries(s, new Set(), "f-1").map((e) => e.item?.id ?? e.key), ["finished", "f-1"]);
  assert.deepEqual(m.listEntries(s, new Set(), "nothing like it"), []);
  assert.deepEqual(m.listEntries(s, new Set(), "  "), m.listEntries(s, new Set()));
});

test("an agent that failed says so, until its pull request is merged", () => {
  const w = (state) => ({ pane: { status: "error", since: 5 }, pull: state && { state } });
  assert.deepEqual(m.stateOf(w(null)), { kind: "fail", text: "Agent failed", since: 5 });
  assert.equal(m.stateOf(w("merged")).text, "Merged");
});

// An epic with an epic in it, an empty one, a finished one, one in progress, and an item with children that isn't an epic.
const epic = (id, over) => item(id, { type: "epic", ...over });
const closed = (id, parent, day) => item(id, { parent, status: "closed", closed: `2026-02-0${day}T00:00:00Z` });
const FAMILY = [
  epic("e-1"), epic("e-2", { parent: "e-1" }), epic("e-3", { parent: "e-1" }), epic("e-4"), epic("e-5", { status: "in_progress" }),
  closed("a-1", "e-1", 1), closed("a-2", "e-1", 2), item("a-3", { parent: "e-1", blockers: ["b-1"] }), item("a-4", { parent: "e-1", status: "deferred" }),
  item("a-5", { parent: "e-1", priority: 1 }), item("a-6", { parent: "a-5" }), closed("a-7", "a-5", 3),
  item("b-1", { parent: "e-2", status: "in_progress" }), closed("c-1", "e-4", 1), item("d-1", { parent: "e-5" }),
];
const READY = new Set(["e-1", "e-2", "e-3", "e-4", "a-5", "a-6", "d-1"]); // bd says that epics are ready too

test("epics: every open one and any other item with children has a row, but one in progress has it there", () => {
  const s = m.sections(FAMILY, READY, new Map());
  assert.deepEqual(s.epics.map((i) => i.id), ["a-5", "e-1", "e-2", "e-3", "e-4"]);
  assert.deepEqual(s.ready.map((i) => i.id), ["a-6", "d-1"]);
  assert.deepEqual(s.progress.map((i) => i.id), ["b-1", "e-5"]);
  const working = m.sections(FAMILY, READY, new Map([["e-4", { tree: {}, pane: null }]]));
  assert.deepEqual([working.epics.length, working.progress.some((i) => i.id === "e-4")], [4, true]);
  assert.deepEqual(m.listEntries(s, new Set()).filter((e) => e.kind === "heading").map((e) => e.key), ["progress", "epics", "ready", "waiting", "later"]);
  assert.deepEqual(m.listEntries(s, new Set(), "TITLE E-3").map((e) => e.item?.id ?? e.key), ["epics", "e-3"]);
});

test("epics: items are counted at every depth, and epics aren't", () => {
  const all = m.families(FAMILY, READY, new Map());
  const { children, ...counts } = all.get("e-1");
  assert.deepEqual(counts, { total: 8, progress: 1, ready: 2, waiting: 1, later: 1, closed: 3, epics: 2, done: false, held: null });
  assert.deepEqual(children.map((c) => `${c.item.id} ${c.place}`),
    ["e-2 progress", "a-5 ready", "a-3 waiting", "a-4 later", "e-3 later", "a-2 closed", "a-1 closed"]);
  assert.deepEqual([all.get("a-5").total, all.get("a-5").closed], [2, 1]);
  assert.deepEqual([all.get("e-3").total, all.get("e-3").children], [0, []]);
  assert.equal(all.has("a-6"), false);
});

test("epics: what is said about their progress", () => {
  const all = m.families(FAMILY, READY, new Map());
  const says = (id, over) => m.progressWords({ ...FAMILY.find((i) => i.id === id), ...over }, all.get(id));
  assert.equal(says("e-1"), "1 in progress · 2 ready · 1 waiting · 1 later");
  assert.equal(says("e-3"), "no items yet");
  assert.equal(says("e-4"), "all done, ready to close");
  assert.equal(says("e-4", { status: "closed" }), "all done");
  assert.equal(says("e-4", { type: "feature" }), "all done, ready to close");
});

test("epics: one with an open epic in it isn't done", () => {
  const items = [epic("e-1"), epic("e-2", { parent: "e-1" }), closed("a-1", "e-1", 1)];
  const family = m.families(items, new Set(), new Map()).get("e-1");
  assert.equal(family.done, false);
  assert.equal(m.progressWords(items[0], family), "1 epic still open");
});

test("epics: a loop of parents ends, and a parent that isn't here is left out", () => {
  const items = [epic("e-1", { parent: "e-2" }), epic("e-2", { parent: "e-1" }), item("a-1", { parent: "e-1" }), item("a-2", { parent: "a-2" }), item("a-3", { parent: "gone" })];
  const all = m.families(items, new Set(["a-1"]), new Map());
  assert.deepEqual(m.sections(items, new Set(["a-1"]), new Map()).epics.map((i) => i.id), ["e-1", "e-2"]); // a-2 is its own parent
  assert.deepEqual([...all].map(([id, f]) => [id, f.total, f.children.length]), [["e-1", 1, 2], ["e-2", 1, 1]]);
});

test("epics: one that waits, or is put off, isn't ready to close", () => {
  const says = (over, blocker = {}) => {
    const items = [item("e-1", { type: "feature", ...over }), closed("a-1", "e-1", 1), item("b-1", blocker), item("b-2")];
    return m.progressWords(items[0], m.families(items, new Set(), new Map()).get("e-1"));
  };
  assert.equal(says({ blockers: ["b-1"] }), "all done, waiting on b-1");
  assert.equal(says({ blockers: ["b-1", "b-2"] }), "all done, waiting on 2 items");
  assert.equal(says({ blockers: ["b-1"] }, { status: "closed" }), "all done, ready to close");
  assert.equal(says({ status: "blocked" }), "all done, waiting on something else");
  assert.equal(says({ status: "deferred" }), "all done, deferred");
  assert.equal(says({ status: "in_progress" }), "all done, ready to close");
  assert.equal(says({ status: "closed", blockers: ["b-1"] }), "all done");
});

test("epics: one with only closed epics in it is done, though they were empty", () => {
  const items = [epic("e-1"), epic("e-2", { parent: "e-1", status: "closed" }), epic("e-3")];
  const all = m.families(items, new Set(), new Map());
  assert.deepEqual(items.map((i) => m.progressWords(i, all.get(i.id))), ["all done, ready to close", "no items", "no items yet"]);
});
