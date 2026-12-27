// A made-up project, for `--demo`, the pictures in the README and the tests. It is in the shapes that bd, git and Rex
// return, so it goes through the same logic as a real one.
import { DEFAULTS, normalizeSettings, parseIds, parseItems, parseWorktrees } from "./model.js";
import { terminalsOf } from "./rex.js";

const DAY = 86400000;
const BRIEF = `## Problem
People type their card number on every order. 38% leave on this page.

## Outcome
- A saved card is picked by default
- \`PaymentForm\` works with the keyboard alone
- A failed charge keeps what was typed

## Out of scope
Other ways to pay. They come after the new checkout is on for everyone.

## Notes
The old form stays behind a switch until the numbers have held for two weeks. Run \`npm test -- payment\` before asking for a review.`;

const REFUSED = `## Problem
A refused card only says "Payment failed", so people try the **same card** again. Support gets *forty* messages a week about it.

| The bank says | What it means | What we say | Try again? |
|:--|---|---|:-:|
| \`insufficient_funds\` | There isn't enough money in the account | There isn't enough money on this card. Try another one. | yes |
| \`expired_card\` | The card is too old | This card has expired. | no |
| \`do_not_honor\` | The bank **won't say why** | Your bank refused this card. Ask them, or use another. | no |
| \`processing_error\` | Something broke on the way | It didn't go through, and nothing was taken. | yes |

The codes are in [the bank's list](https://example.com/docs/refusals).

## Outcome
- [x] The bank's answer is kept with the order
- [ ] Each code has a sentence of its own
- [ ] ~~A link to the bank~~ Not in this version

> Never say that a card was stolen, even when the bank does.

---

\`\`\`sh
curl -X POST https://pay.example.com/v1/charges -d amount=1200 -d currency=eur -d source=tok_refused_insufficient_funds
\`\`\``;

const CLOSED = ["Cart totals in whole cents", "Product page", "Set up the error tracker", "Move the images to the new host", "Sign in with email",
  "Order history", "Delivery estimates", "Tax by country", "Faster first page"];
const PARENTS = { "app-30": "app-1", "app-34": "app-3", "app-35": "app-3", "app-38": "app-43" };

// id, title, days since it was created, and what differs from an open P2 task
const OPEN = [
  ["app-1", "Checkout v2", 29, { type: "epic", priority: 1 }],
  ["app-2", "Search", 28, { type: "epic" }],
  ["app-3", "Customer accounts", 27, { type: "epic" }],
  ["app-5", "Easier returns", 16, { type: "feature" }],
  ["app-11", "Payment form with saved cards", 23, { priority: 1, status: "in_progress", label: "build", parent: "app-1", on: ["app-30"] }],
  ["app-21", "Index products on save", 21, { priority: 1, status: "in_progress", parent: "app-2" }],
  ["app-41", "Flaky stock-sync test", 9, { type: "bug", status: "in_progress" }],
  ["app-42", "Product images jump while loading", 8, { type: "bug", status: "in_progress", parent: "app-43" }],
  ["app-43", "Faster pages", 7, { type: "feature", status: "in_progress" }],
  ["app-12", "Receipt email after payment", 22, { parent: "app-1", on: ["app-11"] }],
  ["app-13", "Switch checkout over for everyone", 20, { parent: "app-1", on: ["app-11", "app-12", "app-50"] }],
  ["app-22", "Typo-tolerant search", 19, { parent: "app-2", on: ["app-21"] }],
  ["app-23", "Show filters on small screens", 18, { parent: "app-2", on: ["app-22"] }],
  ["app-50", "Choose a fraud check provider", 17, { priority: 1, label: "you" }],
  ["app-51", "Write the returns policy page", 15, { label: "you", parent: "app-5" }],
  ["app-52", "Upgrade the date library", 14, { priority: 3, label: "build" }],
  ["app-53", "Dark mode for the order page", 12, { priority: 4, label: "shape", type: "feature" }],
  ["app-60", "Retry a payment that timed out", 11, { priority: 1, label: "build" }],
  ["app-61", "Say why a card was refused", 10, { priority: 1, label: "build", description: REFUSED }],
  ["app-62", "Empty basket page", 9, { label: "shape" }],
  ["app-63", "Remember the last delivery address", 9, { label: "build" }],
  ["app-64", "Explain the return window better", 8, { priority: 3, label: "shape", parent: "app-5" }],
  ["app-65", "Export orders as a spreadsheet", 7, { priority: 3, label: "build" }],
  ["app-66", "Tidy the colours on the help pages", 6, { priority: 3 }],
  ["app-67", "Shorter links in the emails", 5, { priority: 3, label: "build" }],
  ["app-68", "Warn before a session ends", 5, { priority: 3, label: "build" }],
  ["app-69", "Try the shop with a screen reader", 4, { priority: 3, label: "you" }],
  ["app-70", "Page titles on order pages", 3, { priority: 4, label: "build" }],
  ["app-71", "Smaller web fonts", 2, { priority: 4, label: "shape", parent: "app-43" }],
];

const TREES = ["app-11-payment-form", "app-21-index-products", "app-42-image-jump", "app-31-product-page"];
const TABS = [["app-11 Payment form", "blocked", 9], ["app-21 Index products", "working", 1], ["app-42 Image jump", "idle", 41], ["app-31 Product page", "done", 130]];
const SCREENS = [
  ["● Update(src/checkout/PaymentForm.tsx)", "  + const [card, setCard] = useState(saved[0]);", "", "● The design shows two layouts for expired cards.", "",
    "  Which should I build?", "  ❯ 1. Hide expired cards", "    2. Show them, greyed out"],
  ["● Bash(npm test -- products)", "  └ 41 passed", "", "● Update(src/search/index.ts)", "  + await index.put(product.id, fields(product));", "", "● Indexing 2,400 products… (1m 12s)"],
  ["● Images now keep their space while loading.", "  Layout shift went from 0.31 to 0.02.", "", "  Pushed to app-42-image-jump.", "", "❯"],
  ["● Merged, and app-31 is closed.", "", "  To check: open a product with no photos. It should show", "  the grey placeholder, not an empty space.", "", "❯"],
];

// A Store that never changes. `rows`, in bd's shape, replaces the made-up items.
export function demo({ rows = null, settings = {}, now = Date.now() } = {}) {
  const day = (n) => new Date(now - n * DAY).toISOString();
  const row = (id, title, age, { type = "task", priority = 2, status = "open", label, parent, on = [], closed, description } = {}) => ({
    id, title, issue_type: type, priority, status, parent, labels: label ? [label] : [], created_at: day(age), closed_at: closed === undefined ? null : day(closed),
    ...(description && { description }), dependencies: on.map((d) => ({ issue_id: id, depends_on_id: d, type: "blocks" })),
  });
  const all = rows ?? [
    ...CLOSED.map((title, n) => row(`app-${30 + n}`, title, 28 - n * 2, { status: "closed", closed: 24 - n * 2.6, parent: PARENTS[`app-${30 + n}`] })),
    ...OPEN.map((o) => row(...o)),
  ];
  const closed = new Set(all.filter((r) => r.status === "closed").map((r) => r.id));
  const free = all.filter((r) => r.status === "open" && r.issue_type !== "epic" && (r.dependencies ?? []).every((d) => closed.has(d.depends_on_id)));
  const main = "/code/orchard";
  const worktrees = parseWorktrees([`worktree ${main}\nbranch refs/heads/main`, ...TREES.map((b) => `worktree ${main}/.worktrees/${b}\nbranch refs/heads/${b}`)].join("\n\n"));
  return {
    demo: true, project: { main, name: "orchard" }, settings: normalizeSettings({ ...DEFAULTS, ...settings }), problem: null, loaded: true, hidden: false,
    items: parseItems(JSON.stringify(all)), ready: parseIds(JSON.stringify(free)), worktrees,
    ahead: new Map(TREES.map((b, n) => [b, n + 1])),
    pulls: [{ key: "https://github.com/example/orchard/pull/48", number: 48, branch: "app-42-image-jump", draft: false, state: "open", checks: "running" }],
    ...terminalsOf(TABS.map(([name, state, minutes], n) => ({
      block: `block-${n}`, window: `window-${n}`, session: "session", name, cwd: worktrees[n + 1].path,
      records: [{ state, updated_at: new Date(now - minutes * 60000).toISOString() }],
    })), null),
    details: new Map(all.map((r) => [r.id, { data: { description: BRIEF, ...r } }])),
    screens: new Map(SCREENS.map((lines, n) => [`block-${n}`, lines])),
    back() {}, async renew() {}, async readTerminals() {}, async readScreens() {}, async readDetail() {},
    start: async () => "This is the demo.",
  };
}
