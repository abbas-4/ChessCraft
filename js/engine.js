// Thin UCI wrapper around the Stockfish WASM worker. In a full tab the worker
// runs right here; in the chess.com panel it runs in the offscreen page.
// One search runs at a time; starting a new one stops the old one first.

export class Engine {
  constructor() {
    this.post = null;       // sends a UCI command to the engine
    this.flavor = null;
    this.waiters = [];      // [{test, resolve}]
    this.current = null;    // running search job
    this.queued = null;     // next search job
    this.options = {};
    this.onStatus = () => {};
    this.onLost = () => {}; // the offscreen engine went away
  }

  async init({ threads, hash } = {}, remote = false) {
    this.onStatus("Loading engine…");
    const threaded = remote ? await this._connectRemote() : this._startLocal();
    this.flavor = threaded ? "Stockfish 19 (full NNUE, multi-threaded)" : "Stockfish 19 lite (single-threaded fallback)";
    this.threaded = threaded;
    this._send("uci");
    await this._wait((l) => l === "uciok");
    this.maxThreads = threaded ? Math.max(1, navigator.hardwareConcurrency || 4) : 1;
    await this.configure({ threads, hash });
    this.onStatus("ready");
  }

  _startLocal() {
    const threaded = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
    const worker = new Worker(threaded ? "engine/stockfish-19.js" : "engine/stockfish-19-lite-single.js");
    worker.onmessage = (e) => this._line(String(e.data));
    worker.onerror = (e) => this.onStatus("Engine error: " + (e.message || e));
    this.post = (cmd) => worker.postMessage(cmd);
    return threaded;
  }

  async _connectRemote() {
    const r = await chrome.runtime.sendMessage({ type: "engine-host" });
    if (!r || !r.ok) throw new Error((r && r.error) || "couldn't start");
    return new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: "engine" });
      port.onMessage.addListener((m) => {
        if (m.hello) { this.post = (cmd) => port.postMessage({ cmd }); resolve(m.threaded); }
        else if (m.error) this.onStatus("Engine error: " + m.error);
        else this._line(m.line);
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        reject(new Error("engine closed"));
        this.post = null;
        const jobs = [this.current, this.queued];
        this.current = this.queued = null;
        this.waiters = [];
        jobs.forEach((j) => j && j.resolve(null));
        this.onLost();
      });
    });
  }

  async configure({ threads, hash }) {
    if (threads && this.threaded) this.setOption("Threads", Math.min(threads, this.maxThreads));
    if (hash) this.setOption("Hash", hash);
    await this.isReady();
  }

  setOption(name, value) {
    this.options[name] = value;
    this._send(`setoption name ${name} value ${value}`);
  }

  async isReady() {
    this._send("isready");
    await this._wait((l) => l === "readyok");
  }

  newGame() {
    this._send("ucinewgame");
  }

  // Search a position. opts: {multipv, depth, movetime, infinite, strength}
  // onInfo(lines) is called as analysis improves. Resolves {bestmove, lines} or null if superseded.
  search(fen, opts = {}, onInfo = null) {
    return new Promise((resolve) => {
      const job = { fen, opts, onInfo, resolve, lines: [], stopped: false };
      if (this.current) {
        if (this.queued) this.queued.resolve(null);
        this.queued = job;
        if (!this.current.stopped) {
          this.current.stopped = true;
          this._send("stop");
        }
      } else {
        this._start(job);
      }
    });
  }

  stop() {
    if (this.queued) { this.queued.resolve(null); this.queued = null; }
    if (this.current && !this.current.stopped) {
      this.current.stopped = true;
      this._send("stop");
    }
  }

  get busy() { return !!this.current; }

  _start(job) {
    this.current = job;
    const o = job.opts;
    const s = o.strength;
    if (s && s.limit) {
      this._send("setoption name UCI_LimitStrength value true");
      this._send(`setoption name UCI_Elo value ${s.elo}`);
    } else {
      this._send("setoption name UCI_LimitStrength value false");
      this._send("setoption name Skill Level value 20");
    }
    this._send(`setoption name MultiPV value ${o.multipv || 1}`);
    this._send(`position fen ${job.fen}`);
    job.turn = job.fen.split(" ")[1];
    let go = "go";
    if (o.infinite) go += " infinite";
    else {
      if (o.depth) go += ` depth ${o.depth}`;
      if (o.movetime) go += ` movetime ${o.movetime}`;
      if (o.nodes) go += ` nodes ${o.nodes}`;
    }
    this._send(go);
  }

  _line(line) {
    for (let i = 0; i < this.waiters.length; i++) {
      if (this.waiters[i].test(line)) {
        const w = this.waiters.splice(i, 1)[0];
        w.resolve(line);
        break;
      }
    }
    const job = this.current;
    if (!job) return;
    if (line.startsWith("info") && line.includes(" pv ")) {
      const info = parseInfo(line, job.turn);
      if (!info) return;
      job.lines[info.multipv - 1] = info;
      if (info.multipv === 1) job.lines.length = Math.max(1, job.lines.length);
      if (job.onInfo && !job.stopped) job.onInfo(job.lines.filter(Boolean));
    } else if (line.startsWith("info") && line.includes(" score ") && !line.includes(" pv")) {
      // terminal position (mate / stalemate): engine reports a score with no PV
      job.lines = [parseInfo(line, job.turn)];
    } else if (line.startsWith("bestmove")) {
      const parts = line.split(" ");
      const result = { bestmove: parts[1] === "(none)" ? null : parts[1], lines: job.lines.filter(Boolean), stopped: job.stopped };
      this.current = null;
      const next = this.queued;
      this.queued = null;
      // A stopped job that was superseded resolves null; a user-stopped one still returns its result.
      job.resolve(next ? null : result);
      if (next) this._start(next);
    }
  }

  _send(cmd) { if (this.post) this.post(cmd); }

  _wait(test) {
    return new Promise((resolve) => this.waiters.push({ test, resolve }));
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
