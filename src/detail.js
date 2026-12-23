// One item: what it is, what can be done with it, how far it has come, its links and its text. Also what Build asks
// before it starts, which is drawn in the same place. A page is a list of parts, { h, draw }, so it can scroll.
import { ago, blocks, fields, hintOf, plain, stagesOf, stateOf, STAGES } from "./model.js";
import { cut, flow, width, wrapped } from "./text.js";

const TEXT_MAX = 88; // longer lines are hard to read
const SHORT = ["tree", "commits", "PR", "checks"];

class Page {
  constructor() {
    this.parts = [];
  }
  add(h, draw = null) {
    this.parts.push({ h, draw });
  }
  // One blank line, however often it is asked for.
  gap() {
    if (this.parts.length && this.parts.at(-1).draw) this.add(1);
  }
  // Text, on as many lines as it needs.
  words(f, text, x, room, color, style) {
    for (const { s, glue } of wrapped(text, room)) this.add(1, (y) => f.text(x, y, s, color, { ...style, glue }));
  }
}

// `back` is the row that leads out of the page, or null when it can't be left.
export function detail(f, board, { x, w, top, bottom, back }) {
  const { C } = f;
  let y0 = top;
  if (back) {
    y0 += f.pad;
    f.text(x + 2, y0, back, C.muted);
    f.hit(x, y0, Math.min(w, 14), 1, "back").shape = { x: x + 1, y: y0, w: width(back) + 2, h: 1 };
    f.across(x ? x - 1 : 0, y0 + 1, x ? w + 1 : w); // it meets the line beside the page
    y0 += 2;
  }
  const page = new Page();
  page.add(1);
  const at = { left: x + 2, room: w - 4 };
  if (board.panel) ask(f, board, page, at);
  else item(f, board, page, at);

  const room = bottom - y0;
  const total = page.parts.reduce((sum, p) => sum + p.h, 0);
  const pageTop = Math.max(0, Math.min(total - room, board.pageTop));
  const held = board.data.details.get(board.item?.id);
  if (board.panel || held?.data || held?.error) board.pageTop = pageTop; // else the page is short only until its text is read
  let y = y0 - pageTop;
  for (const { h, draw } of page.parts) {
    if (draw && y >= y0 && y + h <= bottom) draw(y);
    y += h;
  }
  if (total > room) f.scrollbar(x + w - 1, y0, room, pageTop / total, (pageTop + room) / total);
}

function item(f, board, page, { left, room }) {
  const { C } = f;
  const { item: i, data } = board;
  const work = board.work.get(i.id);
  const closed = i.status === "closed";
  const hint = hintOf(i, data.settings.labels);
  const end = left + room;

  page.add(1, (y) => {
    let p = f.text(left, y, cut(i.id, room), C.accent) + 2;
    const word = (s, color) => {
      if (p + width(s) <= end) p = f.text(p, y, s, color) + 2;
    };
    word(`P${i.priority}`, i.priority <= 1 ? C.you : i.priority === 2 ? C.run : C.muted);
    word(i.type, C.muted);
    word(i.status.replaceAll("_", " "), { in_progress: C.run, closed: C.done }[i.status] ?? C.muted);
    if (hint && p + width(hint) + 2 <= end) f.chip(p, y, hint, C[hint]);
  });
  page.gap();
  page.words(f, i.title, left, room, C.fg, { bold: true });
  page.gap();
  page.add(1, (y) => {
    let p = left;
    const button = (text, what, solid) => {
      if (p + width(text) + 4 <= end) p = f.button(p, y, text, ["do", [what, i.id]], solid);
    };
    if (board.can("go")) button("Go to tab", "go", true);
    if (board.can("build")) button("Build", "build", !hint || hint === "build");
    if (board.can("pull")) button(`Open #${work.pull.number}`, "pull");
    button("Copy id", "copy");
  });
  page.gap();

  if (i.status === "in_progress" || work) {
    const state = stateOf(work, closed);
    page.add(1, (y) => {
      f.glyph(left, y, state.kind);
      const p = f.text(left + 3, y, state.text, C[state.kind]);
      const when = ago(state.since, Date.now());
      if (when) f.text(p + 1, y, `· ${when}`, C.muted);
    });
    page.gap();
    if (!closed) stages(f, page, stagesOf(work), left + 3, room - 3);
  }

  const fact = (name, value) => value && page.add(1, (y) => {
    f.text(left, y, name, C.muted);
    f.text(left + 10, y, cut(value, room - 10));
  });
  fact("Created", String(i.created ?? "").slice(0, 10));
  fact("Labels", i.labels.join(", "));
  if (work?.tree) fact("Branch", work.tree.branch ?? "none");
  fact("Tab", work?.pane?.name);
  page.gap();
  links(f, board, page, "Waits on", i.blockers, left, room);
  links(f, board, page, "Unblocks", data.items.filter((o) => o.status !== "closed" && o.blockers.includes(i.id)).map((o) => o.id), left, room);

  const held = data.details.get(i.id);
  if (held?.error) page.words(f, held.error, left, room, C.fail);
  else if (!held?.data) page.add(1, (y) => f.text(left, y, "Reading…", C.dim));
  for (const { title, text } of fields(held?.data)) {
    page.gap();
    page.add(1, (y) => {
      const p = f.text(left, y, title.toUpperCase(), C.label) + 2;
      f.across(p, y, end - p);
    });
    page.gap();
    prose(f, page, text, left, Math.min(room, TEXT_MAX));
  }
  page.gap();
}

// The four stages, with their names under them.
function stages(f, page, list, left, room) {
  const names = room >= 46 ? STAGES : SHORT;
  const gap = Math.min(14, Math.floor((room - 4) / 3));
  page.add(1, (y) => f.dots(left, y, gap, list));
  page.add(1, (y) => names.forEach((name, n) => {
    const middle = Math.round(left + 0.5 + n * gap - width(name) / 2);
    f.text(n ? Math.min(left + room - width(name), middle) : left, y, name, f.C.dim);
  }));
  page.gap();
}

function links(f, board, page, title, ids, left, room) {
  if (!ids.length) return;
  const { C } = f;
  page.add(1, (y) => f.text(left, y, title, C.fg, { bold: true }));
  for (const id of ids) {
    const other = board.byId.get(id);
    page.add(1, (y) => {
      f.glyph(left, y, other?.status === "closed" ? "done" : "idle");
      const p = f.text(left + 3, y, cut(id, room - 3)) + 2;
      f.text(p, y, cut(other?.title ?? "not in this project", left + room - p), C.muted);
      if (other) f.hit(left, y, room, 1, "open", id).shape = { x: left - 1, y, w: room + 2, h: 1 };
    });
  }
  page.gap();
}

// ---- Markdown, as far as items use it: headings, bullets, code and paragraphs.

const BULLET = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(?:`{3,}|~{3,})/;

function prose(f, page, markdown, left, room) {
  const { C } = f;
  for (const { level, text } of blocks(markdown)) {
    if (level) {
      page.gap();
      page.words(f, plain(text), left, room, level > 2 ? C.code : C.accent, { bold: true });
      continue;
    }
    let fenced = false;
    const lines = text.split("\n");
    for (let n = 0; n < lines.length; n++) {
      const line = lines[n];
      if (FENCE.test(line)) {
        fenced = !fenced;
        page.gap();
      } else if (fenced) page.add(1, (y) => f.text(left + 2, y, cut(line.replaceAll("\t", "  "), room - 2), C.code));
      else if (!line.trim()) page.gap();
      else {
        const bullet = BULLET.exec(line);
        let words = bullet ? bullet[3] : line.trim();
        // Text that was wrapped by hand: a long line, or a bullet's, goes on in the next one.
        while (n + 1 < lines.length && lines[n + 1].trim() && !BULLET.test(lines[n + 1]) && !FENCE.test(lines[n + 1])
          && (lines[n].length >= 60 || (bullet && /^\s/.test(lines[n + 1])))) words += ` ${lines[++n].trim()}`;
        const mark = bullet ? (/\d/.test(bullet[2]) ? bullet[2] : "•") : "";
        const indent = bullet ? Math.min(8, Math.floor(bullet[1].length / 2) * 2) : 0;
        const start = left + indent + (mark ? width(mark) + 1 : 0);
        flow(spans(words), Math.max(8, left + room - start)).forEach((parts, first) => page.add(1, (y) => {
          if (mark && !first) f.text(left + indent, y, mark, C.muted);
          let p = start;
          for (const { s, code } of parts) p = f.text(p, y, s, code ? C.code : C.text, { bg: code ? C.selected : null, glue: parts.glue });
        }));
      }
    }
    page.gap();
  }
}

// A line of Markdown, with its inline code apart.
function spans(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) {
    out.push({ s: plain(text.slice(at, m.index)) }, { s: m[2].trim(), code: true });
    at = m.index + m[0].length;
  }
  return [...out, { s: plain(text.slice(at)) }];
}

// ---- Build: what will run, or what to run by hand

function ask(f, board, page, { left, room }) {
  const { C } = f;
  const { kind, plan, reason, starting } = board.panel;
  const words = (text, color) => page.words(f, text, left, room, color);
  const title = kind === "confirm" ? `Build ${plan.id}?` : reason ? "Couldn't start the build" : `Build ${plan.id}`;
  page.words(f, title, left, room, C.fg, { bold: true });
  words(plan.title, C.muted);
  page.gap();
  if (reason) {
    words(reason, C.fail);
    page.gap();
  }
  if (plan.waits.length) {
    words(`It still waits on ${plan.waits.join(", ")}.`, C.run);
    page.gap();
  }
  words(kind === "confirm" ? "This runs in a new background tab:" : `${reason ? "Nothing was started. " : ""}Run this in any terminal:`, C.muted);
  page.gap();
  const blank = { s: "" };
  for (const { s, glue } of [blank, ...wrapped(kind === "confirm" ? plan.command : plan.line, room - 2), blank]) {
    page.add(1, (y) => f.text(left, y, ` ${s}${" ".repeat(Math.max(0, room - 1 - width(s)))}`, C.fg, { bg: C.inset, glue }));
  }
  page.gap();
  if (kind === "confirm") {
    words(`Folder: ${plan.folder}`, C.muted);
    page.gap();
  }
  page.add(1, (y) => {
    if (starting) {
      f.glyph(left, y, "run");
      f.text(left + 3, y, "Starting…", C.run);
      return;
    }
    const next = f.button(left, y, kind === "confirm" ? "Build" : "Copy command", ["accept"], true);
    f.button(next, y, kind === "confirm" ? "Cancel" : "Close", ["back"]);
  });
  page.add(1);
}
