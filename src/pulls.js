// When to ask GitHub, what for, and what is remembered between times. `gh`, git and the clock are passed in, so
// test/pulls.test.js runs it in Node.
import { parsePulls, pullsIn } from "./model.js";

const RUNNING_MS = 60000; // checks are running, or a push may have started some
const OPEN_MS = 300000; // only something done elsewhere can change it
const REST_MS = 900000; // nothing is expected: git shows no push, or it is merged
const PUSHED_MS = 600000; // how long after a push its pull request or checks may still be on their way

const FIELDS = "number url headRefName isDraft state isCrossRepository viewerDidAuthor";
const CHECKS = "commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }"; // as gh does it, for older Enterprise servers
const NEWEST = "orderBy: { field: CREATED_AT, direction: DESC }";
const LIST = `open: pullRequests(states: OPEN, first: 100, ${NEWEST}) { nodes { ${FIELDS} } }
  merged: pullRequests(states: MERGED, first: 100, ${NEWEST}) { nodes { ${FIELDS} } }`;

export class Pulls {
  // `gh` takes arguments and resolves to its output, or to null when it fails. `pushed` takes branches and resolves to what
  // git knows of them on its remotes: branch -> anything that changes with a push, or null when git fails.
  constructor(gh, pushed = async () => new Map(), now = Date.now) {
    Object.assign(this, { gh, pushed, now });
    this.repo = null; // { host, owner, name }
    this.branches = new Map(); // branch -> { pulls, at, ref, pushedAt }: `pulls` is null until GitHub has answered
    this.list = []; // the repository's newest, for items whose branch isn't known. Without checks.
    this.listAt = -Infinity;
    this.linked = new Map(); // link -> { pull, at }: looked up one by one
    this.backAt = this.renewedAt = -Infinity;
    this.busy = false;
  }

  // The user came back to the board: what is open is asked about again, unless that was less than a minute ago.
  back() {
    this.backAt = this.now();
  }
  // The user wants everything read again.
  renew() {
    this.renewedAt = this.now();
  }
  old(at, wait) {
    if (at < this.renewedAt) return true;
    return this.now() - at >= (wait === OPEN_MS && at < this.backAt ? RUNNING_MS : wait);
  }

  // The project's own. What a branch was asked for is newer than the list.
  get own() {
    return [...this.list.filter((p) => !this.branches.get(p.branch)?.pulls), ...[...this.branches.values()].flatMap((b) => b.pulls ?? [])];
  }

  // Every open or merged pull request known, once each. One closed without merging is neither.
  get all() {
    const out = new Map();
    for (const [link, { pull }] of this.linked) if (pull && pull.state !== "closed") out.set(link, { ...pull, key: link, linked: true });
    for (const p of this.own) out.set(p.key, p);
    return [...out.values()];
  }

  // `progress` joins the items in progress with what is known so far. It is called again after each answer.
  async read(progress) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!progress().length) return;
      await this.readList(progress());
      await this.readBranches(progress());
      await this.readLinks(progress().map((i) => i.link));
    } finally {
      this.busy = false;
    }
  }

  // An answer that isn't what was expected counts as none.
  async ask(args, parse) {
    try {
      const text = await this.gh(args);
      return text == null ? null : parse(text);
    } catch (_e) {
      return null;
    }
  }

  // Asks for fields of the project's repository. gh says which one that is, as it does for its own commands.
  async query(fields, values, parse) {
    this.repo ??= await this.ask(["repo", "view", "--json", "url"], (text) => {
      const [, host, owner, name] = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(JSON.parse(text).url);
      return { host, owner, name };
    });
    if (!this.repo) return null;
    const { host, ...repo } = this.repo;
    const all = { ...repo, ...values };
    const query = `query(${Object.keys(all).map((k) => `$${k}: String!`).join(", ")}) { repository(owner: $owner, name: $name) { ${fields} } }`;
    const args = ["api", "graphql", "--hostname", host, "-f", `query=${query}`, ...Object.entries(all).flatMap(([k, v]) => ["-f", `${k}=${v}`])];
    const found = await this.ask(args, (text) => parse(JSON.parse(text).data.repository));
    if (!found) this.repo = null; // it may have moved
    return found;
  }

  // An item without a worktree on a branch is found by its id in a pull request's branch, so that takes a list.
  async readList(items) {
    const missing = items.filter((i) => !i.work?.tree?.branch && i.work?.pull?.state !== "open");
    if (!missing.length || !this.old(this.listAt, missing.some((i) => !i.work?.pull) ? OPEN_MS : REST_MS)) return;
    this.listAt = this.now();
    this.list = (await this.query(LIST, {}, (r) => pullsIn([...r.open.nodes, ...r.merged.nodes]))) ?? this.list;
  }

  // Every branch of the items in one request, as soon as one of them is due.
  async readBranches(items) {
    const { own } = this;
    const named = (i) => i.work?.tree?.branch ?? (i.work?.pull?.linked ? null : i.work?.pull?.branch);
    const names = [...new Set(items.flatMap((i) => [named(i), i.link && own.find((p) => p.key === i.link)?.branch]).filter(Boolean))];
    if (!names.length) return;
    const refs = await this.pushed(names);
    const held = names.map((name) => {
      const ref = refs ? refs.get(name) ?? null : this.branches.get(name)?.ref ?? null;
      const b = this.branches.get(name) ?? { pulls: null, at: -Infinity, ref, pushedAt: -Infinity };
      if (ref !== b.ref) Object.assign(b, { ref, at: -Infinity, pushedAt: ref ? this.now() : -Infinity });
      this.branches.set(name, b);
      return b;
    });
    if (!held.some((b) => this.old(b.at, this.wait(b)))) return;
    const at = this.now();
    const fields = names.map((_, n) => `b${n}: pullRequests(headRefName: $b${n}, states: [OPEN, MERGED], first: 10, ${NEWEST}) { nodes { ${FIELDS} ${CHECKS} } }`);
    const values = Object.fromEntries(names.map((name, n) => [`b${n}`, name]));
    const found = await this.query(fields.join("\n"), values, (r) => names.map((_, n) => pullsIn(r[`b${n}`].nodes)));
    held.forEach((b, n) => Object.assign(b, { at, pulls: found ? found[n] : b.pulls }));
  }

  // How long an answer about a branch is good for. A push can come from another machine, so it is never for ever.
  wait({ pulls, ref, pushedAt }) {
    const open = pulls?.find((p) => p.state === "open");
    if (open?.checks === "running" || this.now() - pushedAt < PUSHED_MS) return RUNNING_MS;
    return !pulls || open || (ref && !pulls.length) ? OPEN_MS : REST_MS;
  }

  // Links that aren't among the project's own: another repository, or a pull request nobody's branch leads to. Anyone who
  // can edit an item writes the link, and gh sends an Enterprise token to any site it doesn't know. So only GitHub itself, or
  // the site the project is on.
  async readLinks(links) {
    const own = new Set(this.own.map((p) => p.key));
    const known = new Set(["github.com", this.repo?.host.toLowerCase()]);
    const due = (link) => {
      const { pull, at } = this.linked.get(link) ?? { at: -Infinity };
      return pull?.state !== "merged" && this.old(at, pull?.state === "open" && pull.checks === "running" ? RUNNING_MS : OPEN_MS);
    };
    await Promise.all([...new Set(links)].filter((l) => l && !own.has(l) && known.has(l.split("/")[2]) && due(l)).map(async (link) => {
      const at = this.now();
      const found = await this.ask(["pr", "view", link, "--json", "number,url,headRefName,isDraft,state,statusCheckRollup"], parsePulls);
      this.linked.set(link, { pull: found ? found[0] ?? null : this.linked.get(link)?.pull ?? null, at });
    }));
  }
}
