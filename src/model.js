// Everything here is plain data in, plain data out: no Rex, no I/O. Shared with herdr-tracker, a board for another app.

export const DEFAULTS = {
  target: "tab", // what Build does: "tab" (a new background tab) or "copy" (show the command to run)
  confirm: true,
  command: "claude",
  prompt: "Work on beads item {id}. Run `bd show {id}` to read it, then work in a git worktree on a branch that starts with {id}.",
  labels: { build: "build", shape: "shape", you: "you" },
  github: true,
};
export const TARGETS = ["tab", "copy"];
export const HINTS = ["build", "shape", "you"];

// Settings come from a file people can edit, so every field is checked on its own. A bad one is as in `fallback`.
export function normalizeSettings(raw, fallback = DEFAULTS) {
  const r = raw && typeof raw === "object" ? raw : {};
  const text = (v, other) => (typeof v === "string" && v.trim() ? v.trim() : other);
  const bool = (v, other) => (typeof v === "boolean" ? v : other);
  const labels = r.labels && typeof r.labels === "object" ? r.labels : {};
  return {
    target: TARGETS.includes(r.target) ? r.target : fallback.target,
    confirm: bool(r.confirm, fallback.confirm),
    command: text(r.command, fallback.command),
    prompt: text(r.prompt, fallback.prompt),
    labels: Object.fromEntries(HINTS.map((h) => [h, text(labels[h], fallback.labels[h])])),
    github: bool(r.github, fallback.github),
  };
}

// The settings file holds settings for every project, and `projects` holds what differs in one, by its main checkout.
export function settingsFor(all, project, home = "") {
  const base = all && typeof all === "object" && !Array.isArray(all) ? all : {};
  const full = (path) => (path.startsWith("~/") ? home + path.slice(1) : path).replace(/\/+$/, "");
  const own = Object.entries(base.projects && typeof base.projects === "object" ? base.projects : {}).find(([path]) => full(path) === project)?.[1];
  return normalizeSettings(own, normalizeSettings(base));
}

// ---- beads

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const BLOCKING = new Set(["blocks", "conditional-blocks", "waits-for"]);

export function parseItems(text) {
  const rows = JSON.parse(text);
  if (!Array.isArray(rows)) throw new Error("bd did not return a list.");
  return rows
    .filter((r) => r && typeof r.id === "string" && ID.test(r.id))
    .map((r) => {
      const deps = Array.isArray(r.dependencies) ? r.dependencies : [];
      return {
        id: r.id,
        title: String(r.title ?? ""),
        type: String(r.issue_type ?? "task"),
        priority: Number.isInteger(r.priority) ? r.priority : 2,
        status: String(r.status ?? "open"),
        labels: Array.isArray(r.labels) ? r.labels.map(String) : [],
        parent: r.parent || deps.find((d) => d.type === "parent-child" && d.issue_id === r.id)?.depends_on_id || null,
        created: r.created_at ?? null,
        closed: r.closed_at ?? null,
        updated: r.updated_at ?? null,
        link: prLink(r.metadata?.pr_url),
        blockers: deps.filter((d) => BLOCKING.has(d.type) && d.issue_id === r.id).map((d) => d.depends_on_id),
      };
    });
}

export function parseIds(text) {
  const rows = JSON.parse(text);
  return new Set(Array.isArray(rows) ? rows.map((r) => r?.id).filter(Boolean) : []);
}

export function hintOf(item, labels) {
  return HINTS.find((h) => item.labels.includes(labels[h])) ?? null;
}

// ---- git

export function parseWorktrees(text) {
  return text
    .split(/\n\n+/)
    .map((block) => {
      const lines = block.split("\n");
      const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
      const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
      return path && !lines.some((l) => l === "bare" || l.startsWith("prunable")) ? { path, branch } : null;
    })
    .filter(Boolean);
}

// The item a branch, folder or tab name is about. An id must stand alone, so "app-1" is not in "app-12" or "app-1.2".
// The longest id wins.
export function itemIn(text, ids) {
  const s = String(text ?? "").toLowerCase();
  let best = null;
  for (const id of ids) {
    if (best && id.length <= best.length) continue;
    const needle = id.toLowerCase();
    for (let i = s.indexOf(needle); i >= 0; i = s.indexOf(needle, i + 1)) {
      const before = s[i - 1] ?? "";
      const after = s.slice(i + needle.length);
      if (!/[a-z0-9.]/.test(before) && !/^(?:[a-z0-9]|\.[a-z0-9])/.test(after)) {
        best = id;
        break;
      }
    }
  }
  return best;
}

// What git's remotes have of each branch, from `<commit> refs/remotes/<remote>/<branch>` lines.
export function parseRemotes(text) {
  const out = new Map();
  for (const line of text.split("\n")) {
    const [, commit, branch] = /^(\S+) refs\/remotes\/[^/]+\/(.+)$/.exec(line) ?? [];
    if (branch) out.set(branch, `${out.get(branch) ?? ""} ${commit}`);
  }
  return out;
}

export const within = (path, folder) => Boolean(path) && (path === folder || path.startsWith(`${folder}/`));
export const basename = (path) => String(path ?? "").split("/").filter(Boolean).pop() ?? "";

// ---- pull requests (`gh pr view --json …`, and GitHub's GraphQL)

// A web link to a pull request in one spelling, or null for anything else. People and tools write pr_url, so only what is
// rebuilt here is ever used.
export function prLink(text) {
  const m = typeof text === "string" && /^https:\/\/([a-z0-9][a-z0-9.-]*(?::\d+)?)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#]\S*)?$/i.exec(text.trim());
  return m ? `https://${m[1]}/${m[2]}/${m[3]}/pull/${m[4]}`.toLowerCase() : null;
}

export const parsePulls = (text) => pullsIn([JSON.parse(text)].flat());

// Someone else's fork can have a branch of the same name, so one from a fork only counts when the user opened it. gh gives
// every check, and GraphQL is asked for GitHub's own sum of them, which comes to the same.
export function pullsIn(rows) {
  return rows.filter((p) => prLink(p?.url) && (!p.isCrossRepository || p.viewerDidAuthor)).map((p) => ({
    key: prLink(p.url), number: p.number, url: p.url, branch: p.headRefName ?? null, draft: Boolean(p.isDraft),
    state: String(p.state ?? "open").toLowerCase(),
    checks: checksOf(p.statusCheckRollup ?? [p.commits?.nodes?.[0]?.commit?.statusCheckRollup].filter(Boolean)),
  }));
}

// An item's pull request: the one its pr_url names, else one from the branch its worktree is on. One from another branch is
// earlier work. With no worktree, or one on no branch, it is one whose branch has the item's id. An open one wins, then
// the newest. `linked` ones were looked up for a pr_url, so their branches say nothing here.
function pullOf(item, tree, pulls, ids) {
  const named = item.link ? pulls.find((p) => p.key === item.link) : null;
  if (named?.state === "open") return named;
  const ours = (branch) => (tree?.branch ? branch === tree.branch : itemIn(branch, ids) === item.id);
  const own = pulls
    .filter((p) => !p.linked && p.branch && ours(p.branch))
    .sort((a, b) => b.number - a.number);
  return own.find((p) => p.state === "open") ?? named ?? own[0] ?? null;
}

function checksOf(rollup) {
  const all = Array.isArray(rollup) ? rollup : [];
  if (!all.length) return null;
  const word = (c) => String(c.conclusion || c.state || c.status || "").toUpperCase();
  if (all.some((c) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(word(c)))) return "failed";
  return all.every((c) => ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(word(c))) ? "passed" : "running";
}

// ---- what is being worked on

const URGENCY = ["blocked", "error", "working", "done", "idle"];

// Joins items to worktrees, panes and agents. Nothing is stored: a pane belongs to an item when its live folder is in the
// item's worktree, or when its tab is named after the item (a tab opened before the worktree exists). A pull request alone
// counts only for an item in progress, so an old merge doesn't make a ready item look started. A terminal still reports
// its folder after its worktree is removed, so a closed item also keeps one whose folder path has its id.
export function joinWork({ items, worktrees, panes = [], agents = [], spaces = [], pulls = [], ahead = new Map() }) {
  const main = worktrees[0]?.path ?? null;
  const ids = items.map((i) => i.id);
  const closed = new Set(items.filter((i) => i.status === "closed").map((i) => i.id));
  const trees = new Map();
  for (const w of worktrees.slice(1)) {
    const id = itemIn(w.branch, ids) ?? itemIn(basename(w.path), ids);
    if (id && !trees.has(id)) trees.set(id, w);
  }
  const tabs = new Map(spaces.flatMap((s) => s.tabs.map((t) => [t.id, { ...t, space: s }])));
  const byPane = new Map(agents.map((a) => [a.pane, a]));
  const work = new Map();
  for (const p of panes) {
    if (!p.terminal) continue;
    const tree = worktrees.slice(1).filter((w) => within(p.cwd, w.path)).sort((a, b) => b.path.length - a.path.length)[0];
    const tab = tabs.get(p.tab);
    let id = tree
      ? [...trees].find(([, w]) => w === tree)?.[0] ?? null
      : within(p.cwd, main) && tab?.named ? itemIn(tab.name, ids) : null;
    if (!tree && !id) {
      const left = itemIn(within(p.cwd, main) ? p.cwd.slice(main.length) : p.cwd, ids);
      if (closed.has(left)) id = left;
    }
    if (!id) continue;
    const agent = byPane.get(p.pane) ?? null;
    const rank = agent ? URGENCY.indexOf(agent.status) : -1;
    const entry = { pane: p.pane, terminal: p.terminal, tab: p.tab, name: tab?.name ?? "", status: agent?.status ?? null, since: agent?.since ?? null };
    const held = work.get(id);
    const heldRank = held?.status ? URGENCY.indexOf(held.status) : -1;
    if (!held || (rank >= 0 && (heldRank < 0 || rank < heldRank))) work.set(id, entry);
  }
  const out = new Map();
  for (const item of items) {
    const id = item.id;
    const tree = trees.get(id) ?? null;
    const live = tree || work.has(id);
    if (!live && item.status !== "in_progress") continue;
    const pull = pullOf(item, tree, pulls, ids);
    if (!live && !pull) continue;
    out.set(id, {
      tree, pane: work.get(id) ?? null, ahead: tree?.branch ? ahead.get(tree.branch) ?? 0 : 0, pull,
    });
  }
  return out;
}

export const STAGES = ["worktree", "commits", "pull request", "checks"];

// One state per stage: done, run, fail or none. A merge is past them all, even once the worktree is gone.
export function stagesOf(w) {
  if (w?.pull?.state === "merged") return STAGES.map(() => "done");
  const checks = { passed: "done", failed: "fail", running: "run" }[w?.pull?.checks] ?? "none";
  return [w?.tree ? "done" : "none", w?.ahead || w?.pull ? "done" : "none", w?.pull ? "done" : "none", checks];
}

// What to say about an item in progress, most urgent first. "Blocked" is never used: an agent means a person is needed, beads
// means another item is. "Merged" never becomes "Complete": a merge doesn't prove the item is finished. Closing it does,
// whatever its agent is doing.
export function stateOf(w, closed = false) {
  if (closed) return { kind: "done", text: "Complete", since: null };
  const agent = w?.pane?.status;
  const since = w?.pane?.since ?? null;
  if (agent === "blocked") return { kind: "you", text: "Needs you", since };
  const merged = w?.pull?.state === "merged";
  if (agent === "error" && !merged) return { kind: "fail", text: "Agent failed", since };
  if (!merged && w?.pull?.checks === "failed") return { kind: "fail", text: "Checks failed", since: null };
  if (agent === "working") return { kind: "run", text: "Working", since };
  if (merged) return { kind: "done", text: "Merged", since: null };
  if (w?.pull?.checks === "passed" && !w.pull.draft) return { kind: "done", text: "Checks passed", since: null };
  if (agent === "done") return { kind: "done", text: "Finished", since };
  if (agent === "idle") return { kind: "idle", text: "Idle", since };
  if (w?.pane) return { kind: "idle", text: "Tab open, no agent", since: null };
  return { kind: "idle", text: w?.tree ? "No tab open" : "No worktree or tab", since: null };
}
const KINDS = ["you", "fail", "run", "done", "idle"];

const order = (a, b) => a.priority - b.priority || String(a.created).localeCompare(String(b.created)) || a.id.localeCompare(b.id);
const lastClosed = (a, b) => String(b.closed).localeCompare(String(a.closed)) || order(a, b);
const openOnes = (items) => new Map(items.filter((i) => i.status !== "closed").map((i) => [i.id, i]));

// Where an item stands. `ready` is bd's own answer, so its rules (gates, deferrals) are not repeated here.
const PLACES = ["progress", "ready", "waiting", "later", "closed"];
function placeOf(item, open, ready, work) {
  if (item.status === "closed") return "closed";
  if (item.status === "in_progress" || work.get(item.id)) return "progress";
  if (ready.has(item.id)) return "ready";
  return item.status === "blocked" || item.blockers.some((b) => open.has(b)) ? "waiting" : "later";
}

// The board's sections. Any item with children goes with the epics, because it is worked on in the same way.
export function sections(items, ready, work) {
  const open = openOnes(items);
  // Closed items whose tab is still open, last closed first. A worktree alone doesn't count.
  const finished = items.filter((i) => i.status === "closed" && work.get(i.id)?.pane).sort(lastClosed)
    .map((i) => ({ ...i, waits: [], work: work.get(i.id), state: stateOf(work.get(i.id), true) }));
  const parents = new Set(items.filter((i) => i.parent !== i.id).map((i) => i.parent));
  const out = { progress: [], finished, epics: [], ready: [], waiting: [], later: [] };
  for (const i of [...open.values()].sort(order)) {
    const place = placeOf(i, open, ready, work);
    const row = { ...i, waits: i.blockers.filter((b) => open.has(b)), work: work.get(i.id) ?? null };
    if (place === "progress") out.progress.push({ ...row, state: stateOf(row.work) });
    else out[i.type === "epic" || parents.has(i.id) ? "epics" : place].push(row);
  }
  out.progress.sort((a, b) => KINDS.indexOf(a.state.kind) - KINDS.indexOf(b.state.kind) || order(a, b));
  return out;
}

// What is under each epic, and under any other item with children: `children`, the direct ones, as { item, place }, and how
// many items there are at every depth, in all and in each place. Epics inside aren't counted with those: `epics` is how many
// of them are open. `done` is when there is something under it and none of that is open. `held` says what keeps the item
// itself from being started or closed, if something does.
export function families(items, ready, work) {
  const open = openOnes(items);
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = new Map();
  const of = (id) => {
    if (!out.has(id)) out.set(id, { children: [], total: 0, progress: 0, ready: 0, waiting: 0, later: 0, closed: 0, epics: 0, done: false, held: null });
    return out.get(id);
  };
  for (const item of items) {
    const epic = item.type === "epic";
    const place = placeOf(item, open, ready, work);
    if (epic) of(item.id);
    const seen = new Set([item.id]); // a loop of parents must not hang the board
    for (let p = item.parent; byId.has(p) && !seen.has(p); p = byId.get(p).parent) {
      if (seen.size === 1) of(p).children.push({ item, place });
      seen.add(p);
      if (!epic) of(p)[place]++, of(p).total++;
      else if (place !== "closed") of(p).epics++;
    }
  }
  const kind = ({ item, place }) => (place === "progress" ? KINDS.indexOf(stateOf(work.get(item.id)).kind) : 0);
  for (const [id, family] of out) {
    family.done = family.children.length > 0 && family.closed === family.total && !family.epics;
    family.held = heldBy(byId.get(id), open);
    // bd calls an epic ready whatever its items are doing, so one that nobody has started stands where its items do.
    for (const child of family.children) {
      if (child.item.type !== "epic" || child.place !== "ready") continue;
      child.place = PLACES.slice(0, 3).find((p) => out.get(child.item.id)[p]) ?? "later";
    }
    family.children.sort((a, b) => PLACES.indexOf(a.place) - PLACES.indexOf(b.place) || kind(a) - kind(b)
      || (a.place === "closed" ? lastClosed : order)(a.item, b.item));
  }
  return out;
}

// What an item waits on, given the open ones among its blockers. bd can also call one blocked for reasons of its own.
export const waitsOn = (waits) => (waits.length === 1 ? waits[0] : waits.length ? `${waits.length} items` : "something else");

function heldBy(item, open) {
  if (item.status === "closed") return null;
  const waits = item.blockers.filter((b) => open.has(b));
  if (waits.length || item.status === "blocked") return `waiting on ${waitsOn(waits)}`;
  return ["open", "in_progress"].includes(item.status) ? null : item.status.replaceAll("_", " ");
}

// How far what is under an item has come, in words. bd doesn't close an item that waits on another.
export function progressWords(item, family) {
  if (family.done) return item.status === "closed" ? "all done" : `all done, ${family.held ?? "ready to close"}`;
  const counts = [["progress", "in progress"], ["ready", "ready"], ["waiting", "waiting"], ["later", "later"]]
    .filter(([place]) => family[place]).map(([place, word]) => `${family[place]} ${word}`);
  if (counts.length) return counts.join(" · ");
  if (family.epics) return `${family.epics} ${family.epics === 1 ? "epic" : "epics"} still open`;
  return item.status === "closed" ? "no items" : "no items yet";
}

export const FIRST = 12; // rows a section shows before "Show more"

// Whether an item's id or title contains what was typed, ignoring case. Typing nothing matches everything.
export function matches(item, filter) {
  const text = filter.trim().toLowerCase();
  return item.id.toLowerCase().includes(text) || item.title.toLowerCase().includes(text);
}

// What the list draws, top to bottom: each section's heading, the rows it shows, then "Show more" if it has more.
// A filter shows every match, so there is nothing more to show.
// The arrow keys and scrolling use this too, so they can't reach a row that isn't drawn.
export function listEntries(sections, expanded, filter = "") {
  return ["progress", "finished", "epics", "ready", "waiting", "later"].flatMap((key) => {
    const rows = sections[key].filter((i) => matches(i, filter));
    if (!rows.length) return [];
    if (filter.trim()) return [{ kind: "heading", key, count: rows.length }, ...rows.map((item) => ({ kind: "row", key, item }))];
    const all = expanded.has(key);
    return [{ kind: "heading", key, count: rows.length }, ...(all ? rows : rows.slice(0, FIRST)).map((item) => ({ kind: "row", key, item })),
      ...(rows.length > FIRST ? [{ kind: "more", key, all, hidden: rows.length - FIRST }] : [])];
  });
}

// Items created and closed, as running totals per day, for the last `days` days with any history.
export function burnup(items, now, days = 30) {
  const day = (iso) => Math.floor(Date.parse(iso) / 86400000);
  const last = Math.floor(now / 86400000);
  const created = items.map((i) => day(i.created)).filter(Number.isFinite);
  if (!created.length) return [];
  const closed = items.filter((i) => i.status === "closed").map((i) => day(i.closed)).filter(Number.isFinite);
  const first = Math.max(Math.min(...created), last - days + 1);
  return Array.from({ length: Math.max(1, last - first + 1) }, (_, n) => ({
    day: first + n,
    created: created.filter((d) => d <= first + n).length,
    closed: closed.filter((d) => d <= first + n).length,
  }));
}

// ---- the map

// Columns are steps away from being able to start; lanes are epics (a box that folds) or groups of linked items.
// Units are cells; the view turns them into pixels.
export function layoutMap(items, folded = new Set()) {
  const open = new Map(items.filter((i) => i.status !== "closed").map((i) => [i.id, i]));
  const isEpic = (id) => open.get(id)?.type === "epic";
  const epicOf = (id) => {
    let top = null;
    const seen = new Set();
    for (let p = open.get(id)?.parent; p && open.has(p) && !seen.has(p); p = open.get(p).parent) {
      seen.add(p);
      if (isEpic(p)) top = p;
    }
    return top;
  };
  const lanesOf = new Map();
  for (const id of open.keys()) {
    const e = epicOf(id);
    if (e) lanesOf.set(e, [...(lanesOf.get(e) ?? []), id]);
  }
  const edges = [];
  for (const i of open.values()) for (const b of i.blockers) if (open.has(b) && b !== i.id) edges.push([b, i.id]);

  // Steps to go. A folded epic counts as one item, so its links still run left to right.
  const inside = (id) => (folded.has(id) && lanesOf.has(id) ? id : folded.has(epicOf(id)) ? epicOf(id) : id);
  const depths = new Map();
  const depth = (of, path = new Set()) => {
    const id = inside(of);
    if (depths.has(id)) return depths.get(id);
    if (path.has(id)) return 0; // a loop in the data must not hang the board
    path.add(id);
    const kids = lanesOf.get(id) ?? [];
    const whole = folded.has(id) ? [id, ...kids] : [id];
    const before = whole.flatMap((i) => open.get(i).blockers).filter((x) => open.has(x) && inside(x) !== id);
    const d = Math.max(0, ...(folded.has(id) ? [] : kids.map((k) => depth(k, path))), ...before.map((x) => depth(x, path) + 1));
    path.delete(id);
    depths.set(id, d);
    return d;
  };
  for (const id of open.keys()) depth(id);

  // Items in no epic: one lane per group of linked items, biggest first.
  const linked = new Map();
  const loose = (id) => !epicOf(id) && !lanesOf.has(id);
  for (const [a, b] of edges) {
    linked.set(a, [...(linked.get(a) ?? []), b]);
    linked.set(b, [...(linked.get(b) ?? []), a]);
  }
  const groups = [];
  const seen = new Set();
  for (const id of open.keys()) {
    if (!loose(id) || !linked.has(id) || seen.has(id)) continue;
    const group = [];
    const todo = [id];
    seen.add(id);
    while (todo.length) {
      const n = todo.pop();
      group.push(n);
      for (const m of linked.get(n) ?? []) if (loose(m) && !seen.has(m)) seen.add(m), todo.push(m);
    }
    groups.push(group);
  }
  groups.sort((a, b) => b.length - a.length);

  const rank = (id) => open.get(id).priority;
  const epics = [...lanesOf].sort(([a], [b]) => Math.min(...lanesOf.get(a).map((i) => depth(i))) - Math.min(...lanesOf.get(b).map((i) => depth(i))) || rank(a) - rank(b));
  const nodes = new Map();
  const lanes = [];
  let top = 0;
  const place = (ids, epic) => {
    const start = top;
    const cols = new Map();
    for (const id of ids.filter((i) => !lanesOf.has(i))) cols.set(depth(id), [...(cols.get(depth(id)) ?? []), id]);
    const keys = [...cols.keys()].sort((a, b) => a - b);
    const height = Math.max(1, ...keys.map((k) => cols.get(k).length));
    const head = epic ? 0.55 : 0; // room for the epic's name
    for (const k of keys) {
      const at = (id) => {
        const ys = open.get(id).blockers.filter((b) => nodes.has(b)).map((b) => nodes.get(b).y);
        return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Infinity;
      };
      const col = cols.get(k).map((id) => [id, at(id)]);
      col.sort((a, b) => (a[1] === b[1] ? 0 : a[1] - b[1]) || rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
      col.forEach(([id], n) => nodes.set(id, { id, x: k, y: start + head + (height - col.length) / 2 + n }));
    }
    if (epic) lanes.push({ id: epic, x: keys[0] ?? depth(epic), w: keys.length ? keys[keys.length - 1] - keys[0] + 1 : 1, y: start, h: head + height, folded: false });
    top = start + head + height + 0.5;
  };
  for (const [epic, ids] of epics) {
    if (!folded.has(epic)) {
      place(ids, epic);
      continue;
    }
    lanes.push({ id: epic, x: depth(epic), w: 1, y: top, h: 1, folded: true });
    top += 1.5;
  }
  for (const g of groups) place(g, null);

  // An end inside a folded epic, or an epic itself, is the epic's box.
  const end = (id) => (nodes.has(id) ? id : lanesOf.has(id) ? id : epicOf(id));
  const drawn = new Map();
  for (const [a, b] of edges) {
    const [from, to] = [end(a), end(b)];
    if (from && to && from !== to) drawn.set(`${from} ${to}`, { from, to });
  }
  const shown = new Set([...nodes.keys(), ...[...lanesOf].flat(2)]);
  return {
    nodes: [...nodes.values()], lanes, edges: [...drawn.values()], height: top, columns: 1 + Math.max(0, ...[...nodes.values()].map((n) => n.x), ...lanes.map((l) => l.x)),
    rest: [...open.keys()].filter((id) => !shown.has(id)).length,
  };
}

// Everything that leads to an item and everything it leads to.
export function trace(edges, id) {
  const out = new Set([id]);
  const walk = (from, to) => {
    const todo = [id];
    const seen = new Set(todo);
    while (todo.length) {
      const n = todo.pop();
      for (const e of edges) if (e[from] === n && !seen.has(e[to])) seen.add(e[to]), out.add(e[to]), todo.push(e[to]);
    }
  };
  walk("to", "from");
  walk("from", "to");
  return out;
}

// ---- build

// Splits a command the way people expect ("a 'b c'"), with no shell involved.
export function splitCommand(text) {
  const out = [];
  let word = null;
  let quote = null;
  for (const c of String(text)) {
    if (quote) {
      if (c === quote) quote = null;
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      word ??= "";
    } else if (/\s/.test(c)) {
      if (word !== null) out.push(word);
      word = null;
    } else word = (word ?? "") + c;
  }
  if (word !== null) out.push(word);
  return out;
}

export function buildPlan(item, settings, folder) {
  const prompt = settings.prompt.replaceAll("{id}", item.id).replaceAll("{title}", () => item.title);
  const argv = [...splitCommand(settings.command), prompt];
  const quote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);
  const command = argv.map(quote).join(" ");
  return { name: `${item.id} ${item.title}`.slice(0, 60).trim(), folder, argv, prompt, command, line: `cd ${quote(folder)} && ${command}` };
}

// ---- words

export function ago(since, now) {
  if (!since) return "";
  const m = Math.max(0, Math.floor((now - since) / 60000));
  if (m < 1) return "now";
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// A day number from burnup.
export function dayName(day) {
  const d = new Date(day * 86400000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

// An item's long text, field by field, as bd show orders it.
export function fields(d) {
  const all = [["Description", d?.description], ["Design", d?.design], ["Acceptance criteria", d?.acceptance_criteria], ["Notes", d?.notes]];
  return all.filter(([, text]) => typeof text === "string" && text.trim()).map(([title, text]) => ({ title, text: text.trim() }));
}

// Why bd failed, for a person.
export function bdProblem(stderr) {
  const s = String(stderr ?? "").trim();
  if (/no beads database/i.test(s)) return { kind: "no-beads", text: "No beads database here. Run `bd init` in the project to start one." };
  if (/unknown flag/i.test(s)) return { kind: "old-bd", text: "This version of bd is too old for the board. Update bd and try again." };
  // Since 1.4 bd refuses even to read what an older one made, until someone agrees to migrate it. Its own words leave out that
  // there is no way back. Over a list only the first line's worth is seen, so the warning is there, before the command.
  const [, has, wants] = /database is at (v\d+), binary expects (v\d+)/i.exec(s) ?? [];
  if (has) {
    return { kind: "unmigrated", text: "bd needs this backlog migrated. That can't be undone, so back up `.beads` before running `bd migrate schema`. "
      + `Older versions of bd can't use it afterwards. Its database is at ${has}, and this bd expects ${wants}.` };
  }
  return { kind: "error", text: s.split("\n")[0] || "bd failed without saying why." };
}
