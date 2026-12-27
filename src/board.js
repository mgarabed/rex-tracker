// What the board is showing, and what keys and clicks do to it. No drawing and no I/O: `data` is a Store or anything
// shaped like one, and `act` does what reaches outside. One rule runs through it: keys only reach what is drawn.
import { buildPlan, families, hintOf, joinWork, layoutMap, listEntries, sections, stateOf, trace } from "./model.js";
import { glyphs, safe } from "./text.js";

export const VIEWS = [["list", "List"], ["map", "Map"], ["wall", "Wall"]];
export const WIDE = 104; // from here an item opens beside the list

export class Board {
  constructor(data, act = {}) {
    Object.assign(this, { data, act });
    this.view = "list";
    this.selected = null; // an item's id, or "more:<section>"
    this.left = {}; // what was selected in each view when it was left
    this.came = null; // what was selected when this view was shown
    this.reading = false; // the item is open
    this.panel = null; // over the item: { kind: "confirm" | "command", plan, reason, starting }
    this.filter = "";
    this.typing = false; // keys go to the filter
    this.expanded = new Set();
    this.folded = new Set();
    this.inFold = new Map(); // epic -> the item that was selected when it was folded
    this.note = null; // { text, bad, stays }
    // Where each part is scrolled to. Drawing keeps these in range, and `reveal` asks it to bring the selection into view.
    Object.assign(this, { listTop: 0, pageTop: 0, wallTop: 0, mapX: 0, mapY: 0, reveal: true });
    Object.assign(this, { W: 80, H: 24, split: null }); // set by drawing
    this.join();
    this.settle();
  }

  // ---- data

  join() {
    const d = this.data;
    this.byId = new Map(d.items.map((i) => [i.id, i]));
    this.work = joinWork(d);
    this.sections = sections(d.items, d.ready, this.work);
    this.families = families(d.items, d.ready, this.work);
    this.layout = layoutMap(d.items, this.folded);
    this.lit = trace(this.layout.edges, this.selected);
  }

  // What a board that takes over from this one needs to look the same, as plain data.
  state() {
    const { view, selected, left, came, reading, filter, listTop, pageTop, wallTop, mapX, mapY, reveal } = this;
    return { view, selected, left, came, reading, filter, listTop, pageTop, wallTop, mapX, mapY, reveal, expanded: [...this.expanded], folded: [...this.folded] };
  }
  // Takes what `state` gave. It can be from another version, so anything that isn't as expected is left out.
  restore(state) {
    const kinds = { selected: "string", came: "string", reading: "boolean", filter: "string", listTop: "number", pageTop: "number", wallTop: "number", mapX: "number", mapY: "number", reveal: "boolean" };
    for (const [name, kind] of Object.entries(kinds)) if (typeof state?.[name] === kind) this[name] = state[name];
    if (VIEWS.some(([v]) => v === state?.view)) this.view = state.view;
    if (state?.left && typeof state.left === "object") this.left = { ...state.left };
    for (const name of ["expanded", "folded"]) if (Array.isArray(state?.[name])) this[name] = new Set(state[name]);
    this.update();
  }

  // New data came in. The selection stays on its item, or goes to the nearest row if that has left the view.
  update() {
    const was = this.stops().indexOf(this.selected);
    this.join();
    if (!this.data.loaded) return; // what a restarted board had selected isn't gone, only not read yet
    if (!this.byId.has(this.selected) && this.reading) this.reading = false;
    const gone = was >= 0 && !this.stops().includes(this.selected);
    if ((gone && !this.reading) || (!this.byId.has(this.selected) && !String(this.selected).startsWith("more:"))) this.settle(was);
  }

  get item() {
    return this.byId.get(this.selected) ?? null;
  }
  // What an item's label says it needs next. That only counts once it can be started.
  hint(item) {
    return this.data.ready.has(item.id) ? hintOf(item, this.data.settings.labels) : null;
  }
  // One or two words on where an open item is, and which of the theme's colours they have.
  standing(item) {
    const work = this.work.get(item.id);
    if (item.status === "in_progress" || work) {
      const state = stateOf(work);
      return [state.text, state.kind];
    }
    const waits = item.blockers.filter((id) => this.byId.has(id) && this.byId.get(id).status !== "closed").length;
    if (waits) return [`waits on ${waits}`, "muted"];
    const hint = this.hint(item);
    if (hint) return [hint, hint];
    return this.data.ready.has(item.id) ? ["ready", "done"] : [item.status.replaceAll("_", " "), "muted"];
  }
  get wide() {
    return this.W >= WIDE;
  }
  // Whether the item covers the view. Beside the list and the map there is room for both.
  get covered() {
    return Boolean(this.item && (this.reading || this.panel)) && (this.view === "wall" || !this.wide);
  }

  // ---- what the keys can reach, in order

  entries() {
    return listEntries(this.sections, this.expanded, this.filter);
  }
  boxes() {
    const folded = this.layout.lanes.filter((l) => l.folded);
    return [...this.layout.nodes, ...folded].sort((a, b) => a.x - b.x || a.y - b.y);
  }
  // What the wall shows: the items whose tab is open. One without has no screen to read, and the list says what became of it.
  // A finished item stays until its tab closes, because the end of its conversation is worth reading.
  tiles() {
    return [...this.sections.progress.filter((i) => i.work?.pane), ...this.sections.finished];
  }
  stops() {
    if (this.view === "map") return this.boxes().map((b) => b.id);
    if (this.view === "wall") return this.tiles().map((i) => i.id);
    return this.entries().filter((e) => e.kind !== "heading").map((e) => (e.kind === "row" ? e.item.id : `more:${e.key}`));
  }

  pick(id) {
    this.reveal = true;
    if (id === this.selected) return;
    this.selected = id;
    this.pageTop = 0;
    this.lit = trace(this.layout.edges, id);
  }
  // Puts the selection on something that is drawn: near where it was, if that has gone.
  settle(was = 0) {
    const stops = this.stops();
    if (stops.length && !stops.includes(this.selected)) this.pick(stops[Math.max(0, Math.min(stops.length - 1, was))]);
    this.reveal = true;
  }

  // ---- doing

  // `stays` is for what mustn't be missed: it is there until the next key or click.
  say(text, bad = false, stays = false) {
    this.note = text ? { text, bad, stays } : null;
  }

  show(view) {
    this.left[this.view] = this.selected;
    const moved = this.selected !== this.came;
    this.view = view;
    this.reading = this.typing = false;
    this.panel = null;
    // An item picked in the last view stays selected. Otherwise this view goes back to its own.
    const stops = this.stops();
    if ((!moved || !stops.includes(this.selected)) && stops.includes(this.left[view])) this.pick(this.left[view]);
    this.settle();
    this.came = this.selected;
  }

  open(id) {
    this.typing = false;
    this.panel = null;
    this.pageTop = 0;
    if (String(id).startsWith("more:")) {
      const was = this.stops().indexOf(id);
      this.toggle(this.expanded, id.slice(5));
      return this.settle(was);
    }
    this.pick(id);
    this.reading = true;
  }

  toggle(set, key) {
    if (!set.delete(key)) set.add(key);
  }

  fold(id) {
    const before = this.selected;
    this.toggle(this.folded, id);
    this.join();
    const lane = this.layout.lanes.find((l) => l.id === id);
    if (lane?.folded) {
      if (this.stops().includes(before)) return void (this.reveal = true);
      this.inFold.set(id, before);
      return this.pick(id);
    }
    // Unfolded: back to the item it was folded from, or its first one.
    if (before !== id) return this.settle();
    const inside = this.boxes().filter((b) => this.laneOf(b.id)?.id === id).map((b) => b.id);
    const was = this.inFold.get(id);
    this.pick(inside.includes(was) ? was : inside[0] ?? this.selected);
    this.settle();
  }

  setFilter(text) {
    this.filter = text;
    this.settle();
  }

  // Leaves the innermost thing that is open. False when nothing is.
  back() {
    if (this.panel) this.panel = null;
    else if (this.reading) this.reading = false;
    else if (this.filter) this.setFilter("");
    else return false;
    this.reveal = true;
    return true;
  }

  move(by) {
    const stops = this.stops();
    if (!stops.length) return;
    const n = stops.indexOf(this.selected);
    this.pick(stops[n < 0 ? 0 : Math.max(0, Math.min(stops.length - 1, n + by))]);
  }

  // On the map the arrows go by position: along a column, or to the nearest box in the next one.
  steer(dx, dy) {
    const boxes = this.boxes();
    const at = boxes.find((b) => b.id === this.selected);
    if (!at) return this.settle();
    const nearest = (list) => list.sort((a, b) => Math.abs(a.y - at.y) - Math.abs(b.y - at.y))[0];
    let to;
    if (dy) to = nearest(boxes.filter((b) => b.x === at.x && (b.y - at.y) * dy > 0));
    else {
      const [column] = boxes.map((b) => b.x).filter((x) => (x - at.x) * dx > 0).sort((a, b) => (a - b) * dx);
      to = nearest(boxes.filter((b) => b.x === column));
    }
    this.pick(to?.id ?? this.selected);
  }

  // What can be done to the selected item. A closed one can't be built, and one with a tab already is.
  can(what) {
    const item = this.item;
    const work = this.work.get(item?.id);
    if (what === "go") return Boolean(work?.pane);
    if (what === "pull") return Boolean(work?.pull);
    if (what === "build") return Boolean(item) && item.status !== "closed" && !work?.pane;
    return Boolean(item);
  }

  // `button` is whether a button for it was pressed. A key does nothing to an item that isn't on the screen.
  run(what, button = false) {
    const item = this.item;
    if (!this.can(what) || (!button && !this.reading && !this.stops().includes(item.id))) return;
    if (what !== "build") return this.act[what]?.(item, this.work.get(item.id));
    // The title can end up in the command, and on the clipboard with it, so it is cleaned before that.
    const title = safe(item.title);
    const waits = item.blockers.filter((id) => this.byId.has(id) && this.byId.get(id).status !== "closed");
    const plan = { id: item.id, title, waits, ...buildPlan({ ...item, title }, this.data.settings, this.data.project.main) };
    this.pageTop = 0;
    if (this.data.settings.target === "copy") this.panel = { kind: "command", plan };
    else if (this.data.settings.confirm || waits.length) this.panel = { kind: "confirm", plan };
    else this.start(plan);
  }

  start(plan) {
    this.panel = { kind: "confirm", plan, starting: true };
    this.act.start?.(plan);
  }
  // The answer to `act.start`: nothing when it worked, else why not.
  started(plan, reason) {
    if (reason) {
      this.selected = this.byId.has(plan.id) ? plan.id : this.selected;
      this.panel = { kind: "command", plan, reason };
    } else {
      if (this.panel?.plan.id === plan.id) this.panel = null;
      this.say(`${plan.id} is running in a new background tab.`);
    }
  }

  // What Enter and the panel's main button do.
  accept() {
    const { kind, plan, starting } = this.panel;
    if (starting) return;
    if (kind === "confirm") return this.start(plan);
    this.act.copy?.(plan.line);
    this.panel = null;
  }

  // ---- input

  // Takes a character or a key's name. Returns "quit" when there was nothing left to close.
  key(k) {
    this.note = null;
    const page = { space: 8, pagedown: 8, pageup: -8 }[k]; // drawing stops it at both ends
    if (this.panel) {
      if (page) this.pageTop += page;
      else if (k === "enter") this.accept();
      else if ((k === "esc" || k === "q") && !this.panel.starting) this.back();
      return;
    }
    if (this.typing) return this.type(k);
    const view = { 1: "list", 2: "map", 3: "wall" }[k];
    if (view) return this.show(view);
    if (k === "tab") return this.show(VIEWS[(VIEWS.findIndex(([v]) => v === this.view) + 1) % VIEWS.length][0]);
    if (k === "esc") return void this.back();
    if (k === "q") return this.covered || (this.reading && this.view === "map") ? void this.back() : "quit";
    if (k === "/") {
      if (this.view !== "list") this.show("list");
      this.reading = false;
      this.typing = true;
      return;
    }
    if (k === "enter") return void (this.stops().includes(this.selected) && this.open(this.selected));
    if (page) return void (this.pageTop += this.covered || this.split ? page : 0); // only when an item is on the screen
    if (k === "f" && this.view === "map") {
      const epic = this.layout.lanes.find((l) => l.id === this.selected) ?? this.laneOf(this.selected);
      return void (epic && this.fold(epic.id));
    }
    const action = { b: "build", g: "go", o: "pull", y: "copy", r: "refresh" }[k];
    if (action === "refresh") return void this.act.refresh?.();
    if (action === "copy") return void (this.item && this.act.copy?.(this.item.id));
    if (action) return this.run(action);
    const [dx, dy] = { up: [0, -1], k: [0, -1], down: [0, 1], j: [0, 1], left: [-1, 0], h: [-1, 0], right: [1, 0], l: [1, 0] }[k] ?? [0, 0];
    if (this.view === "map" && !this.covered) return dx || dy ? this.steer(dx, dy) : undefined;
    if (dy || (dx && this.view === "wall")) this.move(dy || dx);
  }

  // The box around an item on the map.
  laneOf(id) {
    const node = this.layout.nodes.find((n) => n.id === id);
    return node && this.layout.lanes.find((l) => !l.folded && node.y >= l.y && node.y < l.y + l.h && node.x >= l.x && node.x < l.x + l.w);
  }

  type(k) {
    if (k === "esc") {
      this.typing = false;
      this.setFilter("");
    } else if (k === "enter") {
      this.typing = false;
      if (this.stops().includes(this.selected)) this.open(this.selected);
    } else if (k === "up" || k === "down") this.move(k === "up" ? -1 : 1);
    else if (k === "backspace") this.setFilter(glyphs(this.filter).slice(0, -1).map(([g]) => g).join(""));
    else if (k === "space") this.setFilter(`${this.filter} `);
    else if (glyphs(k).length === 1) this.setFilter(this.filter + k);
  }

  // Pasted text goes to the filter or nowhere: as keys it could start a build.
  paste(text) {
    if (this.typing) this.setFilter(this.filter + text);
  }

  wheel(by, x) {
    if (this.covered || (this.split && x >= this.split)) this.pageTop += by * 2;
    else if (this.view === "map") this.mapY += by * 2;
    else if (this.view === "wall") this.wallTop += by;
    else this.listTop += by;
    this.reveal = false;
  }

  // `what` is what drawing put under the pointer.
  click([what, value]) {
    this.note = null;
    if (this.panel?.starting) return;
    if (what === "view") this.show(value);
    else if (what === "open") this.open(value);
    else if (what === "fold") this.fold(value);
    else if (what === "back") this.back();
    else if (what === "accept") this.accept();
    else if (what === "filter") this.key("/");
    else if (what === "link") this.act.link?.(value);
    else if (what === "do") {
      const [action, id] = value;
      this.panel = null;
      this.pick(id);
      if (action === "copy") this.act.copy?.(id);
      else this.run(action, true);
    }
  }
}
