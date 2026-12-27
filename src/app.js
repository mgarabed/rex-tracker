// The board in a terminal: joins the store, the board's state and the screen, and answers keys, clicks and resizes.
import { spawn } from "node:child_process";
import { Board } from "./board.js";
import { ASK_CELL, ASK_COLORS, ASK_PIXELS, Input } from "./input.js";
import { run, running } from "./run.js";
import { Screen } from "./screen.js";
import { Pointer, show } from "./select.js";
import { theme } from "./theme.js";
import { Updater, occupied, reasonIn } from "./update.js";
import { draw } from "./view.js";

const SPIN_MS = 100;
const REST_MS = 600000; // how long after it was last used a board rests
const REST_SPIN = 10; // how many times slower the spinner is then. A still one would look like a stuck agent
const NOTE_MS = 5000;
const PAUSE_MS = 150; // how long the selection rests on an item before its text is read
const SETTLED_MS = 150; // how long after the last resize everything is drawn again
const TAP_MS = 110; // the least a click shows as pressed before it does something
const STILL_MS = 3000; // a terminal may not say that the pointer has left, so a still one stops lighting things
const TRIAL_MS = 15000; // how long new code has to show that it starts
const ANSWER_MS = 300; // how long the terminal has to say what its cells and colours are

const DEMO = "This is the demo, so there is nothing to open.";

// The other screen, no cursor, mouse with every move, focus reports and marked pastes.
const START = "\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h\x1b[?1004h\x1b[?2004h";
const END = "\x1b_Ga=d,d=A,q=2\x1b\\\x1b[?2026l\x1b[?2004l\x1b[?1004l\x1b]22;default\x1b\\\x1b[?1016l\x1b[?1006l\x1b[?1003l\x1b[?1002l\x1b[?1000l\x1b[?7h\x1b[?25h\x1b[?1049l";

// Hands something to a program of the computer's own.
function hand(command, args, input) {
  const child = spawn(command, args, { stdio: [input === undefined ? "ignore" : "pipe", "ignore", "ignore"] });
  child.on("error", () => {});
  child.stdin?.on("error", () => {});
  child.stdin?.end(input);
}

// `state` is from the board this one takes over from, when it was restarted to run newer code. `now` is the clock for resting.
export function start({ store, rex = null, view = "list", state = null, log = () => {}, stdin = process.stdin, stdout = process.stdout, now = Date.now }) {
  const mac = process.platform === "darwin";
  const input = new Input();
  const screen = new Screen((s) => stdout.write(s));
  const pointer = new Pointer();
  const found = {}; // the terminal's colours
  let look = { cw: 16, ch: 34, colors: theme() };
  let [frame, spin, wanted, blocked, ready, over] = [null, 0, false, false, false, false];
  let [settling, resting, noting, held, still] = [];
  let tap = null; // a click that is being shown before it is done: { what, timer }
  let [pressedAt, over22] = [0, false];
  let [cell, pixels] = [null, false]; // what the terminal said of its cells' size, and of giving the mouse in pixels
  let [usedAt, away, beat] = [now(), false, 0]; // `away` is whether the board's tab was hidden when Rex was last read

  // ---- resting: a board that nobody uses reads and draws less

  const idle = () => now() - usedAt >= REST_MS;
  // Called for everything that shows someone is here. The first one after a rest catches up on everything.
  function used(back = idle()) {
    usedAt = now();
    if (!back) return;
    store.back();
    store.readTerminals().then(() => board.view === "wall" && store.readScreens());
  }

  // ---- drawing: at most one frame at a time, and none while the terminal is still busy with the last

  function paint(quiet = false) {
    wanted = false;
    if (over || !ready || !stdout.columns || !stdout.rows) return;
    if (blocked) return void (wanted = true);
    const from = performance.now();
    frame = draw(board, stdout.columns, stdout.rows, { ...look, spin, over: (f) => lit(f)?.hit.what });
    if (pointer.mark) show(frame, pointer.mark);
    const hot = lit();
    if (hot) frame.glow(hot.hit, hot.pressed);
    if (Boolean(hot) !== over22) stdout.write(`\x1b]22;${(over22 = Boolean(hot)) ? "pointer" : "default"}\x1b\\`);
    const size = screen.draw(frame);
    blocked = stdout.writableNeedDrain;
    if (!quiet) log(`${board.view} ${frame.W}x${frame.H} ${(performance.now() - from).toFixed(1)} ms, ${size} bytes, ${screen.images.size} pictures, ${(screen.bytes / 1e6).toFixed(1)} MB, ${screen.retries} sent again`);
  }
  function soon() {
    if (wanted) return;
    wanted = true;
    setImmediate(paint);
  }
  stdout.on("drain", () => {
    blocked = false;
    if (wanted) paint();
  });

  // ---- doing

  function say(text, bad) {
    board.say(text, bad);
    soon();
  }
  const act = {
    async start(plan) {
      board.started(plan, await store.start(plan));
      after();
    },
    async go(_item, work) {
      if (store.demo) return say(DEMO);
      const terminal = store.terminals.get(work.pane.pane);
      const problem = terminal ? await rex.go(terminal) : "That tab has closed.";
      if (problem) say(problem, true);
      store.readTerminals();
    },
    pull(_item, work) {
      if (store.demo) return say(DEMO);
      hand(mac ? "open" : "xdg-open", [work.pull.key]); // the address as model.js rebuilt it
    },
    link(address) {
      if (store.demo) return say(DEMO);
      hand(mac ? "open" : "xdg-open", [address]); // markdown.js only makes links of web addresses
    },
    copy(text) {
      if (mac) hand("pbcopy", [], text);
      else stdout.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
      say("Copied.");
    },
    refresh: () => store.renew().then(() => !store.problem && say("Up to date.")),
  };
  const board = new Board(store, act);
  if (view !== "list") board.show(view);
  if (state) {
    board.restore(state);
    board.say("Updated.");
  }
  store.progress = () => {
    board.update();
    return board.sections.progress;
  };
  store.tiles = () => {
    board.update();
    return board.tiles();
  };
  store.resting = idle;
  store.changed = () => {
    if (away && !store.hidden) used(); // going back to a tab may give no focus report
    away = store.hidden;
    board.update();
    after();
  };

  // After anything that can change the selection or what is on the screen.
  function after() {
    clearTimeout(resting);
    if (board.item && (board.wide || board.reading)) resting = setTimeout(() => board.item && store.readDetail(board.item), PAUSE_MS);
    if (board.note !== noted) {
      noted = board.note;
      clearTimeout(noting);
      if (noted) noting = setTimeout(() => (pointer.down || pointer.clear(), noted?.stays ? soon() : say(null)), NOTE_MS);
    }
    if (board.view === "wall" && last !== "wall") store.readScreens();
    last = board.view;
    soon();
  }
  let [noted, last] = [null, "list"];

  // ---- input

  // What is lit: nothing while a build is starting, because clicks do nothing then.
  const lit = (f = frame) => (board.panel?.starting ? null : pointer.hot(f));

  function leave() {
    clearTimeout(still);
    if (pointer.at) pointer.at = null, soon();
  }
  function tapDone() {
    if (!tap) return;
    const { what, timer } = tap;
    clearTimeout(timer);
    tap = pointer.tapped = null;
    board.click(what);
    after();
  }

  // Has the mouse in pixels, once the terminal has said that it can and how big its cells are.
  function measure() {
    if (!pixels || !cell) return;
    if (!input.grid) stdout.write("\x1b[?1016h");
    input.grid = { ...cell, W: stdout.columns, H: stdout.rows };
  }

  function point({ mouse, x, y, outside }) {
    if (!frame) return;
    clearTimeout(still);
    still = setTimeout(leave, STILL_MS);
    if (mouse === "move") {
      const was = lit()?.hit;
      pointer.at = outside ? null : { x, y };
      return void (lit()?.hit !== was && soon());
    }
    if (mouse === "press") return (pressedAt = Date.now()), pointer.press(frame, x, y), soon();
    const moved = pointer.at?.x !== x || pointer.at.y !== y;
    pointer.at = { x, y };
    if (mouse === "drag") return void (moved && (pointer.drag(frame, x, y), soon()));
    if (outside) pointer.at = null;
    const { click, text } = pointer.release(frame) ?? {};
    if (click) tap = { what: click, timer: setTimeout(tapDone, Math.max(0, TAP_MS - (Date.now() - pressedAt))) };
    if (text) act.copy(text);
    after();
  }

  function handle(e) {
    if (e.key === "interrupt") return stop();
    if (e.key || e.mouse || e.wheel || e.paste !== undefined) used(); // not what the terminal answers by itself
    if (tap && (e.key || e.wheel || e.paste !== undefined || e.mouse === "press")) tapDone(), paint();
    if (e.mouse) return point(e);
    if (e.key || e.wheel) {
      const had = pointer.clear();
      if (e.key) leave();
      if (had && e.key === "esc") return board.say(null), after(); // it only takes the selection away
    }
    if (e.key) return board.key(e.key) === "quit" ? stop() : after();
    if (e.paste !== undefined) return board.paste(e.paste), after();
    if (e.wheel) return board.wheel(e.wheel, e.x), soon();
    if (e.image) {
      if (screen.reply(e.image, e.ok)) soon();
    } else if (e.color) {
      found[e.color] = e.value;
      look = { ...look, colors: theme(found) };
      soon();
    } else if (e.cell?.cw && e.cell.ch) {
      let { cw, ch } = (cell = e.cell);
      measure();
      while (ch < 26) [cw, ch] = [cw * 2, ch * 2]; // some terminals give half of a sharp screen's pixels
      look = { ...look, cw, ch };
      ready = true;
      soon();
    } else if (e.pixels) {
      pixels = true;
      measure();
    } else if (e.focus === false) leave();
    else if (e.focus) {
      stdout.write(ASK_COLORS); // the theme may have changed
      used(true);
    }
  }
  stdin.on("data", (data) => {
    clearTimeout(held);
    input.feed(data).forEach(handle);
    held = setTimeout(() => input.flush().forEach(handle), 40);
  });

  // While a pane is being resized each size is drawn. Once it stops, everything is sent again to be sure.
  stdout.on("resize", () => {
    used();
    stdout.write(ASK_CELL);
    measure();
    pointer.clear();
    screen.reset();
    soon();
    clearTimeout(settling);
    settling = setTimeout(() => {
      screen.reset();
      after();
    }, SETTLED_MS);
  });

  // ---- starting and stopping

  // The same command again, for newer code: first as a trial beside this board, then in its place. Taking its place keeps the
  // process id, so nothing around the board notices, and there is never a second process to end.
  const command = [...process.execArgv, ...process.argv.slice(1)];
  const handed = () => ({ REX_TRACKER_STATE: JSON.stringify(board.state()) });
  const updater = new Updater({
    async attempt() {
      if (!process.execve) return "The board was updated. Quit and open it again to use the new version."; // Node 22.15 added it
      const r = await run(process.execPath, command, { env: { ...handed(), REX_TRACKER_TRIAL: "1" }, timeout: TRIAL_MS });
      return r.code === 0 ? null : `The update doesn't start, so this is still the old version. ${reasonIn(r)}`;
    },
    occupied: () => blocked || occupied({ board, pointer, store, running }),
    restart: () => stop(null, () => {
      stdin.setRawMode?.(false); // or the next one would take raw for how the terminal was, and leave it so
      process.execve(process.execPath, [process.argv0, ...command], { ...process.env, ...handed() });
    }),
    failed(problem) {
      log(problem);
      board.say(problem, true, true);
      after();
    },
  });

  const timers = [
    setInterval(() => updater.tick(store.hidden || idle()), 1000), // before the store's, whose reads it waits for
    setInterval(() => store.tick?.(board.view === "wall" && !board.covered), 1000),
    setInterval(() => {
      if (idle() && ++beat % REST_SPIN) return;
      if (!frame?.animated || store.hidden || wanted || blocked) return;
      spin++;
      paint(true);
    }, SPIN_MS),
    setInterval(soon, 60000), // "3m" becomes "4m"
  ];
  // Puts the terminal back, then ends or does `next`.
  function stop(error, next) {
    if (over) return;
    over = true;
    timers.forEach(clearInterval);
    const done = () => {
      if (next) return next();
      if (error) console.error(error);
      process.exit(error ? 1 : 0);
    };
    stdout.write(END, done);
    setTimeout(done, 500); // the terminal may be gone
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop());
  process.on("uncaughtException", (error) => stop(error));
  process.on("unhandledRejection", (error) => stop(error));
  stdin.on("end", () => stop());
  stdin.on("error", () => stop());
  stdout.on("error", () => process.exit(0));

  stdin.setEncoding("utf8");
  stdin.setRawMode?.(true);
  stdout.write(START + ASK_COLORS + ASK_CELL + ASK_PIXELS);
  setTimeout(() => {
    ready = true;
    after();
  }, ANSWER_MS);
  return { board, screen, stop };
}
