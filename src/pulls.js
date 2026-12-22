// When to ask GitHub, and what is remembered between times. `gh` and the clock are passed in, so test/pulls.test.js runs
// it in Node.
import { parsePulls } from "./model.js";

const OPEN_MS = 60000;
const MERGED_MS = 300000;
const FIELDS = "number,url,headRefName,isDraft,state";
const CHECKS = `${FIELDS},statusCheckRollup`; // checks are the slow part

export class Pulls {
  // `gh` takes arguments and resolves to its output, or to null when it fails.
  constructor(gh, now = Date.now) {
    this.gh = gh;
    this.now = now;
    this.open = [];
    this.openAt = -Infinity;
    this.merged = new Map(); // key -> pull. A merge is final, so these stay.
    this.mergedAt = -Infinity;
    this.owed = false; // a known one left the open list, and the merged ones haven't been read since
    this.linked = new Map(); // link -> { pull, at }: looked up one by one
    this.busy = false;
  }

  // Every open or merged pull request known, once each. One closed without merging is neither.
  get all() {
    const out = new Map();
    for (const [link, { pull }] of this.linked) if (pull && pull.state !== "closed") out.set(link, { ...pull, key: link, linked: true });
    for (const p of [...this.open, ...this.merged.values()]) out.set(p.key, p);
    return [...out.values()];
  }

  // `progress` joins the items in progress with what is known so far. It is called again after each answer.
  async read(progress, worktrees = false) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!progress().length && !worktrees) return;
      const listed = this.now() - this.openAt >= OPEN_MS && (await this.readOpen(progress));
      const missing = progress().some((i) => !i.work?.pull);
      if ((listed && this.owed) || (missing && this.now() - this.mergedAt >= MERGED_MS)) await this.readMerged();
      await this.readLinks(progress().map((i) => i.link));
    } finally {
      this.busy = false;
    }
  }

  async ask(args) {
    try {
      const text = await this.gh(args);
      return text == null ? null : parsePulls(text);
    } catch (_e) {
      return null;
    }
  }

  async readOpen(progress) {
    this.openAt = this.now();
    const next = await this.ask(["pr", "list", "--limit", "100", "--json", CHECKS]);
    if (!next) return false;
    const still = new Set(next.map((p) => p.key));
    const used = new Set(progress().map((i) => i.work?.pull?.key));
    if (this.open.some((p) => used.has(p.key) && !still.has(p.key))) this.owed = true;
    this.open = next;
    return true;
  }

  async readMerged() {
    this.mergedAt = this.now();
    const found = await this.ask(["pr", "list", "--state", "merged", "--limit", "100", "--json", FIELDS]);
    if (!found) return;
    this.owed = false;
    for (const p of found) this.merged.set(p.key, p);
  }

  // Links that aren't in either list: another repository, or an old pull request. Anyone who can edit an item writes the
  // link, and gh sends an Enterprise token to any site it doesn't know. So only GitHub itself, or the site the project's
  // own pull requests are on.
  async readLinks(links) {
    const site = (link) => link.split("/")[2];
    const listed = new Set([...this.open.map((p) => p.key), ...this.merged.keys()]);
    const known = new Set(["github.com", ...[...listed].map(site)]);
    const due = (link) => {
      const held = this.linked.get(link);
      const wait = { merged: Infinity, open: OPEN_MS }[held?.pull?.state] ?? MERGED_MS;
      return !held || this.now() - held.at >= wait;
    };
    await Promise.all([...new Set(links)].filter((l) => l && !listed.has(l) && known.has(site(l)) && due(l)).map(async (link) => {
      const at = this.now();
      const found = await this.ask(["pr", "view", link, "--json", CHECKS]);
      this.linked.set(link, { pull: found ? found[0] ?? null : this.linked.get(link)?.pull ?? null, at });
    }));
  }
}
