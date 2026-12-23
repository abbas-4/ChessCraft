// ChessCraft panel for chess.com: a small window in the corner you can move,
// resize or minimize. It switches itself off while a game against another
// person is in progress. It reads two things from the page: whether such a game
// is going on, and the signed-in player's name, so that ChessCraft can list
// their finished games. It never reads the board or the moves, and it never sends the
// page anything.
(() => {
  const TAG = "chesscraft-panel";
  // Left over from before an extension update. That old copy still runs, so tell it
  // that its frame is gone, or it would go on trying to talk to it.
  const old = document.querySelector(TAG);
  old?.shadowRoot?.querySelector("iframe")?.classList.remove("ready");
  old?.remove();

  const ORIGIN = chrome.runtime.getURL("").replace(/\/$/, "");
  const GAP = 16, MIN_W = 340, MIN_H = 560;
  const DEFAULT = { open: true, right: GAP, bottom: GAP, w: 440, h: 724 };
  let state = { ...DEFAULT };
  let paused = false;
  let frame = null;
  let gameOver = false; // a game just ended and the panel hasn't been told yet

  const host = document.createElement(TAG);
  const root = host.attachShadow({ mode: "open" });
  const icon = (d) => `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .win, .pill, .note {
        position: fixed; z-index: 2147483000; color: #fff;
        font: 600 14px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, Helvetica, Arial, sans-serif;
      }
      [hidden] { display: none !important; }
      .win {
        display: flex; flex-direction: column; overflow: hidden; background: #262522; border-radius: 10px;
        box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 14px 44px rgba(0,0,0,.55);
      }
      .bar { flex: none; display: flex; align-items: center; height: 44px; padding: 0 6px 0 10px; background: #1f1e1b; cursor: grab; user-select: none; touch-action: none; }
      .moving .bar { cursor: grabbing; }
      .moving iframe { pointer-events: none; }
      .logo { width: 22px; height: 22px; margin-right: 8px; pointer-events: none; }
      button { font: inherit; color: #a7a6a2; background: none; border: 0; cursor: pointer; padding: 0; }
      button:focus-visible { outline: 2px solid #81b64c; outline-offset: -2px; }
      .title { font-size: 16px; font-weight: 700; white-space: nowrap; pointer-events: none; }
      .txt { height: 36px; padding: 0 10px; border-radius: 6px; }
      .txt:hover:not(:disabled) { background: #3a3835; color: #fff; }
      .txt:disabled { opacity: .4; cursor: default; }
      .grow { flex: 1; align-self: stretch; }
      .ic { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 6px; }
      .ic:hover { background: #3a3835; color: #fff; }
      .body { position: relative; flex: 1; min-height: 0; }
      iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; opacity: 0; color-scheme: dark; }
      iframe.ready { opacity: 1; }
      .rz { position: absolute; touch-action: none; }
      .n, .s { left: 10px; right: 10px; height: 6px; cursor: ns-resize; } .n { top: 0; } .s { bottom: 0; }
      .e, .w { top: 10px; bottom: 10px; width: 6px; cursor: ew-resize; } .e { right: 0; } .w { left: 0; }
      .nw, .ne, .sw, .se { width: 14px; height: 14px; }
      .nw { left: 0; top: 0; cursor: nwse-resize; } .se { right: 0; bottom: 0; cursor: nwse-resize; }
      .ne { right: 0; top: 0; cursor: nesw-resize; } .sw { left: 0; bottom: 0; cursor: nesw-resize; }
      .pill {
        right: ${GAP}px; bottom: ${GAP}px; width: 48px; height: 48px; border-radius: 12px; background: #262522;
        display: grid; place-items: center; box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 6px 20px rgba(0,0,0,.45);
      }
      .pill:hover { background: #3a3835; }
      .pill img { width: 30px; height: 30px; display: block; }
      .pill.paused img { filter: grayscale(1); opacity: .5; }
      .note { right: ${GAP}px; bottom: ${GAP + 58}px; width: 250px; padding: 12px 14px; border-radius: 10px; background: #262522; font-weight: 400; color: #d5d4d1; box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 6px 20px rgba(0,0,0,.45); }
      .note b { display: block; color: #fff; margin-bottom: 3px; }
    </style>
    <div class="win" role="dialog" aria-label="ChessCraft" hidden>
      <div class="bar" title="Drag to move. Double-click to put it back in the corner.">
        <img class="logo" alt="" src="${ORIGIN}/icons/icon48.png">
        <button class="ic" data-press="back" aria-label="Back to start" hidden>${icon('<path d="M12.5 4l-6 6 6 6"/>')}</button>
        <span class="title">ChessCraft</span>
        <span class="grow"></span>
        <button class="txt" data-press="undo" hidden>Undo</button>
        <button class="txt" data-press="flip" hidden>Flip</button>
        <button class="ic" data-press="gear" title="Settings" aria-label="Settings">${icon('<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>')}</button>
        <button class="ic" data-do="full" title="Open full size in a tab" aria-label="Open full size in a tab">${icon('<path d="M11.5 4H16v4.5M16 4l-6 6M8 5H4v11h11v-4"/>')}</button>
        <button class="ic" data-do="min" title="Minimize" aria-label="Minimize">${icon('<path d="M4.5 10h11"/>')}</button>
      </div>
      <div class="body"></div>
      ${["n", "s", "e", "w", "nw", "ne", "sw", "se"].map((d) => `<div class="rz ${d}" data-rz="${d}"></div>`).join("")}
    </div>
    <button class="pill" aria-label="Open ChessCraft" hidden><img alt="" src="${ORIGIN}/icons/icon48.png"></button>
    <div class="note" role="status" hidden><b>Paused during your game</b>ChessCraft turned itself off and comes back when the game is over, because using an engine in a live game breaks chess.com’s rules. This note is from ChessCraft. Nothing was sent to chess.com.</div>`;
  const q = (s) => root.querySelector(s);
  const win = q(".win"), pill = q(".pill"), note = q(".note"), bar = q(".bar");

  // ---- is a game against a person in progress on this page?
  const FINISHED = ".result-row .game-result, .game-review-buttons-component, .player-game-over-component, .game-over-modal-shell-container";
  function liveGame() {
    const p = location.pathname.replace(/^\/[a-z]{2}(-[A-Z]{2})?(?=\/)/, "");
    if (/^\/(game|play)\/(computer|coach)/.test(p)) return false;
    if (document.querySelector(FINISHED)) return false;
    if (/^\/(game|live|puzzles\/battle)(\/|$)/.test(p)) return true;
    return /^\/play(\/|$)/.test(p) && !!document.querySelector('[class*="resign" i], [aria-label*="resign" i], .main-line-row');
  }

  // Same pages as above, for noticing that a game ended rather than was left.
  const onGamePage = () => /^(\/[a-z]{2}(-[A-Z]{2})?)?\/(game|live|play)(\/(?!computer|coach)|$)/.test(location.pathname);

  // ---- who is signed in
  function myName() {
    if (document.documentElement.classList.contains("user-logged-out")) return "";
    // The sidebar's own profile link is on every page. The avatar is only known
    // to be yours on the home page; elsewhere it could be somebody else's.
    const a = document.querySelector('a[data-user-activity-key="profile"][href*="/member/"]')
      || (/^(\/[a-z]{2}(-[A-Z]{2})?)?\/home\/?$/.test(location.pathname) && document.querySelector('a.profile-avatar[href*="/member/"]'));
    return a ? /\/member\/([\w-]+)\/?(?:[?#]|$)/.exec(a.getAttribute("href"))?.[1] || "" : "";
  }
  let seen = "";
  async function noteName() {
    const name = myName();
    if (!name || name === seen) return;
    seen = name; // look in storage once per name, not on every tick
    try {
      const me = (await chrome.storage.local.get("sfl.me"))["sfl.me"];
      if (me?.auto === false || me?.name?.toLowerCase() === name.toLowerCase()) return;
      await chrome.storage.local.set({ "sfl.me": { name, auto: true } });
    } catch { /* the extension was just updated or removed */ }
  }
  // Forgetting the typed-in name goes back to the signed-in one.
  chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch["sfl.me"] && !ch["sfl.me"].newValue) seen = ""; });

  // ---- layout
  function place() {
    const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
    const w = Math.min(Math.max(state.w, MIN_W), vw - 8), h = Math.min(Math.max(state.h, MIN_H), vh - 8);
    const right = Math.min(Math.max(state.right, 4), Math.max(4, vw - w - 4));
    const bottom = Math.min(Math.max(state.bottom, 4), Math.max(4, vh - h - 4));
    Object.assign(win.style, { width: w + "px", height: h + "px", right: right + "px", bottom: bottom + "px" });
    return { w, h, right, bottom };
  }
  const save = () => chrome.runtime?.id && chrome.storage.local.set({ panel: state });

  function post(msg) { if (frame?.classList.contains("ready")) frame.contentWindow?.postMessage({ sfl: true, ...msg }, ORIGIN); }
  function mount() {
    if (frame) return;
    frame = document.createElement("iframe");
    frame.src = ORIGIN + "/app.html?panel";
    frame.allow = "clipboard-write; display-capture";
    frame.title = "ChessCraft";
    q(".body").append(frame);
  }
  function unmount() { frame?.remove(); frame = null; }

  function render() {
    if (!host.isConnected || !chrome.runtime?.id) return; // an old copy, from before the extension was reloaded
    const show = state.open && !paused;
    win.hidden = !show;
    pill.hidden = show;
    pill.classList.toggle("paused", paused);
    pill.title = paused ? "ChessCraft is paused during your game" : "Open ChessCraft";
    if (!paused) note.hidden = true;
    if (paused) unmount(); // removing the frame also stops the engine
    if (show) { place(); if (document.visibilityState === "visible") mount(); }
    post({ type: "visible", value: show });
  }
  function setOpen(v) { state.open = v; save(); render(); }

  // ---- what you press on the panel stays on the panel, and out of the page's own click tracking
  for (const t of ["click", "dblclick", "auxclick", "contextmenu", "pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "touchstart", "touchend", "keydown", "keyup", "keypress", "focusin", "focusout"])
    host.addEventListener(t, (e) => e.stopPropagation(), { passive: true });

  // ---- header buttons
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.press) post({ type: "press", value: b.dataset.press });
    else if (b.dataset.do === "min") setOpen(false);
    else if (b.dataset.do === "full") post({ type: "full" });
  });
  pill.addEventListener("click", () => {
    if (paused) note.hidden = !note.hidden;
    else setOpen(true);
  });

  // ---- drag and resize
  function track(e, onMove) {
    const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY, from = place();
    el.setPointerCapture(e.pointerId);
    win.classList.add("moving");
    const move = (ev) => { onMove(ev.clientX - x0, ev.clientY - y0, from); place(); };
    const done = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("lostpointercapture", done);
      win.classList.remove("moving");
      Object.assign(state, place());
      save();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", done);
  }
  bar.addEventListener("pointerdown", (e) => {
    if (e.button || e.target.closest("button")) return;
    track(e, (dx, dy, f) => { state.right = f.right - dx; state.bottom = f.bottom - dy; });
  });
  bar.addEventListener("dblclick", (e) => {
    if (e.target.closest("button")) return;
    state = { ...DEFAULT };
    save(); place();
  });
  root.querySelectorAll(".rz").forEach((el) => el.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    const d = el.dataset.rz;
    track(e, (dx, dy, f) => {
      const vw = document.documentElement.clientWidth, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      if (d.includes("w")) state.w = clamp(f.w - dx, MIN_W, vw - f.right - 4);
      if (d.includes("e")) { state.w = clamp(f.w + dx, MIN_W, f.w + f.right - 4); state.right = f.right + f.w - state.w; }
      if (d.includes("n")) state.h = clamp(f.h - dy, MIN_H, innerHeight - f.bottom - 4);
      if (d.includes("s")) { state.h = clamp(f.h + dy, MIN_H, f.h + f.bottom - 4); state.bottom = f.bottom + f.h - state.h; }
    });
  }));

  // ---- messages
  // From our own frame, by way of the extension. Not window messages: chess.com could read those.
  chrome.runtime.onMessage.addListener((m, from) => {
    if (!frame || !from.url?.startsWith(ORIGIN + "/app.html")) return;
    if (m.type === "state") {
      frame.classList.add("ready");
      if (gameOver) { gameOver = false; post({ type: "game-over" }); }
      q(".title").textContent = m.title;
      const on = (name, v) => { q(`[data-press="${name}"]`).hidden = !v; };
      on("back", m.back); on("undo", m.undo); on("flip", m.flip); on("gear", m.home);
      q('[data-press="undo"]').disabled = !m.undoOn;
      q(".logo").hidden = m.back;
      q('[data-do="full"]').hidden = !m.home;
    } else if (m.type === "popped-out") {
      setOpen(false);
      unmount(); // reopening loads whatever was done in the full tab
    }
  });
  chrome.runtime.onMessage.addListener((msg, _from, reply) => { if (msg.type === "live?") reply(liveGame()); }); // the full page asks, so it can pause too
  chrome.runtime.onMessage.addListener(async (msg) => {
    await loaded;
    if (msg.type === "toggle") paused ? (note.hidden = !note.hidden) : setOpen(!state.open);
    else if (msg.type === "open") paused ? (note.hidden = false) : setOpen(true);
  });

  addEventListener("resize", () => !win.hidden && place());
  document.addEventListener("visibilitychange", render);
  addEventListener("pageshow", (e) => { if (e.persisted) { unmount(); render(); } });

  // chess.com changes pages without reloading, so keep checking.
  const timer = setInterval(() => {
    if (!chrome.runtime?.id || !host.isConnected) { clearInterval(timer); host.remove(); return; }
    const now = liveGame();
    if (now !== paused) {
      if (!now && onGamePage()) gameOver = true; // sent when the panel is back and ready
      paused = now;
      render();
    }
    noteName();
  }, 500);

  const loaded = chrome.storage.local.get("panel").then(({ panel }) => {
    state = { ...DEFAULT, ...panel };
    paused = liveGame();
    document.documentElement.append(host);
    render();
  });
})();
