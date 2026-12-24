import { test } from "node:test";
import assert from "node:assert/strict";
import { joinWork, sections } from "../src/model.js";
import { Pulls } from "../src/pulls.js";

const MINUTE = 60;
const url = (n, repo = "r") => `https://github.com/o/${repo}/pull/${n}`;
// `checks` is GitHub's own sum of them.
const pr = (number, headRefName, state = "OPEN", checks = null, over = {}) => ({
  number, headRefName, state, isDraft: false, isCrossRepository: false, viewerDidAuthor: false, url: url(number),
  commits: { nodes: [{ commit: { statusCheckRollup: checks && { state: checks } } }] }, ...over,
});

// A board with a pretend GitHub, which has the pull requests in `hub.pulls` (null: gh fails) and answers `gh pr view` from
// `hub.view`. An item's `branch` is its worktree's. `read` returns what was asked for.
function board(...items) {
  const hub = { pulls: [], view: {}, site: "github.com", refs: {} };
  const calls = [];
  let now = 1e9;
  const newest = (states, branch) => ({ nodes: hub.pulls.filter((p) => states.includes(p.state) && (!branch || p.headRefName === branch)).sort((a, b) => b.number - a.number).slice(0, branch ? 10 : 100) });
  const gh = async (args) => {
    if (args[0] === "repo") return hub.site && JSON.stringify({ url: `https://${hub.site}/o/r` });
    if (args[0] === "pr") {
      calls.push(`view ${args[2]}`);
      return hub.view[args[2]] ? JSON.stringify(hub.view[args[2]]) : null;
    }
    assert.deepEqual(args.slice(0, 4), ["api", "graphql", "--hostname", hub.site]);
    const values = Object.fromEntries(args.slice(4).filter((a) => a !== "-f").map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
    assert.deepEqual([values.owner, values.name], ["o", "r"]);
    const list = values.b0 === undefined;
    assert.equal(values.query.includes("statusCheckRollup"), !list, "a list has no checks");
    const branches = Object.entries(values).filter(([k]) => /^b\d+$/.test(k));
    calls.push(list ? "list" : branches.map(([, b]) => b).join(" "));
    if (!hub.pulls) return null;
    const repository = list ? { open: newest(["OPEN"]), merged: newest(["MERGED"]) } : Object.fromEntries(branches.map(([k, b]) => [k, newest(["OPEN", "MERGED"], b)]));
    return JSON.stringify({ data: { repository } });
  };
  const pulls = new Pulls(gh, async (names) => hub.refs && new Map(names.filter((n) => hub.refs[n]).map((n) => [n, hub.refs[n]])), () => now);
  const all = items.map((i) => ({ title: "", priority: 2, labels: [], blockers: [], status: "in_progress", link: null, ...i }));
  const rows = () => {
    const worktrees = [{ path: "/r", branch: "main" }, ...all.filter((i) => i.branch).map((i) => ({ path: `/w/${i.id}`, branch: i.branch }))];
    return sections(all, new Set(), joinWork({ items: all, worktrees, pulls: pulls.all })).progress;
  };
  const read = async (seconds = 0) => {
    now += seconds * 1000;
    calls.length = 0;
    await pulls.read(rows);
    return [...calls];
  };
  // How many seconds pass until something is asked, looking every ten as the board does.
  const quiet = async (most = 7200) => {
    for (let s = 10; s <= most; s += 10) if ((await read(10)).length) return s;
    return Infinity;
  };
  const row = (id = all[0].id) => rows().find((i) => i.id === id);
  const [back, renew] = ["back", "renew"].map((name) => () => (now++, pulls[name]()));
  return { hub, back, renew, read, quiet, items: all, says: (id) => row(id).state.text, pull: (id) => row(id).work?.pull };
}

test("nothing in progress: GitHub isn't asked, whatever else happens", async () => {
  const b = board({ id: "app-1", status: "open" }, { id: "app-2", status: "closed", branch: "app-2-x" });
  b.hub.refs["app-2-x"] = "c1";
  b.back();
  b.renew();
  assert.deepEqual(await b.read(1), []);
  assert.equal(await b.quiet(), Infinity);
});

test("worktrees: one request for all their branches, however many newer pull requests there are", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" }, { id: "app-2", branch: "renamed" }, { id: "app-3", branch: "app-3-x" });
  b.hub.pulls = [pr(1, "app-1-x", "OPEN", "FAILURE"), pr(2, "renamed", "MERGED"), ...Array.from({ length: 300 }, (_, n) => pr(n + 10, `other-${n}`))];
  assert.deepEqual((await b.read()).map((c) => c.split(" ").sort()), [["app-1-x", "app-3-x", "renamed"]]);
  assert.deepEqual([b.says("app-1"), b.says("app-2"), b.pull("app-3")], ["Checks failed", "Merged", null]);
});

test("a branch: every minute while checks run, every five when they have finished, and rarely once merged", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  for (const [state, checks, seconds, says] of [
    ["OPEN", "PENDING", MINUTE], ["OPEN", "EXPECTED", MINUTE], ["OPEN", "SUCCESS", 5 * MINUTE, "Checks passed"], ["OPEN", "ERROR", 5 * MINUTE, "Checks failed"],
    ["OPEN", null, 5 * MINUTE], ["MERGED", "SUCCESS", 15 * MINUTE, "Merged"],
  ]) {
    b.hub.pulls = [pr(3, "app-1-x", state, checks)];
    b.renew();
    await b.read(1);
    if (says) assert.equal(b.says(), says);
    assert.equal(await b.quiet(), seconds, `${state} ${checks}`);
  }
});

test("a branch that isn't pushed: rarely. One pushed from another machine is still found", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  assert.deepEqual(await b.read(), ["app-1-x"]);
  b.hub.pulls = [pr(3, "app-1-x")];
  b.back();
  assert.equal(await b.quiet(), 15 * MINUTE);
  assert.equal(b.pull().number, 3);
});

test("a push: asked at once, and every minute for a while, as the pull request and its checks come later", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  await b.read();
  b.hub.refs["app-1-x"] = "c1";
  assert.deepEqual(await b.read(10), ["app-1-x"]);
  b.hub.pulls = [pr(3, "app-1-x")];
  assert.equal(await b.quiet(), MINUTE);
  assert.equal(b.pull().number, 3);
  for (let n = 0; n < 8; n++) assert.equal(await b.quiet(), MINUTE);
  assert.equal(await b.quiet(), 5 * MINUTE);
  b.hub.refs = null;
  assert.deepEqual(await b.read(10), [], "git failing isn't a push");
  b.hub.refs = { "app-1-x": "c2" };
  assert.deepEqual(await b.read(10), ["app-1-x"]);
});

test("a remote branch that goes away is asked about once: it was probably merged", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  b.hub.refs["app-1-x"] = "c1";
  b.hub.pulls = [pr(3, "app-1-x", "OPEN", "SUCCESS")];
  await b.read();
  b.hub.refs = {};
  b.hub.pulls = [pr(3, "app-1-x", "MERGED")];
  assert.deepEqual(await b.read(10), ["app-1-x"]);
  assert.equal(b.says(), "Merged");
  assert.equal(await b.quiet(), 15 * MINUTE);
});

test("coming back: what is open is asked about again, but not twice in a minute. r asks at once", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  b.hub.pulls = [pr(3, "app-1-x", "OPEN", "SUCCESS")];
  await b.read();
  assert.deepEqual(await b.read(90), []);
  b.back();
  assert.deepEqual(await b.read(), ["app-1-x"]);
  await b.read(10);
  b.back();
  assert.equal(await b.quiet(), 50);
  assert.equal(await b.quiet(), 5 * MINUTE);
  await b.read(1);
  b.renew();
  assert.deepEqual(await b.read(), ["app-1-x"]);
  assert.deepEqual(await b.read(1), []);
});

test("someone else's fork with a branch of the same name doesn't count; the user's own does", async () => {
  for (const mine of [false, true]) {
    const b = board({ id: "app-1", branch: "app-1-x" }, { id: "app-2" });
    b.hub.pulls = [3, 4].map((n) => pr(n, `app-${n - 2}-x`, "OPEN", null, { isCrossRepository: true, viewerDidAuthor: mine }));
    await b.read();
    assert.deepEqual([b.pull("app-1")?.number, b.pull("app-2")?.number], mine ? [3, 4] : [undefined, undefined]);
  }
});

test("no worktree: a list finds the branch by the item's id, and then only that is asked about", async () => {
  const b = board({ id: "app-1" });
  assert.deepEqual(await b.read(), ["list"]);
  b.hub.pulls = [pr(3, "me/app-1-x", "OPEN", "PENDING")];
  assert.equal(await b.quiet(), 5 * MINUTE);
  assert.equal(b.pull().checks, "running");
  assert.deepEqual(await b.read(60), ["me/app-1-x"]);
  b.hub.pulls = [pr(3, "me/app-1-x", "MERGED")];
  assert.deepEqual(await b.read(60), ["me/app-1-x"]);
  assert.equal(b.says(), "Merged");
  assert.deepEqual(await b.read(600), []);
  assert.deepEqual(await b.read(300), ["list", "me/app-1-x"], "there may be another by now");
});

test("a merge is still known once the worktree is gone", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  b.hub.pulls = [pr(3, "app-1-x", "MERGED"), ...Array.from({ length: 200 }, (_, n) => pr(n + 10, `other-${n}`, "MERGED"))];
  await b.read();
  delete b.items[0].branch;
  await b.read(10);
  assert.equal(b.says(), "Merged");
});

test("closed without merging isn't merged, and the list's older answer doesn't bring it back", async () => {
  const b = board({ id: "app-1" });
  b.hub.pulls = [pr(3, "app-1-x", "OPEN", "PENDING")];
  await b.read();
  assert.equal(b.pull().number, 3);
  b.hub.pulls = [pr(3, "app-1-x", "CLOSED")];
  assert.deepEqual(await b.read(60), ["app-1-x"]);
  assert.equal(b.pull(), undefined);
  assert.equal(b.says(), "No worktree or tab");
});

test("gh failing: what is known stays, and it is tried again after five minutes or on coming back", async () => {
  const b = board({ id: "app-1", branch: "app-1-x" });
  b.hub.pulls = null;
  assert.deepEqual(await b.read(), ["app-1-x"]);
  assert.equal(await b.quiet(), 5 * MINUTE);
  b.hub.pulls = [pr(3, "app-1-x", "OPEN", "SUCCESS")];
  b.back();
  assert.equal(await b.quiet(), MINUTE);
  b.hub.pulls = null;
  assert.equal(await b.quiet(), 5 * MINUTE);
  assert.equal(b.pull().number, 3);
  b.hub.site = null; // no GitHub remote
  assert.equal(await b.quiet(), Infinity);
  assert.equal(b.pull().number, 3);
});

test("an answer nobody expected is no answer, and doesn't stop the board", async () => {
  for (const text of ["", "null", "[]", "{}", '{"data":{"repository":null}}', '{"data":{"repository":{"b0":null}}}', '{"url":"nonsense"}']) {
    const pulls = new Pulls(async (args) => (args[0] === "repo" && !text.includes("url") ? '{"url":"https://github.com/o/r"}' : text), undefined, () => 1e9);
    await pulls.read(() => [{ id: "app-1", link: url(3), work: { tree: { branch: "app-1-x" } } }, { id: "app-2" }]);
    assert.deepEqual(pulls.all, [], text);
  }
});

test("pr_url in another repository is looked up alone, by the same clock, and a merge only once", async () => {
  const far = url(8, "other");
  const b = board({ id: "app-1", link: far, branch: "app-1-x" });
  const view = (state, conclusion) => (b.hub.view[far] = { number: 8, headRefName: "any", state, url: far, statusCheckRollup: [{ status: conclusion ? "COMPLETED" : "IN_PROGRESS", conclusion }] });
  view("OPEN", "");
  assert.deepEqual(await b.read(), ["app-1-x", `view ${far}`]);
  assert.equal(b.pull().number, 8);
  assert.deepEqual(await b.read(59), []);
  view("OPEN", "SUCCESS");
  assert.deepEqual(await b.read(1), [`view ${far}`]);
  assert.deepEqual(await b.read(299), []);
  view("MERGED", "SUCCESS");
  assert.deepEqual(await b.read(1), [`view ${far}`]);
  assert.equal(b.says(), "Merged");
  b.renew();
  assert.deepEqual(await b.read(6000), ["app-1-x"]);
});

test("pr_url to one of the project's own: its branch is asked about, with no lookup, even beside a worktree", async () => {
  const b = board({ id: "app-1", link: url(3), branch: "app-1-next" }, { id: "app-2" });
  b.hub.pulls = [pr(3, "odd", "OPEN", "FAILURE")];
  assert.deepEqual(await b.read(), ["list", "app-1-next odd"]);
  assert.equal(b.says("app-1"), "Checks failed");
});

test("pr_url that can't be read, or was closed, waits five minutes", async () => {
  const b = board({ id: "app-1", link: url(4), branch: "app-1-x" });
  assert.deepEqual(await b.read(), ["app-1-x", `view ${url(4)}`]);
  assert.deepEqual(await b.read(299), []);
  b.hub.view[url(4)] = { ...pr(4, "any", "CLOSED") };
  assert.deepEqual(await b.read(1), [`view ${url(4)}`]);
  assert.equal(b.pull(), null);
  assert.deepEqual(await b.read(299), []);
});

test("pr_url on an unknown site is never asked for; the project's own site is", async () => {
  for (const host of ["evil.example", "github.com.evil.example", "github.com:8443", "x.ghe.com"]) {
    const b = board({ id: "app-1", link: `https://${host}/o/r/pull/9` });
    assert.deepEqual(await b.read(), ["list"], host);
    b.renew();
    assert.deepEqual(await b.read(1), ["list"], host);
  }
  const own = "https://git.example/o/r/pull/9";
  const b = board({ id: "app-1", link: own });
  b.hub.site = "git.example";
  b.hub.view[own] = pr(9, "any", "MERGED", null, { url: own });
  assert.deepEqual(await b.read(), ["list", `view ${own}`]);
  assert.equal(b.says(), "Merged");
});
