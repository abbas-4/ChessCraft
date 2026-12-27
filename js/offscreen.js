// Runs Stockfish for the panels on chess.com. However many tabs are open there is
// one engine here, and the panels take turns. The engine closes itself when nobody
// has asked it anything for a while; this page closes when the last panel is gone.
const KEEP_WARM_MS = 2 * 60 * 1000; // so clicking around chess.com doesn't reload it every time
const ready = import("./engine.js").then(({ Engine }) => new Engine());
const ports = new Set();
let waiting = []; // [{port, id, fen, opts}]
let running = null;
let lost = false;
let closeTimer;

async function next() {
  if (running || !waiting.length) return;
  const job = (running = waiting.shift());
  const engine = await ready;
  const say = (m) => { if (ports.has(job.port)) job.port.postMessage({ id: job.id, ...m }); };
  lost = false;
  const result = job.off ? null : await engine.search(job.fen, job.opts, (lines) => job.off || say({ lines }));
  say({ result, lost });
  running = null;
  next();
}

// Forget what a panel asked for: it has a new question, pressed stop, or is gone.
async function drop(port, tell) {
  const mine = waiting.filter((j) => j.port === port);
  waiting = waiting.filter((j) => j.port !== port);
  if (tell) mine.forEach((j) => port.postMessage({ id: j.id, result: null }));
  const job = running;
  if (job?.port !== port) return;
  job.off = true;
  const engine = await ready;
  if (running === job) engine.stop();
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "engine") return;
  clearTimeout(closeTimer);
  ports.add(port);
  let greeted = false;

  port.onMessage.addListener(async (m) => {
    if (m.settings) {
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
      drop(port, false);
      waiting.push({ port, id: m.id, fen: m.fen, opts: m.opts });
      next();
    }
  });
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    drop(port, false);
    if (!ports.size) closeTimer = setTimeout(() => window.close(), KEEP_WARM_MS);
  });
});
