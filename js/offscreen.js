// Hosts Stockfish workers for panels on chess.com. Each panel talks to its own
// worker over a port. A worker is kept warm for a while after its panel goes
// away, so clicking around chess.com doesn't reload the engine every time.
const KEEP_WARM_MS = 2 * 60 * 1000;
const threaded = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
const file = threaded ? "engine/stockfish-19.js" : "engine/stockfish-19-lite-single.js";
let spare = null;
let live = 0;
let closeTimer;

function makeSlot() {
  const slot = { worker: new Worker(file), port: null, searching: false };
  slot.worker.onmessage = (e) => {
    const line = String(e.data);
    if (line.startsWith("bestmove")) {
      slot.searching = false;
      if (slot.onIdle) { slot.onIdle(); slot.onIdle = null; return; } // belongs to the previous panel
    }
    if (slot.port && !slot.onIdle) slot.port.postMessage({ line });
  };
  slot.worker.onerror = (e) => slot.port && slot.port.postMessage({ error: e.message || "engine crashed" });
  return slot;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "engine") return;
  clearTimeout(closeTimer);
  live++;
  const slot = spare || makeSlot();
  spare = null;
  slot.port = port;
  const hello = () => slot.port === port && port.postMessage({ hello: true, threaded });

  port.onMessage.addListener(({ cmd }) => {
    if (cmd.startsWith("go")) slot.searching = true;
    slot.worker.postMessage(cmd);
  });
  port.onDisconnect.addListener(() => {
    live--;
    slot.port = null;
    slot.onIdle = null;
    if (spare) slot.worker.terminate();
    else {
      if (slot.searching) slot.worker.postMessage("stop");
      spare = slot;
    }
    if (!live) closeTimer = setTimeout(() => window.close(), KEEP_WARM_MS);
  });

  // A reused worker may still owe the last panel a bestmove; wait for it.
  if (slot.searching) slot.onIdle = hello;
  else hello();
});
