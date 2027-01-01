// ChessCraft panel for chess.com: a small window in the corner you can move,
// resize or minimize. It switches itself off while a game against another
// person is in progress. It reads four things from the page: whether such a game
// is going on, your username if you're signed in, to list your games, on the pages
// for playing a bot or a coach, only once you ask for it, where the pieces stand,
// and, on the page of a finished game you're checking, which move it shows and where
// the pieces stand. It can draw over those boards. It does two things to the page itself:
// step through the moves of that finished game, and, when you pick a puzzle, put it on the
// analysis board (with chess.com's own engine off, as that shows the answer). It never
// moves a piece in a game.
(() => {
  const TAG = "chesscraft-panel";
  // Left over from before an extension update. That old copy still runs, so tell it
  // that its frame is gone, or it would go on trying to talk to it.
  const old = document.getElementById(TAG);
  (old && chrome.dom.openOrClosedShadowRoot(old))?.querySelector("iframe")?.classList.remove("ready");
  old?.remove();

  const ORIGIN = chrome.runtime.getURL("").replace(/\/$/, "");
  const GAP = 16, MIN_W = 340, MIN_H = 560;
  const DEFAULT = { open: true, right: GAP, bottom: GAP, w: 440, h: 724, hints: false };
  let state = { ...DEFAULT };
  let paused = false;
  let bot = false; // there's a board against a bot or a coach on this page
  let frame = null, key = "";
  let gameOver = false; // a game just ended and the panel hasn't been told yet
  let since = 0; // when the game against a person that's on now was first seen here. Not for puzzle battles and variants

  const host = document.createElement("div"); // not a <chesscraft-panel>: the page could define that tag and look inside
  host.id = TAG;
  host.style.cssText = "all: initial !important";
  const root = host.attachShadow({ mode: "closed" }); // chess.com's own scripts can't look inside or press our buttons
  const icon = (d) => `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const moon = (w, h) => `<svg class="moon" viewBox="16 -24 168 228" width="${w}" height="${h}" aria-hidden="true"><path class="m" d="M100 -24A56 56 0 0 0 62.500 73.600H56A11.700 11.700 0 0 0 56 97H66C63 130 50 146 28 160Q18 167 18 178V190Q18 202 30 202H170Q182 202 182 190V178Q182 167 172 160C150 146 137 130 134 97H144A11.700 11.700 0 0 0 144 73.600H137.500A56 56 0 0 0 100 -24Z"/><path class="c" d="M48 208C70 184 126 184 122 166C118 150 82 150 84 128C86 112 101 108 100.500 78C106 110 100 116 101 128C103 146 156 144 158 168C160 190 122 188 114 208Z"/><path class="c" stroke-width="3.420" stroke-linejoin="round" transform="translate(103 31) rotate(-14)" d="M20.87 -31.76A38 38 0 1 0 20.87 31.76A33.250 33.250 0 1 1 20.87 -31.76Z"/></svg>`;
  // Text as shapes (letters.js), with the words still there for screen readers.
  const word = (t, size, weight) => chesscraftWord(t, size, weight)?.svg ?? t;
  const WHY = ["Paused during your game", "Comes back when it’s over."];
  const hintSwitch = (cls) => `<button class="hints ${cls}" data-do="hints" role="switch" aria-checked="false" aria-label="Hints: show the best moves on the game board" title="Show the best moves on the game board" hidden>${word("Hints", 14, 900)}<i></i></button>`;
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
        display: flex; flex-direction: column; overflow: hidden; background: #1f1d18; border-radius: 10px;
        box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 14px 44px rgba(0,0,0,.55);
      }
      .bar { flex: none; display: flex; align-items: center; height: 44px; padding: 0 6px 0 10px; background: #1f1e1b; cursor: grab; user-select: none; touch-action: none; }
      .moving .bar { cursor: grabbing; }
      .moving iframe { pointer-events: none; }
      .word { display: block; } .m { fill: #ffc83d; } .c { fill: var(--cut); stroke: var(--cut); }
      .logo { display: block; --cut: #1f1e1b; margin: 0 9px 0 2px; pointer-events: none; }
      button { font: inherit; color: #cfc9ba; background: none; border: 0; cursor: pointer; padding: 0; }
      button:focus-visible { outline: 2px solid #ffc83d; outline-offset: -2px; }
      .title { font-size: 17px; font-weight: 800; white-space: nowrap; pointer-events: none; }
      .txt { height: 36px; padding: 0 10px; border-radius: 10px; }
      .txt:hover:not(:disabled) { background: #3d3a33; color: #fff; }
      .txt:disabled { opacity: .4; cursor: default; }
      .grow { flex: 1; align-self: stretch; }
      .ic { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; }
      .ic:hover { background: #3d3a33; color: #fff; }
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
        right: ${GAP}px; bottom: ${GAP}px; width: 48px; height: 48px; border-radius: 14px; background: #262522; --cut: #262522;
        display: grid; place-items: center; box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 6px 20px rgba(0,0,0,.45);
      }
      .pill:hover { background: #3d3a33; --cut: #3d3a33; }
      .pill svg { display: block; }
      .pill.paused .m { fill: #8b867b; }
      .bar { container-type: inline-size; }
      .hints { display: flex; align-items: center; gap: 7px; height: 36px; padding: 0 8px; border-radius: 10px; }
      .hints:hover { background: #3d3a33; color: #fff; }
      .hints i { position: relative; width: 30px; height: 18px; border-radius: 9px; background: #7a7466; transition: background .15s; }
      .hints i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 12px; height: 12px; border-radius: 50%; background: #fff; transition: left .15s; }
      .hints[aria-checked="true"] i { background: #2fd05a; } .hints[aria-checked="true"] i::after { left: 15px; background: #0c1f12; }
      @container (max-width: 400px) { .hints .word { display: none; } }
      .mini { position: fixed; z-index: 2147483000; right: ${GAP + 56}px; bottom: ${GAP}px; height: 48px; padding: 0 14px; border-radius: 14px; background: #262522; box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 6px 20px rgba(0,0,0,.45); }
      /* over the board, but under chess.com's own windows and menus */
      .arrows { position: fixed; z-index: 1; pointer-events: none; opacity: .85; }
      .arrows path { fill: #2fd05a; stroke: #0c1f12; stroke-width: .05; stroke-linejoin: round; }
      .arrows .second { fill: #1f6fd0; stroke: #0b1a30; } .arrows .third { fill: #86bdf8; stroke: #0b1a30; }
      .label { position: fixed; z-index: 1; pointer-events: none; }
      .label svg { position: absolute; overflow: visible; fill: #fff; filter: drop-shadow(0 1px 2px #0007); animation: pop .3s both; }
      .label path:first-child { fill: var(--r); stroke: color-mix(in srgb, var(--r) 62%, #000); stroke-width: 1.2; }
      .label .ln { fill: none; stroke: #fff; stroke-width: 2.7; stroke-linecap: round; stroke-linejoin: round; }
      .label text { font: 900 15px "Segoe UI", system-ui, Arial, sans-serif; }
      @keyframes pop { 0% { opacity: 0; transform: scale(.2); } 60% { opacity: 1; transform: scale(1.2); } }
      /* who's ahead: white fills up from White's side. In the place chess.com keeps for its own bar, over it if it's on */
      .score { position: fixed; z-index: 1; pointer-events: none; overflow: hidden; border-radius: 4px; background: #403d39; }
      .score i { position: absolute; left: 0; right: 0; bottom: 0; background: #fff; transition: height .35s ease; } .score.flip i { bottom: auto; top: 0; }
      .score b { position: absolute; left: 0; right: 0; bottom: 6px; text-align: center; font: 800 12px/1 "Segoe UI", system-ui, Arial, sans-serif; color: #17150f; }
      .score.black b { color: #fff; } .score:is(.black, .flip) b { bottom: auto; top: 6px; } .score.black.flip b { top: auto; bottom: 6px; }
      @media (prefers-reduced-motion: reduce) { .label svg { animation: none; } .score i { transition: none; } }
      .note { right: ${GAP}px; bottom: ${GAP + 58}px; width: 270px; padding: 14px 16px; border-radius: 16px; background: #262522; color: #dcd7ca; box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 6px 20px rgba(0,0,0,.45); }
      .note b { display: block; color: #fff; margin-bottom: 4px; }
    </style>
    <div class="win" role="dialog" aria-label="ChessCraft" hidden>
      <div class="bar" title="Drag to move. Double-click to put it back in the corner.">
        <span class="logo">${moon(20, 27)}</span>
        <button class="ic" data-press="back" aria-label="Back to start" hidden>${icon('<path d="M12.5 4l-6 6 6 6"/>')}</button>
        <span class="title" role="heading" aria-level="1" aria-label="ChessCraft">${word("ChessCraft", 17, 900)}</span>
        <span class="grow"></span>
        <button class="txt" data-press="undo" aria-label="Undo" hidden>${word("Undo", 14, 800)}</button>
        <button class="txt" data-press="flip" aria-label="Flip the board" hidden>${word("Flip", 14, 800)}</button>
        ${hintSwitch("")}
        <button class="ic" data-press="gear" title="Settings" aria-label="Settings">${icon('<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>')}</button>
        <button class="ic" data-do="full" title="Open full size in a tab" aria-label="Open full size in a tab">${icon('<path d="M11.5 4H16v4.5M16 4l-6 6M8 5H4v11h11v-4"/>')}</button>
        <button class="ic" data-do="min" title="Minimize" aria-label="Minimize">${icon('<path d="M4.5 10h11"/>')}</button>
      </div>
      <div class="body"></div>
      ${["n", "s", "e", "w", "nw", "ne", "sw", "se"].map((d) => `<div class="rz ${d}" data-rz="${d}"></div>`).join("")}
    </div>
    <svg class="arrows" viewBox="0 0 8 8" aria-hidden="true" hidden></svg>
    <div class="label" hidden></div>
    <div class="score" role="img" hidden><i></i><b></b></div>
    ${hintSwitch("mini")}
    <button class="pill" aria-label="Open ChessCraft" hidden>${moon(22, 30)}</button>
    <div class="note" role="status" aria-label="${WHY.join(". ")}" hidden><b>${word(WHY[0], 16, 900)}</b>${word(WHY[1], 14, 600)}</div>`;
  const q = (s) => root.querySelector(s);
  const win = q(".win"), pill = q(".pill"), note = q(".note"), bar = q(".bar"), drawing = q(".arrows"), label = q(".label"), score = q(".score");
  const switches = root.querySelectorAll(".hints"), mini = q(".mini");

  // ---- is a game against a person in progress on this page?
  const FINISHED = ".result-row .game-result, .game-review-buttons-component, .player-game-over-component, .game-over-modal-shell-container";
  const LANG = /^\/[a-z]{2,3}(-[a-z]{2,4})?(?=\/)/i; // /de/, /pt-BR/, /fil/
  function liveGame() {
    const p = location.pathname.replace(LANG, "");
    if (/^\/(game|play)\/(computer|coach)/.test(p)) return false;
    if (document.querySelector(FINISHED)) return false;
    if (/^\/((game|live|puzzles\/battle)(\/|$)|variants\/[^/]+\/game\/)/.test(p)) return true;
    return /^\/play(\/|$)/.test(p) && !!document.querySelector('[class*="resign" i], [aria-label*="resign" i], .main-line-row');
  }

  // ---- the board of a game against a bot or a coach. On any other page none of this does anything.
  const boardOn = () => document.querySelector("wc-chess-board, chess-board");
  const botGame = () => /^\/(game|play)\/(computer|coach)/.test(location.pathname.replace(LANG, "")) && (bot || !!boardOn());
  let watching = false;             // the panel asked to be told where the pieces stand
  let board = null, soon = 0;       // the board we're looking at
  let seen = { id: 0, what: "" };   // what we last told the panel
  let arrows = null;                // the panel's answer: { id: which board it's about, turn, shapes }
  let puzzling = null;              // the panel has a puzzle on the analysis board. null: it hasn't said yet
  let mark = null;                  // a tick or a cross for that puzzle: { id: which board it's about, look }
  let engineOff = false;            // we switched chess.com's engine off
  const onAnalysis = () => /^\/analysis\/?$/.test(location.pathname.replace(LANG, ""));
  const eyes = new MutationObserver(() => { soon ||= setTimeout(() => { soon = 0; look(); }, 40); }); // a move changes several things at once: wait for all of them

  // chess.com writes every piece as <div class="piece wk square-51">: White's king on column 5, row 1.
  function readPieces(board) {
    const map = {}, sq = (e) => /\bsquare-([1-8])([1-8])\b/.exec(e.className)?.slice(1).map((n, i) => (i ? n : "abcdefgh"[n - 1])).join("");
    const all = [...board.children].filter((e) => typeof e.className === "string");
    for (const e of all) {
      const at = sq(e), p = e.classList.contains("piece") && /\b[wb][pnbrqk]\b/.exec(e.className)?.[0];
      if (!at || !p) continue;
      if (map[at]) return null; // a piece being taken is still there: we'll hear when it's gone
      map[at] = p;
    }
    // The last move is two coloured squares: an empty one, and one with the piece that moved.
    const lit = all.filter((e) => e.classList.contains("highlight")).map(sq), moved = lit.filter((s) => map[s]);
    const turn = lit.length === 2 && moved.length === 1 ? (map[moved[0]][0] === "w" ? "b" : "w") : null;
    return Object.keys(map).length ? { map, turn, white: board.classList.contains("flipped") ? "top" : "bottom" } : null;
  }
  function look() {
    if (puzzling && !onAnalysis()) { puzzling = false; post({ type: "board", value: null }); }
    const el = ((watching && bot) || puzzling) && !paused ? boardOn() : null;
    if (el !== board) {
      eyes.disconnect();
      board = el;
      if (el) eyes.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    }
    const now = el && readPieces(el), what = now && JSON.stringify([now.map, now.white]);
    if (now && what !== seen.what) {
      seen = { id: seen.id + 1, what, white: now.white };
      post({ type: "board", value: { ...now, id: seen.id } });
    }
    drawArrows();
    drawLabel();
  }
  // Only on your own turn (your side is at the bottom), and only while the board is still the one they're about.
  function drawArrows() {
    const on = state.hints && !!board && arrows?.id === seen.id && (arrows.turn === "w") === (seen.white === "bottom");
    const shapes = on ? arrows.shapes : tip()?.shapes || [];
    drawing.toggleAttribute("hidden", !shapes.length);
    if (!shapes.length) return;
    drawing.style.transform = !on && reviewed.classList.contains("flipped") ? "rotate(180deg)" : ""; // those are drawn for White at the bottom
    drawing.replaceChildren(...shapes.map(({ kind, d }) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("class", kind); p.setAttribute("d", d);
      return p;
    }));
    follow();
  }
  // chess.com's engine would show the answer. chess.com remembers how that switch is left, so turn it back on afterwards.
  function quiet() {
    const s = onAnalysis() && document.querySelector("input#analysis[type=checkbox]"), on = frame ? puzzling : false;
    if (!s || on === null || on === engineOff || (on && !s.checked)) return;
    if (s.checked === on) s.click();
    engineOff = on;
    chrome.storage.local.set({ engineOff });
  }
  let following = 0;
  function follow() { // the board can move under them: scrolling, or a window that changes size
    cancelAnimationFrame(following);
    const on = [[drawing, board || reviewed], [label, reviewed || board], [score, reviewed]].filter(([e, b]) => b && !e.hasAttribute("hidden"));
    if (!on.length) return;
    for (const [e, b] of on) {
      const r = b.getBoundingClientRect(), w = Math.max(16, Math.min(30, r.left - 10)); // w: the bar's width, less on a narrow page
      if (e === score) Object.assign(e.style, { left: Math.max(0, r.left - w - 10) + "px", top: r.top + "px", width: w + "px", height: r.height + "px" });
      else Object.assign(e.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    }
    following = requestAnimationFrame(follow);
  }
  function setHints(v) { state.hints = v; save(); render(); }

  // ---- a finished game being checked: our ratings and arrows on chess.com's own board, and the panel on the same move.
  // chess.com numbers the moves in its list: <div class="node main-line-ply" data-node="0-34">, with "selected" inside the one on the board.
  // Moves you try yourself are in there too, without main-line-ply. Their numbers change when you try more, so those we know by the position.
  let labels = null;          // from the panel: { link: "live/123", to: ["e4", ...], cls: ["book", ...], looks: { book: { svg, color }, ... }, bars: before the first move and after each }
  let reviewed = null;        // the board that game is on
  let tips = null;            // from the panel, for one position: { at, shapes: arrows, look: the rating of a move you tried there, bar }
  let here = "";              // the position on it
  let shown;                  // the move it shows, -1 for the start, or the position if it's a move you tried. undefined: the panel doesn't know yet
  let want = null;            // a move the panel went to, not picked in the list yet
  let asked = null, forget = 0; // the one we just picked: the panel knows about that already
  let owed = false;           // we kept quiet about a move meanwhile, and it wasn't that one
  let heard = 0;              // the panel's last step: it counts them, to know what we said before we got it
  let later = 0;
  const steps = new MutationObserver(() => { later ||= setTimeout(() => { later = 0; showLabel(); }, 40); });
  const pageOf = (link) => `/analysis/game/${link}/`;
  const onPageOf = (link) => (location.pathname.replace(LANG, "") + "/").startsWith(pageOf(link));
  const spot = (map) => Object.entries(map).sort().join(); // the same as in js/app.js
  const moveInList = (k) => document.querySelector(`.node.main-line-ply[data-node="0-${k}"]`);
  const stepButton = (d) => document.querySelector(`button:has([data-glyph="arrow-chevron-${d}"])`); // "start" or "left"
  const tip = () => (reviewed && tips?.at === here ? tips : null);
  function moveOnBoard() { // null: one you tried
    const n = document.querySelector(".node:is(.selected, :has(.selected))");
    return !n ? -1 : n.classList.contains("main-line-ply") ? Number(n.dataset.node.split("-")[1]) : null;
  }
  function showLabel() {
    const el = labels && !paused && frame?.classList.contains("ready") && onPageOf(labels.link) && moveInList(0) ? boardOn() : null;
    if (el !== reviewed) {
      steps.disconnect();
      reviewed = el;
      if (el) steps.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
      else { shown = undefined; post({ type: "ply", there: false, value: null }); }
    }
    if (el) {
      if (want !== null && want !== moveOnBoard()) {
        asked = want;
        clearTimeout(forget);
        forget = setTimeout(() => {
          asked = null;
          if (owed && reviewed) post({ type: "ply", there: true, n: heard, value: shown }); // you picked it, so tell the panel after all
          owed = false;
        }, 300);
        (want < 0 ? stepButton("start") : moveInList(want))?.click();
        want = null;
        if (shown !== undefined) return; // the page is still changing: steps tells us when it's done
      }
      want = null;
      const k = moveOnBoard(), map = readPieces(el)?.map, now = k ?? (map && spot(map));
      if (map) here = spot(map);
      if (now !== undefined && now !== shown) {
        const news = shown !== undefined && (asked === null || k === null); // we never ask for a move you tried
        if (news || shown === undefined) post({ type: "ply", there: true, n: heard, value: news ? k : null, map: news && k === null ? map : null });
        owed = asked !== null && k !== null && now !== asked;
        shown = now;
        if (now === asked) asked = null;
      }
    }
    drawLabel();
    drawArrows();
    drawScore();
  }
  function drawScore() {
    if (!reviewed || !labels.bars.length) { score.hidden = true; return; }
    const b = labels.bars[shown + 1] || tip()?.bar;
    if (!b) return; // still thinking about a move you tried: leave the bar where it was
    score.hidden = false;
    score.ariaLabel = b.say;
    score.classList.toggle("black", b.black);
    score.classList.toggle("flip", reviewed.classList.contains("flipped"));
    score.firstChild.style.height = b.w + "%";
    score.lastChild.textContent = b.text;
    follow();
  }
  function drawLabel() {
    const known = reviewed && labels.looks[labels.cls[shown]], look = known ? { ...known, to: labels.to[shown] } : board && mark?.id === seen.id ? mark.look : tip()?.look;
    label.toggleAttribute("hidden", !look);
    if (!look) { label.dataset.what = ""; return; }
    const sq = look.to, up = !(reviewed || board).classList.contains("flipped"), what = [shown, up, look.svg].join();
    if (label.dataset.what !== what) { // drawing the same one again would replay its little pop
      label.dataset.what = what;
      label.innerHTML = look.svg;
      const x = sq.charCodeAt(0) - 97, y = 8 - sq[1], size = 5.25; // in % of the board; a square is 12.5
      Object.assign(label.firstChild.style, { left: ((up ? x : 7 - x) + 1) * 12.5 - size * 0.8 + "%", top: ((up ? y : 7 - y) + !look.top) * 12.5 - size * (look.top ? 0.4 : 0.8) + "%", width: size + "%", height: size + "%" });
      label.style.setProperty("--r", look.color);
    }
    follow();
  }

  // Same pages as above, for noticing that a game ended rather than was left.
  const onGamePage = () => /^\/(game|live|play)(\/(?!computer|coach)|$)/.test(location.pathname.replace(LANG, ""));

  // ---- who is signed in
  function myName() {
    if (document.documentElement.classList.contains("user-logged-out")) return "";
    // The sidebar's own profile link is on every page. The avatar is only known
    // to be yours on the home page; elsewhere it could be somebody else's.
    const a = document.querySelector('a[data-user-activity-key="profile"][href*="/member/"]')
      || (/^\/home\/?$/.test(location.pathname.replace(LANG, "")) && document.querySelector('a.profile-avatar[href*="/member/"]'));
    return a ? /\/member\/([\w-]+)\/?(?:[?#]|$)/.exec(a.getAttribute("href"))?.[1] || "" : "";
  }
  let noted = "";
  async function noteName() {
    const name = myName();
    if (!name || name === noted) return;
    noted = name; // look in storage once per name, not on every tick
    try {
      const me = (await chrome.storage.local.get("sfl.me"))["sfl.me"];
      // a name somebody typed wins, and "Forget me" stays forgotten
      if (me?.typed || me?.off || me?.name?.toLowerCase() === name.toLowerCase()) return;
      await chrome.storage.local.set({ "sfl.me": { name, auto: true } });
    } catch {} // the extension was just updated or removed
  }
  chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c["sfl.me"] && !c["sfl.me"].newValue) noted = ""; }); // "Find me automatically"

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

  // By way of the extension, not window messages: chess.com could send those too.
  function post(msg) { if (frame?.classList.contains("ready") && chrome.runtime?.id) chrome.runtime.sendMessage({ ...msg, to: key }).catch(() => {}); }
  function mount() {
    if (frame) return;
    frame = document.createElement("iframe");
    key = crypto.randomUUID(); // so that only this frame listens to our buttons
    frame.src = ORIGIN + "/app.html?panel=" + key;
    frame.allow = "display-capture";
    frame.title = "ChessCraft";
    q(".body").append(frame);
  }
  function unmount() { frame?.remove(); frame = arrows = labels = tips = want = puzzling = null; watching = false; look(); showLabel(); }
  const tellVisible = () => post({ type: "visible", value: !win.hidden, bot, hints: state.hints && bot && !paused });

  function render() {
    if (!host.isConnected || !chrome.runtime?.id) return; // an old copy, from before the extension was reloaded
    const show = state.open && !paused;
    win.hidden = !show;
    pill.hidden = show;
    pill.classList.toggle("paused", paused);
    pill.title = paused ? "ChessCraft is paused during your game" : "Open ChessCraft";
    if (!paused) note.hidden = true;
    if (paused) unmount(); // removing the frame also stops the engine
    for (const b of switches) { b.hidden = !bot || paused || (b === mini && show); b.ariaChecked = String(state.hints); }
    if (!bot) watching = false;
    if (show) place();
    if ((show || (state.hints && bot && !paused)) && document.visibilityState === "visible") mount(); // the arrows need it too, also when it's minimized
    tellVisible();
    look();
  }
  function setOpen(v, press) { state.open = v; save(); render(); if (press) (v ? q("[data-do=min]") : pill).focus({ preventScroll: true }); }

  // ---- what you press on the panel stays on the panel, and out of the page's own click tracking
  for (const t of ["click", "dblclick", "auxclick", "contextmenu", "pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "touchstart", "touchend", "keydown", "keyup", "keypress", "focusin", "focusout"])
    host.addEventListener(t, (e) => e.stopPropagation(), { passive: true });

  // ---- header buttons
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !e.isTrusted) return;
    if (b.dataset.press) post({ type: "press", value: b.dataset.press });
    else if (b.dataset.do === "min") setOpen(false, true);
    else if (b.dataset.do === "full") post({ type: "full" });
    else if (b.dataset.do === "hints") setHints(!state.hints);
  });
  mini.addEventListener("click", (e) => { if (e.isTrusted) setHints(!state.hints); });
  pill.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    if (paused) note.hidden = !note.hidden;
    else setOpen(true, true);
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
    state = { ...DEFAULT, hints: state.hints };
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
    if (!frame || from.url !== frame.src) return;
    if (m.n) heard = m.n;
    if (m.type === "state") {
      if (!frame.classList.contains("ready")) { frame.classList.add("ready"); tellVisible(); } // it may have been minimized meanwhile
      if (gameOver) { gameOver = false; post({ type: "game-over" }); }
      if (q(".title").ariaLabel !== m.title) { q(".title").ariaLabel = m.title; q(".title").innerHTML = word(m.title, 17, 900); }
      const on = (name, v) => { q(`[data-press="${name}"]`).hidden = !v; };
      on("back", m.back); on("undo", m.undo); on("flip", m.flip); on("gear", m.home);
      q('[data-press="undo"]').disabled = !m.undoOn;
      q(".logo").hidden = m.back;
      q('[data-do="full"]').hidden = !m.full;
    } else if (m.type === "watch") {
      watching = m.on;
      seen.what = ""; // so it's told again
      if (!m.on && state.hints) setHints(false); // it stopped, so the switch goes off too
      else look();
    } else if (m.type === "arrows") {
      arrows = m;
      drawArrows();
    } else if (m.type === "puzzle") {
      if (m.go && !onAnalysis()) { puzzling = null; return location.assign("/analysis"); } // the panel starts again there, with this puzzle
      puzzling = m.on;
      if (m.on) seen.what = ""; // so it's told again
      look(); quiet();
    } else if (m.type === "mark") {
      mark = m;
      drawLabel();
    } else if (m.type === "open") { // a finished game you picked. Straight to its moves: chess.com's own review is limited
      if (/^(live|daily)\/\d+$/.test(m.link) && !onPageOf(m.link)) location.assign(pageOf(m.link) + "analysis");
    } else if (m.type === "labels") {
      labels = m.link ? m : null; tips = want = null; shown = undefined; owed = false;
      showLabel();
    } else if (m.type === "ply") {
      want = m.value;
      showLabel();
    } else if (m.type === "tips") {
      tips = m;
      drawLabel(); drawArrows(); drawScore();
    } else if (m.type === "back") { // undo a move you tried
      if (reviewed) stepButton("left")?.click();
    } else if (m.type === "popped-out") {
      setOpen(false);
      unmount(); // reopening loads whatever was done in the full tab
    }
  });
  chrome.runtime.onMessage.addListener((msg, _from, reply) => { if (msg.type === "live?") reply(liveGame()); }); // the full page asks, so it can pause too
  const fromIcon = async (msg) => {
    await loaded;
    if (!host.isConnected) return; // a newer copy took over
    if (msg.type === "toggle") paused ? (note.hidden = !note.hidden) : setOpen(!state.open);
    else if (msg.type === "open") paused ? (note.hidden = false) : setOpen(true);
  };
  chrome.runtime.onMessage.addListener((msg) => { fromIcon(msg); }); // gives nothing back, or it would answer for others

  addEventListener("resize", () => !win.hidden && place());
  document.addEventListener("visibilitychange", render);
  addEventListener("pageshow", (e) => { if (e.persisted) { unmount(); render(); } });

  // chess.com changes pages without reloading, so keep checking.
  const watch = () => { const timer = setInterval(() => {
    if (!chrome.runtime?.id || !host.isConnected) { clearInterval(timer); host.remove(); return; }
    noteName();
    const now = liveGame(), here = botGame();
    if (now !== paused || here !== bot) {
      if (paused && !now && onGamePage()) gameOver = true; // sent when the panel is back and ready
      if (paused && !now && since) chrome.runtime.sendMessage({ type: "check-soon", since }).catch(() => {}); // check it right away, in the background
      if (now && !paused) since = onGamePage() && Date.now();
      paused = now; bot = here;
      render();
    } else { // chess.com can swap the whole board for a new one
      if (watching || puzzling) look();
      quiet();
      if (labels) showLabel();
    }
  }, 500); };

  const loaded = chrome.storage.local.get(["panel", "engineOff"]).then(({ panel, engineOff: off }) => {
    state = { ...DEFAULT, ...panel };
    engineOff = !!off;
    paused = liveGame(); bot = botGame(); since = paused && onGamePage() && Date.now();
    document.getElementById(TAG)?.remove(); // another copy that started at the same moment
    document.documentElement.append(host);
    render();
    watch(); // not before the panel is on the page: it stops for good once the panel is gone
  });
})();
