// Runs Stockfish and answers one question at a time. In a full tab the engine
// lives right here (Local). The chess.com panel can't run it, so it asks the
// offscreen page, which runs one Local engine for every panel (Link).
//
// Kind to the computer: a search always ends, only one runs at a time across the
// whole extension, and an engine nobody has used for a while is closed to give
// its memory back. It starts again by itself on the next search.
const IDLE_MS = 2 * 60 * 1000;   // close the engine after this long without a search
const LONGEST_MS = 60 * 1000;    // no search runs longer than this, whatever was asked
const STOP_RETRY_MS = 500;       // ask again if "stop" didn't work, then pull the plug
const STOP_TRIES = 8;
// Finish early once the answer has stopped changing (see settled() below).
const SETTLE = { depth: 16, same: 4, ms: 600, mateDepth: 10, mateSame: 3 };

export class Engine {
  constructor() {
    this.impl = null;
    this.flavor = null;
    this.threaded = false;
    this.maxThreads = 1;
    this.onStatus = () => {};
    this.onLost = () => {}; // the engine died and couldn't be brought back
  }

  // Rejects if the engine can't start. Safe to call again.
  async init(settings = {}, remote = false) {
    this.onStatus("Loading engine…");
    this.impl ||= remote ? new Link() : new Local();
    this.impl.onLost = () => this.onLost();
    this.impl.configure(settings);
    this.threaded = await this.impl.wake();
    this.flavor = this.threaded ? "Stockfish 19 (full NNUE, multi-threaded)" : "Stockfish 19 lite (single-threaded fallback)";
    this.maxThreads = this.threaded ? Math.max(1, navigator.hardwareConcurrency || 4) : 1;
    this.onStatus("ready");
  }

  // Takes effect from the next search. Never wakes a sleeping engine.
  async configure(settings) { this.impl?.configure(settings); }

  // Search a position. opts: {multipv, depth, movetime, nodes, infinite, strength, searchmoves, settle}
  // settle: true finishes as soon as the answer stops changing (or an object that
  // overrides some of SETTLE). onInfo(lines) is called as the analysis improves.
  // Resolves {bestmove, lines, stopped, settled}, or null if it was replaced by a
  // newer search, stopped before it began, or the engine was lost.
  search(fen, opts = {}, onInfo = null) {
    return this.impl ? this.impl.search(fen, opts, onInfo) : Promise.resolve(null);
  }

  stop() { this.impl?.stop(); }
  get busy() { return !!this.impl?.busy; }
}

/* ------------------------------------------------ the engine itself, in a worker */
class Local {
  constructor() {
    this.worker = null;
    this.booting = null;
    this.settings = { threads: 1, hash: 64 };
    this.applied = {};      // what the running worker was last told
    this.waiters = [];      // [{line, resolve, reject}]
    this.current = null;    // the search in progress (perhaps still waiting for the engine to load)
    this.queued = null;     // the one after it
    this.crashes = 0;
    this.onLost = () => {};
    this.threaded = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
    // Leaving the page: let go of the processor and the memory at once, even if
    // Chrome keeps the page around for the back button.
    addEventListener("pagehide", () => { this.stop(); this._close(); });
  }

  get busy() { return !!this.current; }

  configure({ threads, hash } = {}) {
    if (threads) this.settings.threads = Math.min(threads, Math.max(1, navigator.hardwareConcurrency || 4));
    if (hash) this.settings.hash = hash;
    if (!this.current && !this.waiters.length && this._tooBig()) this._close();
  }
  // WebAssembly memory can grow but never shrink, so using less means starting over.
  _tooBig() { return !!this.worker && !this.booting && this.applied.hash > this.settings.hash; }

  async wake() {
    if (!this.worker || this.booting) await this._ready();
    if (!this.current) this._rest();
    return this.threaded;
  }

  // Loads the engine if needed and gives it the latest settings.
  async _ready() {
    if (this._tooBig()) this._close();
    if (!this.worker) {
      if (this.crashes >= 3) throw new Error("the engine keeps crashing");
      const boot = (this.booting = this._boot());
      const done = () => { if (this.booting === boot) this.booting = null; };
      boot.then(done, done);
    }
    if (this.booting) await this.booting;
    const { threads, hash } = this.settings;
    if (this.threaded && threads !== this.applied.threads) this._send(`setoption name Threads value ${(this.applied.threads = threads)}`);
    if (hash !== this.applied.hash) this._send(`setoption name Hash value ${(this.applied.hash = hash)}`);
    await this._ask("isready", "readyok");
  }

  _boot() {
    const worker = (this.worker = new Worker(this.threaded ? "engine/stockfish-19.js" : "engine/stockfish-19-lite-single.js"));
    this.applied = {};
    worker.onmessage = (e) => this._line(String(e.data));
    worker.onerror = (e) => this._crashed(e.message || "engine error");
    return this._ask("uci", "uciok");
  }

  // Ends the worker (and all its threads) now. Anything waiting on it is told.
  _close(why = "engine closed") {
    clearTimeout(this.restTimer);
    if (!this.worker) return;
    this.worker.onmessage = this.worker.onerror = null;
    this.worker.terminate();
    this.worker = this.booting = null;
    this.waiters.splice(0).forEach((w) => w.reject(new Error(why)));
    const job = this.current;
    if (job?.going) this._finish(job, job.stopped || job.settled ? this._result(job, job.lines[0]?.pv[0] || null) : null);
  }

  // The worker died. Try the search once more on a fresh one before giving up.
  _crashed(why) {
    console.error("ChessCraft engine:", why);
    this.crashes++;
    clearTimeout(this.crashTimer);
    this.crashTimer = setTimeout(() => { this.crashes = 0; }, 60000);
    const job = this.current;
    if (job?.going && !job.stopped && !job.retried) {
      this._unplug(job);
      Object.assign(job, { retried: true, going: false, settled: false, lines: [], full: null, seen: null });
      this._close(why);
      this._run(job);
    } else {
      const lost = job?.going && !job.stopped;
      this._close(why);
      if (lost) this.onLost();
    }
  }

  // Start the countdown to closing an engine nobody is using.
  _rest() {
    clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => { if (!this.current && !this.booting) this._close(); }, IDLE_MS);
  }

  search(fen, opts, onInfo) {
    return new Promise((resolve) => {
      const job = { fen, opts, onInfo, resolve, lines: [], turn: fen.split(" ")[1], stopped: false, settled: false, going: false };
      const old = this.current;
      if (old?.going) { // the new one starts when the old one says "bestmove"
        this.queued?.resolve(null);
        this.queued = job;
        old.stopped = true;
        return this._halt(old);
      }
      this.current = job;
      if (old) this._drop(old);
      this._run(job);
    });
  }

  stop() {
    const job = this.current;
    this.queued?.resolve(null);
    this.queued = null;
    if (!job) return;
    job.stopped = true;
    if (job.going) return this._halt(job);
    this.current = null; // still loading or waiting its turn: it never starts
    this._drop(job);
    this._rest();
  }

  _drop(job) { this._unplug(job); job.resolve(null); }

  async _run(job) {
    clearTimeout(this.restTimer);
    try {
      await this._turn(job);
      if (this.current !== job) return this._unplug(job);
      await this._ready();
    } catch (e) {
      if (this.current !== job) return this._unplug(job);
      console.error("ChessCraft engine:", e);
      this._finish(job, null);
      return this.onLost();
    }
    if (this.current !== job) return this._unplug(job);
    // From here to "go" nothing can get in between, and "going" stays true until
    // the engine has said "bestmove" or been closed. So two can never overlap.
    const o = job.opts, s = o.strength;
    if (s && s.limit) {
      this._send("setoption name UCI_LimitStrength value true");
      this._send(`setoption name UCI_Elo value ${s.elo}`);
    } else {
      this._send("setoption name UCI_LimitStrength value false");
      this._send("setoption name Skill Level value 20");
    }
    this._send(`setoption name MultiPV value ${o.multipv || 1}`);
    this._send(`position fen ${job.fen}`);
    let go = "go";
    if (o.infinite) go += " infinite";
    else {
      if (o.depth) go += ` depth ${o.depth}`;
      if (o.movetime) go += ` movetime ${o.movetime}`;
      if (o.nodes) go += ` nodes ${o.nodes}`;
    }
    if (o.searchmoves?.length) go += ` searchmoves ${o.searchmoves.join(" ")}`; // has to come last
    job.going = true;
    job.t0 = performance.now();
    const longest = !o.infinite && o.movetime ? Math.min(o.movetime + 3000, LONGEST_MS) : LONGEST_MS;
    job.limit = setTimeout(() => { job.settled = true; this._halt(job); }, longest);
    this._send(go);
  }

  // Wait until no other page of the extension (full tab or panels) is searching.
  // The browser gives the turn back by itself if a page goes away while it has it.
  _turn(job) {
    if (!navigator.locks) return;
    return new Promise((resolve, reject) => {
      navigator.locks.request("chesscraft-search", () => new Promise((giveBack) => {
        job.giveBack = giveBack;
        resolve();
      })).catch(reject);
    });
  }
  _unplug(job) {
    clearTimeout(job.limit);
    clearInterval(job.nag);
    job.giveBack?.();
    job.giveBack = job.nag = null;
  }

  // Tell the engine to stop, and make sure it does.
  _halt(job) {
    if (job.nag || !job.going) return;
    this._send("stop");
    let tries = 0;
    job.nag = setInterval(() => (++tries < STOP_TRIES ? this._send("stop") : this._close("engine wouldn't stop")), STOP_RETRY_MS);
  }

  _result(job, bestmove) {
    // Being cut off can leave half-measured lines. Prefer the last full set, if
    // it has the same best move.
    const cut = job.lines.some((x) => x.bound) && job.full?.[0].pv[0] === bestmove;
    return { bestmove, lines: cut ? job.full : job.lines.filter(Boolean), stopped: job.stopped, settled: job.settled };
  }

  _finish(job, result) {
    this._unplug(job);
    job.going = false;
    const next = this.queued;
    this.queued = null;
    this.current = next;
    // A search that was replaced gives null; one the user stopped still gives its result.
    job.resolve(next ? null : result);
    if (next) this._run(next);
    else this._rest();
  }

  _line(line) {
    const w = this.waiters.findIndex((x) => x.line === line);
    if (w >= 0) return this.waiters.splice(w, 1)[0].resolve();
    const job = this.current;
    if (!job?.going) return;
    if (line.startsWith("bestmove")) {
      const move = job.answer || line.split(" ")[1];
      this.crashes = 0;
      this._finish(job, this._result(job, move === "(none)" ? null : move));
    } else if (line.startsWith("info") && line.includes(" score ") && !job.answer) {
      const info = parseInfo(line, job.turn);
      // no moves listed: the game is already over here (mate or stalemate)
      if (!info.pv.length) { job.lines = [info]; return; }
      job.lines[info.multipv - 1] = info;
      if (info.multipv < job.lines.length) return; // wait for the whole set, so lines never disagree
      if (!job.lines.some((x) => x.bound)) job.full = job.lines.filter(Boolean);
      else if (job.full) return; // only a "better than" or "worse than" so far
      if (job.onInfo && !job.stopped) job.onInfo(job.lines.filter(Boolean));
      if (job.opts.settle && !job.stopped && !job.settled && settled(job)) {
        job.settled = true;
        if (!job.opts.strength?.limit) job.answer = job.lines[0].pv[0]; // nothing after this counts
        this._halt(job);
      }
    }
  }

  _send(cmd) { this.worker?.postMessage(cmd); }
  _ask(cmd, line) {
    return new Promise((resolve, reject) => {
      this.waiters.push({ line, resolve, reject });
      this._send(cmd);
    });
  }
}

// Has the answer stopped changing? Looks once at each finished depth: the same
// moves in the same order for several depths in a row, or the same forced mate.
function settled(job) {
  const l = job.lines, top = l[0], d = top?.depth;
  const seen = (job.seen ||= { depth: 0, order: "", same: 0, mate: "", mateSame: 0 });
  if (!top || d <= seen.depth || l.some((x) => x.depth !== d || x.bound)) return false;
  const rule = { ...SETTLE, ...job.opts.settle };
  const order = l.map((x) => x.pv[0]).join(" ");
  const mate = top.mate === null ? "" : top.pv[0] + top.mate;
  seen.depth = d;
  seen.same = order === seen.order ? seen.same + 1 : 1;
  seen.mateSame = !mate ? 0 : mate === seen.mate ? seen.mateSame + 1 : 1;
  seen.order = order;
  seen.mate = mate;
  if (seen.mateSame >= rule.mateSame && d >= rule.mateDepth) return true;
  return seen.same >= rule.same && d >= rule.depth && performance.now() - job.t0 >= rule.ms;
}

/* ------------------------------------------- the panel's line to the offscreen page */
class Link {
  constructor() {
    this.port = null;
    this.linking = null;
    this.settings = {};
    this.job = null;
    this.ids = 0;
    this.onLost = () => {};
    addEventListener("pagehide", () => { // the other side stops the search when the line drops
      this.port?.disconnect();
      this.port = null;
      this._done(null);
    });
  }

  get busy() { return !!this.job; }

  configure({ threads, hash } = {}) {
    if (threads) this.settings.threads = threads;
    if (hash) this.settings.hash = hash;
    this.port?.postMessage({ settings: this.settings });
  }

  wake() {
    if (this.port) return Promise.resolve(this.threaded);
    // Try twice: the offscreen page may have been closing just as we called.
    return (this.linking ||= this._connect().catch((e) => { if (e.dropped) return this._connect(); throw e; })
      .finally(() => { this.linking = null; }));
  }

  async _connect() {
    const r = await chrome.runtime.sendMessage({ type: "engine-host" });
    if (!r || !r.ok) throw new Error((r && r.error) || "couldn't start");
    return new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: "engine" });
      port.onMessage.addListener((m) => {
        if (m.hello) { this.port = port; this.threaded = m.threaded; resolve(m.threaded); }
        else if (m.error) { port.disconnect(); reject(new Error(m.error)); }
        else if (m.id !== this.job?.id) return; // about a search we've moved on from
        else if (m.lines) this.job.onInfo?.(m.lines);
        else { const lost = m.lost && !this.job.stopped; this._done(m.result); if (lost) this.onLost(); }
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        reject(Object.assign(new Error("engine closed"), { dropped: true }));
        if (this.port !== port) return;
        this.port = null;
        const job = this.job;
        if (!job) return; // nothing was running: the next search reconnects
        if (job.stopped) return this._done(null);
        if (!job.retried) { job.retried = true; job.sent = false; return this._ask(job); }
        this._done(null);
        this.onLost();
      });
      port.postMessage({ settings: this.settings });
    });
  }

  search(fen, opts, onInfo) {
    return new Promise((resolve) => {
      this._done(null);
      this.job = { id: ++this.ids, fen, opts, onInfo, resolve, stopped: false };
      this._ask(this.job);
    });
  }

  async _ask(job) {
    try { await this.wake(); }
    catch (e) {
      if (this.job !== job) return;
      console.error("ChessCraft engine:", e);
      this._done(null);
      return this.onLost();
    }
    if (this.job !== job || !this.port) return;
    job.sent = true;
    this.port.postMessage({ id: job.id, fen: job.fen, opts: job.opts });
  }

  stop() {
    if (!this.job || this.job.stopped) return;
    this.job.stopped = true;
    if (!this.job.sent) return this._done(null); // still connecting: it never starts
    this.job.onInfo = null;
    this.port.postMessage({ stop: true });
  }

  _done(result) {
    const job = this.job;
    this.job = null;
    job?.resolve(result);
  }
}

// Parse a UCI info line. Scores are converted to White's point of view.
export function parseInfo(line, turn) {
  const t = line.split(" ");
  const info = { multipv: 1, depth: 0, cp: null, mate: null, pv: [], nps: 0, nodes: 0 };
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case "depth": info.depth = +t[++i]; break;
      case "seldepth": info.seldepth = +t[++i]; break;
      case "multipv": info.multipv = +t[++i]; break;
      case "nodes": info.nodes = +t[++i]; break;
      case "nps": info.nps = +t[++i]; break;
      case "time": info.time = +t[++i]; break;
      case "score":
        if (t[i + 1] === "cp") info.cp = +t[i + 2];
        else if (t[i + 1] === "mate") info.mate = +t[i + 2];
        i += 2;
        if (t[i + 1] === "lowerbound" || t[i + 1] === "upperbound") { info.bound = t[i + 1]; i++; }
        break;
      case "pv": info.pv = t.slice(i + 1); i = t.length; break;
    }
  }
  if (turn === "b") {
    if (info.cp !== null) info.cp = -info.cp;
    if (info.mate !== null) info.mate = -info.mate;
  }
  return info;
}

// Win probability for White (0-100) from a centipawn score (lichess model).
export function winPercent(cp, mate) {
  if (mate !== null && mate !== undefined) return mate > 0 ? 100 : mate < 0 ? 0 : 50;
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function formatScore(cp, mate) {
  if (mate !== null && mate !== undefined) {
    if (mate === 0) return "#";
    return (mate > 0 ? "M" : "-M") + Math.abs(mate);
  }
  if (cp === null || cp === undefined) return "–";
  const v = cp / 100;
  return (v > 0 ? "+" : "") + v.toFixed(2);
}
