// A board that nobody uses. It runs in this process on the demo, in a terminal that isn't there, with a clock and timers that
// only move when they are told to.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import { start } from "../src/app.js";
import { demo } from "../src/demo.js";

const REST = 600000;
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "uncaughtException", "unhandledRejection"];

// `calls` counts the reads that catch up, and `steps` how often the spinner turns in some seconds.
async function open(t, options = {}) {
  mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const clear = globalThis.clearTimeout; // Node 22.2's throws when there is no timer. `reset` below puts the real one back
  globalThis.clearTimeout = (timer) => timer && clear(timer);
  const before = new Map(SIGNALS.map((s) => [s, process.listeners(s)]));
  t.after(() => {
    mock.timers.reset();
    for (const s of SIGNALS) for (const l of process.listeners(s)) if (!before.get(s).includes(l)) process.off(s, l);
  });
  const b = { now: 1e6, calls: [], stdin: new PassThrough() };
  const stdout = Object.assign(new Writable({ write: (_data, _encoding, done) => done() }), { columns: 156, rows: 50 });
  b.store = demo();
  b.store.back = () => b.calls.push("back");
  for (const read of ["readTerminals", "readScreens"]) b.store[read] = async () => void b.calls.push(read);
  const app = start({ store: b.store, stdin: b.stdin, stdout, now: () => b.now, ...options });
  let drawn = 0;
  const draw = app.screen.draw.bind(app.screen);
  app.screen.draw = (f) => (drawn++, draw(f));
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  b.steps = async (seconds) => {
    await settle();
    const from = drawn;
    mock.timers.tick(seconds * 1000);
    return drawn - from;
  };
  b.send = async (data) => {
    b.stdin.write(data);
    await settle();
  };
  b.resize = async () => {
    stdout.emit("resize");
    await settle();
  };
  // What was read since the last time this was asked.
  b.read = async () => {
    await settle();
    return b.calls.splice(0);
  };
  mock.timers.tick(300); // it waits this long for the terminal's answers
  await settle();
  b.calls.length = 0;
  return b;
}

const CAUGHT_UP = ["back", "readTerminals"];

test("rests 10 minutes after it was last used, in every view, and then the spinner turns once a second", async (t) => {
  const b = await open(t);
  for (const [view, turns] of [["1", 10], ["2", 0], ["3", 10]]) { // nothing turns on the demo's map
    await b.send(view);
    await b.steps(1); // what the key set off
    b.now += REST - 1;
    assert.deepEqual([b.store.resting(), await b.steps(2)], [false, 2 * turns], view);
    b.now += 1;
    assert.deepEqual([b.store.resting(), await b.steps(5)], [true, turns / 2], view);
  }
});

test("every use wakes it, and catches up once for each rest", async (t) => {
  const b = await open(t);
  const uses = {
    key: "j", escape: "\x1b[A", paste: "\x1b[200~x\x1b[201~", press: "\x1b[<0;5;5M", release: "\x1b[<0;5;5m", wheel: "\x1b[<65;5;5M", move: "\x1b[<35;6;6M", focus: "\x1b[I",
  };
  for (const [name, data] of Object.entries(uses)) {
    b.now += REST;
    assert.equal(b.store.resting(), true, name);
    await b.send(data);
    assert.equal(b.store.resting(), false, name);
    assert.deepEqual(await b.read(), CAUGHT_UP, name);
    b.now += REST - 1;
    await b.send("k");
    assert.deepEqual(await b.read(), [], name);
  }
  b.now += REST;
  await b.resize();
  await b.resize();
  assert.equal(b.store.resting(), false);
  assert.deepEqual(await b.read(), CAUGHT_UP);
  await b.steps(1);
  assert.equal(await b.steps(1), 10);
});

test("losing focus and the terminal's own answers don't wake it", async (t) => {
  const b = await open(t);
  b.now += REST;
  for (const data of ["\x1b[O", "\x1b]11;rgb:1010/1010/1010\x1b\\", "\x1b[6;34;16t", "\x1b[?1016;2$y", "\x1b_Gi=7;OK\x1b\\", "\x1b_Gi=7;ENOENT\x1b\\"]) {
    await b.send(data);
    assert.equal(b.store.resting(), true, JSON.stringify(data));
  }
  assert.deepEqual(await b.read(), []);
});

test("its tab becoming the active one wakes it, and other news from Rex doesn't", async (t) => {
  const b = await open(t);
  const news = async (hidden) => {
    b.store.hidden = hidden;
    b.store.changed();
    return b.read();
  };
  await news(false);
  b.now += REST;
  assert.deepEqual([await news(false), await news(true), await news(true), b.store.resting()], [[], [], [], true]);
  assert.deepEqual([await news(false), b.store.resting()], [CAUGHT_UP, false]);
  assert.deepEqual(await news(false), []);
});

test("on the wall, waking reads the screens too, after the terminals", async (t) => {
  const b = await open(t, { view: "wall" });
  b.now += REST;
  await b.send("\x1b[<35;6;6M");
  assert.deepEqual(await b.read(), [...CAUGHT_UP, "readScreens"]);
});

test("gaining focus catches up without a rest as well, and once after one", async (t) => {
  const b = await open(t);
  await b.send("\x1b[I");
  assert.deepEqual(await b.read(), CAUGHT_UP);
  b.now += REST;
  await b.send("\x1b[I");
  assert.deepEqual(await b.read(), CAUGHT_UP);
});
