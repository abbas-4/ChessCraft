// Runs Stockfish for the panels on chess.com. However many tabs are open there is
// one engine here, and the panels take turns. The engine closes itself when nobody
// has asked it anything for a while; this page closes when the last panel is gone
// and nothing is being checked. It also checks your newest games by itself, whenever the engine has nothing better to do.
const KEEP_WARM_MS = 2 * 60 * 1000; // so clicking around chess.com doesn't reload it every time
const QUIET_MS = 2000;  // the background waits until nobody has asked anything for this long
const AHEAD = 2;        // how many of your newest games it checks, one after the other
const TRIES = 12;       // times to look for a game that just ended: chess.com can take minutes to list it
const ready = import("./engine.js").then(({ Engine }) => new Engine());
const ports = new Set();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let waiting = []; // [{port, id, fen, opts}], or from the background {bg, done, threads, fen, opts}
let running = null;
let lost = false;
let closeTimer;
let settings;       // what the panels want
let lastAsked = 0;  // when a panel last needed the engine

// Answers from checking games. Open a game that's being checked in the background, and the review starts from there.
const known = new Map(), keyOf = ({ fen, opts }) => `${fen} ${opts.depth}`;

async function next() {
  if (running || !waiting.length) return;
  const job = (running = waiting.shift());
  const engine = await ready;
  const say = (m) => { if (ports.has(job.port)) job.port.postMessage({ id: job.id, ...m }); };
  lost = false;
  let result = null;
  if (!job.off) {
    result = (job.opts.keep && known.get(keyOf(job))) || null;
    if (!result) {
      engine.configure(job.bg ? { threads: job.threads } : settings);
      result = await engine.search(job.fen, job.opts, (lines) => job.off || say({ lines }));
      if (job.opts.keep && result && !result.stopped) known.set(keyOf(job), result);
      if (known.size > 600) known.delete(known.keys().next().value); // a few games' worth
    }
  }
  if (job.bg) job.done(result);
  else { lastAsked = Date.now(); say({ result, lost }); }
  running = null;
  next();
}

// Forget what a panel asked for: it has a new question, pressed stop, or is gone.
function drop(port, tell) {
  const mine = waiting.filter((j) => j.port === port);
  waiting = waiting.filter((j) => j.port !== port);
  if (tell) mine.forEach((j) => port.postMessage({ id: j.id, result: null }));
  if (running?.port === port) halt();
}
async function halt() {
  const job = running;
  job.off = true;
  const engine = await ready;
  if (running === job) engine.stop();
}
function rest() {
  clearTimeout(closeTimer);
  if (!ports.size && !busy) closeTimer = setTimeout(() => window.close(), KEEP_WARM_MS);
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "engine") return;
  clearTimeout(closeTimer);
  ports.add(port);
  let greeted = false;

  port.onMessage.addListener(async (m) => {
    if (m.settings) {
      settings = m.settings;
      const engine = await ready;
      if (greeted) return engine.configure(m.settings);
      greeted = true;
      engine.onLost = () => { lost = true; };
      try {
        await engine.init(m.settings);
        if (ports.has(port)) port.postMessage({ hello: true, threaded: engine.threaded });
      } catch (e) {
        if (ports.has(port)) port.postMessage({ error: String(e.message || e) });
      }
    } else if (m.wake) {
      (await ready).impl?.wake().catch(() => {});
    } else if (m.stop) {
      drop(port, true);
    } else if (m.id) {
      lastAsked = Date.now();
      drop(port, false);
      waiting.push({ port, id: m.id, fen: m.fen, opts: m.opts });
      if (running?.bg) halt(); // you go first
      next();
    }
  });
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    drop(port, false);
    rest();
  });
});

/* ------------------------------------------- your newest games, before you ask for them */
// chess.com's list only has finished games in it, so a game that is still going on can never end up here.
let wanted = null; // what background.js asked for last: { name, since, power, done: game -> FOUND when it was checked }
let busy = false;
const did = new Set(); // checked since this page opened

chrome.runtime.onMessage.addListener((m, from) => {
  if (m.type !== "check-ahead" || from.tab) return; // only from background.js
  if (!m.name) { wanted = null; known.clear(); did.clear(); return; } // "Forget me"
  wanted = { ...m, since: Math.max(m.since || 0, wanted?.since || 0) }; // it may still be looking for the game that just ended
  if (busy) return;
  busy = true;
  clearTimeout(closeTimer);
  ahead().catch((e) => console.error("ChessCraft background check:", e)).finally(() => { busy = false; wanted = null; rest(); });
});

async function ahead() {
  const [{ listGames }, { checkGame, FOUND }, { POWERS }, { odd }, { Chess }] = await Promise.all([import("./account.js"), import("./check.js"), import("./power.js"), import("./odd.js"), import("../lib/chess.js")]);
  const engine = await ready;
  for (let m; wanted && wanted !== m;) { // another game ended meanwhile: start over with the newest. What was found is kept
    m = wanted;
    const off = () => wanted !== m, threads = POWERS[Math.min(m.power ?? 1, 1)].threads; // never more than Balanced
    let games = [];
    for (let n = 1; !off() && n <= TRIES; n++) {
      const r = await listGames(m.name);
      if (r.ok && (!m.since || r.games[0]?.when > m.since)) { games = r.games.slice(0, AHEAD); break; }
      for (let s = 0; s < n * 5 && !off(); s++) await wait(1000); // 5 seconds, then 10, 15 …
    }
    for (const g of games) {
      const key = g.id + g.color;
      if (off() || m.done[key] === FOUND || did.has(key)) continue;
      let moves = [];
      try { const c = new Chess(); c.loadPgn(g.pgn); moves = c.history({ verbose: true }); } catch {}
      if (!moves.length || odd(moves[0].before)) continue;
      await engine.init({ threads }); // starts it if it isn't running
      const found = await checkGame(moves, g.color, (fen, opts) => search({ bg: true, threads, fen, opts }, off));
      if (!found) break;
      did.add(key);
      chrome.runtime.sendMessage({ type: "checked", name: m.name, key, found }).catch(() => {}); // there's no storage in here
    }
  }
}

// One search for the background. A panel that needs the engine goes first, and so does the full page, which has its own.
async function search(job, off) {
  const tab = async () => (await navigator.locks.query()).held.some((l) => l.name === "chesscraft-search");
  while (!off()) {
    const hit = known.get(keyOf(job));
    if (hit) return hit;
    if (running || waiting.length || Date.now() - lastAsked < QUIET_MS || (await tab())) { await wait(200); continue; }
    const one = { ...job }, result = await new Promise((done) => { one.done = done; waiting.push(one); next(); });
    if (!one.off) return result; // null: the engine is gone
  }
  return null;
}
