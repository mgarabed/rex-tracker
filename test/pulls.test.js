import { test } from "node:test";
import assert from "node:assert/strict";
import { joinWork, sections } from "../src/model.js";
import { Pulls } from "../src/pulls.js";

const url = (n, repo = "r") => `https://github.com/o/${repo}/pull/${n}`;
const pr = (number, headRefName, state = "OPEN", repo) => ({ number, headRefName, state, isDraft: false, url: url(number, repo) });

// A board with a pretend GitHub. `hub` is what it answers (null: gh fails); `read` returns the calls that were made.
function board(...items) {
  const hub = { open: [], merged: [], view: {} };
  const calls = [];
  let now = 1e9;
  const pulls = new Pulls(async (args) => {
    const kind = args[1] === "view" ? "view" : args.includes("merged") ? "merged" : "open";
    calls.push(kind === "view" ? `view ${args[2]}` : kind);
    assert.equal(args.at(-1).includes("statusCheckRollup"), kind !== "merged");
    const answer = kind === "view" ? hub.view[args[2]] : hub[kind];
    return answer ? JSON.stringify(answer) : null;
  }, () => now);
  const all = items.map((i) => ({ title: "", priority: 2, labels: [], blockers: [], status: "in_progress", link: null, ...i }));
  const rows = () => sections(all, new Set(), joinWork({ items: all, worktrees: [{ path: "/r", branch: "main" }], pulls: pulls.all })).progress;
  const read = async (seconds = 0) => {
    now += seconds * 1000;
    calls.length = 0;
    await pulls.read(rows);
    return [...calls];
  };
  return { hub, read, says: () => rows()[0].state.text, pull: () => rows()[0].work?.pull };
}

test("nothing in progress: GitHub isn't asked", async () => {
  assert.deepEqual(await board({ id: "app-1", status: "open" }).read(), []);
});

test("no worktree: a merged one is found, remembered and not looked up again", async () => {
  const b = board({ id: "app-1" });
  b.hub.merged = [pr(3, "app-1-x", "MERGED")];
  assert.deepEqual(await b.read(), ["open", "merged"]);
  assert.equal(b.says(), "Merged");
  b.hub.merged = [];
  assert.deepEqual(await b.read(10), []);
  assert.deepEqual(await b.read(600), ["open"]);
  assert.equal(b.pull().url, url(3));
});

test("no pull request yet: open ones every minute, merged ones every five", async () => {
  const b = board({ id: "app-1" });
  assert.deepEqual(await b.read(), ["open", "merged"]);
  assert.deepEqual(await b.read(59), []);
  assert.deepEqual(await b.read(1), ["open"]);
  assert.deepEqual(await b.read(239), ["open"]);
  assert.deepEqual(await b.read(1), ["merged"]);
});

test("a known one that leaves the open list is looked for straight away", async () => {
  const b = board({ id: "app-1" }, { id: "app-2" });
  b.hub.open = [pr(3, "app-1-x")];
  await b.read();
  b.hub.open = null;
  assert.deepEqual(await b.read(60), ["open"], "a failed call doesn't mean it left");
  assert.equal(b.pull().number, 3);
  b.hub.open = [];
  b.hub.merged = null;
  assert.deepEqual(await b.read(60), ["open", "merged"]);
  b.hub.merged = [pr(3, "app-1-x", "MERGED")];
  assert.deepEqual(await b.read(60), ["open", "merged"], "asked again after a failure");
  assert.equal(b.says(), "Merged");
  assert.deepEqual(await b.read(60), ["open"]);
});

test("closed without merging isn't merged", async () => {
  const b = board({ id: "app-1", link: url(3) });
  b.hub.open = [pr(3, "app-1-x")];
  await b.read();
  b.hub.open = [];
  b.hub.view[url(3)] = pr(3, "app-1-x", "CLOSED");
  assert.deepEqual(await b.read(60), ["open", "merged", `view ${url(3)}`]);
  assert.equal(b.pull(), undefined);
  assert.equal(b.says(), "No worktree or tab");
  assert.deepEqual(await b.read(10), []);
});

test("pr_url outside the lists is looked up alone, and a merge only once", async () => {
  const far = url(8, "other");
  const b = board({ id: "app-1", link: far });
  b.hub.view[far] = pr(8, "any", "OPEN", "other");
  assert.deepEqual(await b.read(), ["open", "merged", `view ${far}`]);
  assert.equal(b.pull().number, 8);
  assert.deepEqual(await b.read(30), []);
  b.hub.view[far] = pr(8, "any", "MERGED", "other");
  assert.deepEqual(await b.read(30), ["open", `view ${far}`]);
  assert.equal(b.says(), "Merged");
  assert.deepEqual(await b.read(6000), ["open"]);
});

test("pr_url in a list needs no lookup; one that can't be read waits five minutes", async () => {
  const b = board({ id: "app-1", link: url(3) });
  b.hub.open = [pr(3, "odd")];
  assert.deepEqual(await b.read(), ["open"]);
  const c = board({ id: "app-1", link: url(4) });
  assert.deepEqual(await c.read(), ["open", "merged", `view ${url(4)}`]);
  assert.deepEqual(await c.read(299), ["open"]);
  assert.deepEqual(await c.read(1), ["merged", `view ${url(4)}`]);
});

test("pr_url on an unknown site is never asked for; the project's own site is", async () => {
  for (const host of ["evil.example", "github.com.evil.example", "github.com:8443", "x.ghe.com"]) {
    const b = board({ id: "app-1", link: `https://${host}/o/r/pull/9` });
    assert.deepEqual(await b.read(), ["open", "merged"], host);
  }
  const own = (n) => `https://git.example/o/r/pull/${n}`;
  const b = board({ id: "app-1", link: own(9) });
  b.hub.merged = [{ ...pr(3, "other", "MERGED"), url: own(3) }];
  b.hub.view[own(9)] = { ...pr(9, "any", "MERGED"), url: own(9) };
  assert.deepEqual(await b.read(), ["open", "merged", `view ${own(9)}`]);
  assert.equal(b.says(), "Merged");
});
