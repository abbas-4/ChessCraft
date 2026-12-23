import { Chess, DEFAULT_POSITION } from "../lib/chess.js";
import { Board, piecesToFenBoard, parseFenBoard } from "./board.js";
import { Engine, winPercent, formatScore } from "./engine.js";

const $ = (id) => document.getElementById(id);
const embed = document.documentElement.classList.contains("embed"); // running in the chess.com panel

// Saved state lives in extension storage, so the panel and the full tab share it.
const saved = await chrome.storage.local.get(null);
const store = {
  get(k, d) { const v = saved["sfl." + k]; return v === undefined ? d : v; },
  set(k, v) { saved["sfl." + k] = v; chrome.storage.local.set({ ["sfl." + k]: v }); },
};
try { // carry over anything saved by version 1.0
  for (const key of Object.keys(localStorage).filter((x) => x.startsWith("sfl."))) {
    if (saved[key] === undefined) store.set(key.slice(4), JSON.parse(localStorage.getItem(key)));
    localStorage.removeItem(key);
  }
} catch {}

// ---------------------------------------------------------------- setup
const sprite = await fetch("assets/pieces.svg").then((r) => r.text());
$("sprite-holder").innerHTML = sprite;

const engine = new Engine();
let mode = "play";

const board = new Board($("board"), {
  legalMoves: (sq) => legalMovesFor(sq),
  onMove: (from, to, promo) => (mode === "play" ? playUserMove(from, to, promo) : analyzeUserMove(from, to, promo)),
});

function chessFromFen(fen) {
  return new Chess(fen, { skipValidation: true });
}

function legalMovesFor(sq) {
  if (mode === "play") {
    if (!play.active || play.game.isGameOver() || play.game.turn() !== play.color || play.viewPly !== null) return [];
    return play.game.moves({ square: sq, verbose: true }).map((m) => ({ to: m.to, promotion: m.promotion }));
  }
  const c = chessFromFen(currentFen());
  try { return c.moves({ square: sq, verbose: true }).map((m) => ({ to: m.to, promotion: m.promotion })); }
  catch { return []; }
}

function checkSquare(chess) {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  for (const row of chess.board()) for (const p of row) if (p && p.type === "k" && p.color === turn) return p.square;
  return null;
}

// ---------------------------------------------------------------- eval bar
function setEvalBar(cp, mate, { off = false } = {}) {
  const bar = $("evalbar");
  bar.classList.toggle("off", off);
  if (off) { $("evalbar-white").style.height = "50%"; $("evalbar-text").textContent = ""; bar.classList.remove("black-better"); return; }
  let pct;
  if (mate !== null && mate !== undefined) pct = mate > 0 ? 100 : mate < 0 ? 0 : 50;
  else pct = winPercent(cp, null);
  $("evalbar-white").style.height = pct + "%";
  bar.classList.toggle("black-better", pct < 50);
  let txt;
  if (mate !== null && mate !== undefined) txt = mate === 0 ? "#" : "M" + Math.abs(mate);
  else { const v = Math.abs(cp) / 100; txt = v >= 10 ? v.toFixed(0) : v.toFixed(1); }
  $("evalbar-text").textContent = txt;
}
function syncEvalBarOrientation() {
  $("evalbar").classList.toggle("flipped", board.orientation === "black");
}

// ---------------------------------------------------------------- engine status
let engineState = { engine: "", label: "Engine starts when you need it" };
engine.onStatus = (s) => {
  const dot = $("engine-dot");
  if (s === "ready") {
    dot.className = "dot ready";
    $("engine-label").textContent = `Stockfish 19 · ${engine.threaded ? (engine.options.Threads || 1) + ((engine.options.Threads || 1) > 1 ? " threads" : " thread") : "lite"}`;
  } else if (s.startsWith("Engine error")) {
    dot.className = "dot error";
    $("engine-label").textContent = s;
  } else {
    dot.className = "dot loading";
    $("engine-label").textContent = s;
  }
  engineState = { engine: dot.className.slice(4), label: $("engine-label").textContent };
  tellPanel();
};

// ---- talking to the panel around us on chess.com
function tellPanel(msg = { type: "state", mode, ...engineState }) {
  if (embed) parent.postMessage(msg, "*");
}
let panelOpen = true;
const asleep = () => !panelOpen || document.hidden;
function onSleepChange() {
  if (mode !== "analyze" || an.reviewing) return; // a review or a game keeps going
  if (asleep()) { analysisToken++; engine.stop(); }
  else if (ed.active) edUpdate();
  else startLiveAnalysis();
}
if (embed) {
  $("pgn-input").placeholder = "Paste a game (PGN) or position (FEN), or just move a piece on the board";
  document.addEventListener("visibilitychange", onSleepChange);
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || !e.data.sfl) return;
    const { type, value } = e.data;
    if (type === "mode") setMode(value);
    else if (type === "settings") $("settings-btn").click();
    else if (type === "full") {
      saveSession(true).then(() => {
        chrome.runtime.sendMessage({ type: "full-tab" });
        tellPanel({ type: "popped-out" });
      });
    } else if (type === "visible" && value !== panelOpen) { panelOpen = value; onSleepChange(); }
  });
}

const settings = store.get("settings", null) || {
  threads: Math.max(1, Math.min(32, (navigator.hardwareConcurrency || 4) - 1)),
  hash: 256,
};
let engineStart = null;
function engineReady() {
  return (engineStart ||= engine.init(settings, embed).catch((e) => engine.onStatus("Engine error: " + e.message)));
}
engine.onLost = () => { engineStart = null; };
if (!embed) engineReady(); // the panel waits until there's something to analyze

// ---------------------------------------------------------------- tabs
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => setMode(t.dataset.mode))
);

function setMode(m) {
  if (m === mode) return;
  mode = m;
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.mode === m));
  $("panel-play").classList.toggle("hidden", m !== "play");
  $("panel-analyze").classList.toggle("hidden", m !== "analyze");
  if (an.reviewing) cancelReview();
  engine.stop();
  board.setArrows([]);
  if (m === "play") {
    if (ed.active) { ed.saved = board.getPiecesMap(); board.setEditor(null); }
    board.setOrientation(play.orientation); renderPlay(); maybeEngineMove();
  } else {
    board.setOrientation(an.orientation);
    if (ed.active) { board.setPiecesMap(ed.saved || {}); board.setEditor(editorHooks); edUpdate(); }
    else renderAnalysis();
  }
  syncEvalBarOrientation();
  saveSession();
  tellPanel();
}

// Remember what's on the Analyze board, so moving to another chess.com page
// (which reloads the panel) or to the full tab picks up where you were.
let sessionTimer;
function saveSession(now = false) {
  clearTimeout(sessionTimer);
  if (!now) { sessionTimer = setTimeout(() => saveSession(true), 150); return; }
  sessionTimer = null;
  const { startFen, headers, mainline, line, cur, orientation, review } = an;
  const data = {
    mode, startFen, headers, mainline, line, cur, orientation, review,
    editor: ed.active ? { pieces: mode === "analyze" ? board.getPiecesMap() : ed.saved, turn: ed.turn, castling: ed.castling } : null,
  };
  saved["sfl.session"] = data;
  return chrome.storage.local.set({ "sfl.session": data });
}
addEventListener("pagehide", () => { if (sessionTimer) saveSession(true); });

function restoreSession() {
  const s = store.get("session", null);
  if (!s) return embed ? "analyze" : "play";
  const { mode: m, editor, ...rest } = s;
  Object.assign(an, rest);
  if (an.mainline.length) $("load-card").classList.add("collapsed");
  if (an.review) { renderSummary(); drawGraph(); }
  if (editor) {
    ed.saved = editor.pieces || {};
    openEditor(currentFen());
    Object.assign(ed, { turn: editor.turn, castling: editor.castling });
    board.setPiecesMap(ed.saved);
    if (m === "play") board.setEditor(null);
  }
  return m;
}

// ================================================================= PLAY
const play = {
  active: false,
  game: new Chess(),
  color: "w",
  orientation: "white",
  strength: "max",
  movetime: 3000,
  token: 0,
  thinking: false,
  result: null,
  viewPly: null,      // when browsing history during a game
  lastEval: null,
};

let colorChoice = "w";
document.querySelectorAll("#color-seg button").forEach((b) =>
  b.addEventListener("click", () => {
    colorChoice = b.dataset.v;
    document.querySelectorAll("#color-seg button").forEach((x) => x.classList.toggle("active", x === b));
  })
);

$("start-btn").addEventListener("click", startGame);
$("newgame-btn").addEventListener("click", async () => {
  if (play.active && !play.result && play.game.history().length > 0 && !(await ask("Abandon the current game?", "Abandon"))) return;
  play.token++;
  engine.stop();
  play.active = false;
  play.result = null;
  savePlay();
  renderPlay();
});
$("resign-btn").addEventListener("click", async () => {
  if (!play.active || play.result) return;
  if (!(await ask("Resign this game?", "Resign")) || !play.active || play.result) return;
  play.token++;
  engine.stop();
  finishGame({ text: "You resigned — Stockfish wins", outcome: "loss", pgnResult: play.color === "w" ? "0-1" : "1-0" });
});
$("takeback-btn").addEventListener("click", takeback);
$("review-btn").addEventListener("click", () => {
  const pgn = buildPlayPgn();
  setMode("analyze");
  loadText(pgn);
  runReview();
});
$("show-eval").addEventListener("change", () => { store.set("showEval", $("show-eval").checked); renderPlayEval(); });
$("show-eval").checked = store.get("showEval", false);

function startGame() {
  const fenIn = $("play-fen").value.trim();
  let game;
  try { game = new Chess(fenIn || DEFAULT_POSITION); }
  catch (e) { toast("That FEN isn't valid: " + e.message); return; }
  if (game.isGameOver()) { toast("That position is already over (checkmate, stalemate or a draw)."); return; }
  play.game = game;
  play.color = colorChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : colorChoice;
  play.orientation = play.color === "w" ? "white" : "black";
  play.strength = $("strength-sel").value;
  play.movetime = +$("time-sel").value;
  play.active = true;
  play.result = null;
  play.viewPly = null;
  play.lastEval = null;
  play.token++;
  board.setOrientation(play.orientation);
  syncEvalBarOrientation();
  engine.newGame();
  savePlay();
  renderPlay();
  maybeEngineMove();
}

function strengthOpt() {
  return play.strength === "max" ? { limit: false } : { limit: true, elo: +play.strength };
}

function playUserMove(from, to, promotion) {
  if (play.viewPly !== null) return;
  try { play.game.move({ from, to, promotion: promotion || "q" }); }
  catch { renderPlay(); return; }
  afterPlayMove();
}

function afterPlayMove() {
  savePlay();
  if (checkGameOver()) return;
  renderPlay();
  maybeEngineMove();
}

async function maybeEngineMove() {
  if (mode !== "play" || !play.active || play.result) return;
  if (play.game.turn() === play.color) return;
  await engineReady();
  const token = ++play.token;
  play.thinking = true;
  renderPlay();
  const fen = play.game.fen();
  const started = performance.now();
  const res = await engine.search(fen, { movetime: play.movetime, strength: strengthOpt() }, (lines) => {
    if (token !== play.token) return;
    play.lastEval = lines[0];
    renderPlayEval();
  });
  if (token !== play.token || !res || mode !== "play") return;
  // keep a minimum visible think time so instant moves don't feel jarring
  const elapsed = performance.now() - started;
  if (elapsed < 350) await new Promise((r) => setTimeout(r, 350 - elapsed));
  if (token !== play.token) return;
  play.thinking = false;
  if (res.lines[0]) play.lastEval = res.lines[0];
  if (!res.bestmove) { checkGameOver(); renderPlay(); return; }
  const bm = res.bestmove;
  play.game.move({ from: bm.slice(0, 2), to: bm.slice(2, 4), promotion: bm[4] });
  afterPlayMove();
}

function takeback() {
  if (!play.active) return;
  play.token++;
  engine.stop();
  play.thinking = false;
  play.result = null;
  play.viewPly = null;
  const hist = play.game.history();
  if (!hist.length) return;
  // undo back to the most recent position where it's the player's turn
  play.game.undo();
  if (play.game.turn() !== play.color && play.game.history().length) play.game.undo();
  if (play.game.turn() !== play.color) { // engine moved first from the start position
    savePlay(); renderPlay(); maybeEngineMove(); return;
  }
  savePlay();
  renderPlay();
}

function checkGameOver() {
  const g = play.game;
  if (!g.isGameOver()) return false;
  let r;
  if (g.isCheckmate()) {
    const loser = g.turn();
    const youWin = loser !== play.color;
    r = { text: youWin ? "Checkmate — you beat Stockfish! 🎉" : "Checkmate — Stockfish wins", outcome: youWin ? "win" : "loss", pgnResult: loser === "w" ? "0-1" : "1-0" };
  } else {
    let why = "Draw";
    if (g.isStalemate()) why = "Draw by stalemate";
    else if (g.isThreefoldRepetition()) why = "Draw by threefold repetition";
    else if (g.isInsufficientMaterial()) why = "Draw — insufficient material";
    else if (g.isDrawByFiftyMoves()) why = "Draw by the 50-move rule";
    r = { text: why, outcome: "draw", pgnResult: "1/2-1/2" };
  }
  finishGame(r);
  return true;
}

function finishGame(r) {
  play.result = r;
  play.thinking = false;
  savePlay();
  renderPlay();
}

function buildPlayPgn() {
  const pgnGame = new Chess();
  // rebuild with headers from the actual game
  const hist = play.game.history({ verbose: true });
  const start = hist.length ? hist[0].before : play.game.fen();
  pgnGame.load(start);
  if (start !== DEFAULT_POSITION) { pgnGame.setHeader("SetUp", "1"); pgnGame.setHeader("FEN", start); }
  for (const m of hist) pgnGame.move(m.san);
  const sf = play.strength === "max" ? "Stockfish 19 (max)" : `Stockfish 19 (${play.strength})`;
  pgnGame.setHeader("Event", "ChessCraft game");
  pgnGame.setHeader("Date", new Date().toISOString().slice(0, 10).replace(/-/g, "."));
  pgnGame.setHeader("White", play.color === "w" ? "You" : sf);
  pgnGame.setHeader("Black", play.color === "b" ? "You" : sf);
  pgnGame.setHeader("Result", play.result ? play.result.pgnResult : "*");
  return pgnGame.pgn();
}

function savePlay() {
  if (!play.active) { store.set("play", null); return; }
  const hist = play.game.history({ verbose: true });
  store.set("play", {
    start: hist.length ? hist[0].before : play.game.fen(),
    moves: hist.map((m) => m.lan),
    color: play.color, strength: play.strength, movetime: play.movetime, result: play.result,
  });
}

function restorePlay() {
  const s = store.get("play", null);
  if (!s) return;
  try {
    const g = new Chess(s.start);
    for (const m of s.moves) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    Object.assign(play, { game: g, color: s.color, strength: s.strength, movetime: s.movetime, result: s.result, active: true });
    play.orientation = s.color === "w" ? "white" : "black";
  } catch { store.set("play", null); }
}

function renderPlay() {
  if (mode !== "play") return;
  const live = play.active;
  $("play-setup").classList.toggle("hidden", live);
  $("play-live").classList.toggle("hidden", !live);
  const g = play.game;
  const hist = g.history({ verbose: true });

  // board
  let fen = g.fen(), last = hist.length ? hist[hist.length - 1] : null, chk = checkSquare(g);
  if (play.viewPly !== null) {
    const c = new Chess(hist.length ? hist[0].before : g.fen());
    for (let i = 0; i < play.viewPly; i++) c.move(hist[i].san);
    fen = c.fen(); last = play.viewPly ? hist[play.viewPly - 1] : null; chk = checkSquare(c);
  }
  board.setPosition(live ? fen : g.fen(), { lastMove: last ? [last.from, last.to] : null, check: chk });
  board.setArrows([]);

  if (!live) { setEvalBar(0, null, { off: true }); return; }

  const sf = play.strength === "max" ? "Stockfish (full strength)" : `Stockfish (~${play.strength} Elo)`;
  $("play-sub").textContent = `You: ${play.color === "w" ? "White" : "Black"} · vs ${sf} · ${play.movetime / 1000}s per move`;
  let status;
  if (play.result) status = "Game over";
  else if (play.viewPly !== null) status = "Viewing an earlier move";
  else if (play.thinking || g.turn() !== play.color) status = "Stockfish is thinking";
  else status = g.inCheck() ? "Your move — you're in check" : "Your move";
  $("play-status").textContent = status;
  $("thinking").classList.toggle("hidden", !(play.thinking && !play.result));

  const res = $("play-result");
  res.classList.toggle("hidden", !play.result);
  if (play.result) {
    res.textContent = play.result.text;
    res.className = "result " + play.result.outcome;
  }
  $("resign-btn").classList.toggle("hidden", !!play.result);
  $("review-btn").classList.toggle("hidden", !play.result || hist.length === 0);
  $("takeback-btn").disabled = hist.length === 0;

  renderMoveList($("play-moves"), hist.map((m) => ({ san: m.san })), hist.length ? hist[0].before : g.fen(),
    play.viewPly === null ? hist.length : play.viewPly,
    (ply) => { play.viewPly = ply === hist.length ? null : ply; renderPlay(); });
  renderPlayEval();
}

function renderPlayEval() {
  if (mode !== "play") return;
  const show = $("show-eval").checked && play.active;
  if (!show || !play.lastEval) { setEvalBar(0, null, { off: true }); return; }
  setEvalBar(play.lastEval.cp, play.lastEval.mate);
}

// ================================================================= ANALYZE
const an = {
  startFen: DEFAULT_POSITION,
  headers: {},
  mainline: [],     // [{san, uci, from, to, fen}]
  line: [],         // currently shown line (mainline or exploration)
  cur: 0,           // ply index into line
  orientation: "white",
  review: null,     // {evals:[{cp,mate,best}], cls:[...], depth}
  reviewing: false,
  lines: [],
  games: [],
};

function currentFen() {
  return an.cur === 0 ? an.startFen : an.line[an.cur - 1].fen;
}

function divergeIndex() {
  const n = Math.min(an.line.length, an.mainline.length);
  for (let i = 0; i < n; i++) if (an.line[i].uci !== an.mainline[i].uci) return i;
  return an.line.length > an.mainline.length ? an.mainline.length : null;
}

function analyzeUserMove(from, to, promotion) {
  const c = chessFromFen(currentFen());
  let m;
  try { m = c.move({ from, to, promotion: promotion || "q" }); } catch { renderAnalysis(); return; }
  const node = { san: m.san, uci: m.lan, from: m.from, to: m.to, fen: c.fen() };
  if (an.line[an.cur] && an.line[an.cur].uci === node.uci) an.cur++;
  else { an.line = an.line.slice(0, an.cur).concat([node]); an.cur++; }
  renderAnalysis();
}

function goto(ply) {
  an.cur = Math.max(0, Math.min(an.line.length, ply));
  renderAnalysis();
}

$("nav-first").addEventListener("click", () => navigate("first"));
$("nav-prev").addEventListener("click", () => navigate("prev"));
$("nav-next").addEventListener("click", () => navigate("next"));
$("nav-last").addEventListener("click", () => navigate("last"));
$("flip-btn").addEventListener("click", () => {
  board.flip();
  if (mode === "play") play.orientation = board.orientation; else an.orientation = board.orientation;
  syncEvalBarOrientation();
});
$("back-to-game").addEventListener("click", () => {
  const d = divergeIndex();
  an.line = an.mainline.slice();
  an.cur = d ?? an.cur;
  renderAnalysis();
});

function navigate(where) {
  if (mode === "play") {
    const n = play.game.history().length;
    let v = play.viewPly === null ? n : play.viewPly;
    v = where === "first" ? 0 : where === "prev" ? v - 1 : where === "next" ? v + 1 : n;
    v = Math.max(0, Math.min(n, v));
    play.viewPly = v === n ? null : v;
    renderPlay();
    return;
  }
  if (ed.active) return;
  const n = an.line.length;
  goto(where === "first" ? 0 : where === "prev" ? an.cur - 1 : where === "next" ? an.cur + 1 : n);
}

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) return;
  if (e.key === "ArrowLeft") { navigate("prev"); e.preventDefault(); }
  else if (e.key === "ArrowRight") { navigate("next"); e.preventDefault(); }
  else if (e.key === "ArrowUp") { navigate("first"); e.preventDefault(); }
  else if (e.key === "ArrowDown") { navigate("last"); e.preventDefault(); }
  else if (e.key === "f" || e.key === "F") $("flip-btn").click();
});

// ---- loading
$("load-btn").addEventListener("click", () => loadText($("pgn-input").value));
$("pgn-file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const text = await f.text();
  $("pgn-input").value = text.length > 20000 ? text.slice(0, 20000) + "\n…" : text;
  loadText(text);
  e.target.value = "";
});
$("setup-btn").addEventListener("click", () => openEditor(currentFen()));
$("edit-btn").addEventListener("click", () => openEditor(currentFen()));
$("load-another").addEventListener("click", () => { $("load-card").classList.remove("collapsed"); $("pgn-input").select(); });
$("game-pick").addEventListener("change", (e) => loadGameIndex(+e.target.value));

function showLoadError(msg) {
  const el = $("load-error");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

function splitPgnGames(text) {
  const t = text.replace(/\r\n?/g, "\n").trim();
  const parts = t.split(/\n\s*\n(?=\s*\[Event\s)/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function loadText(text) {
  showLoadError("");
  text = (text || "").trim();
  if (!text) { showLoadError("Paste a PGN or FEN first."); return; }
  // FEN?
  if (/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+(\s|$)/.test(text) && !text.includes("\n")) {
    let fen = text;
    const fields = fen.split(/\s+/);
    if (fields.length === 1) fen += " w - - 0 1";
    else if (fields.length < 6) fen = fields.concat(["w", "-", "-", "0", "1"].slice(fields.length - 1)).join(" ");
    try { new Chess(fen); } catch (e) { showLoadError("Invalid FEN: " + e.message); return; }
    $("game-pick").classList.add("hidden");
    setGame({ startFen: fen, headers: {}, moves: [] });
    return;
  }
  const games = splitPgnGames(text);
  an.games = games;
  const pick = $("game-pick");
  if (games.length > 1) {
    pick.innerHTML = games.map((g, i) => {
      const h = (k) => (g.match(new RegExp(`\\[${k}\\s+"([^"]*)"`)) || [])[1] || "?";
      return `<option value="${i}">${i + 1}. ${esc(h("White"))} vs ${esc(h("Black"))} (${esc(h("Result"))})</option>`;
    }).join("");
    pick.classList.remove("hidden");
  } else pick.classList.add("hidden");
  loadGameIndex(0);
}

function loadGameIndex(i) {
  const src = an.games[i];
  const c = new Chess();
  try {
    c.loadPgn(src);
  } catch (e) {
    // retry with comments/variations/NAGs stripped
    try { c.loadPgn(stripPgn(src)); }
    catch (e2) { showLoadError("Couldn't read that PGN: " + e.message); return; }
  }
  const headers = c.getHeaders ? c.getHeaders() : c.header();
  const hist = c.history({ verbose: true });
  const startFen = hist.length ? hist[0].before : c.fen();
  setGame({ startFen, headers, moves: hist });
  showLoadError("");
  $("load-card").classList.toggle("collapsed", hist.length > 0);
}

function stripPgn(s) {
  let out = s.replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ").replace(/\$\d+/g, " ");
  // remove nested variations
  let prev;
  do { prev = out; out = out.replace(/\([^()]*\)/g, " "); } while (out !== prev);
  return out;
}

function setGame({ startFen, headers, moves }) {
  engine.stop();
  an.reviewing = false;
  an.startFen = startFen;
  an.headers = headers || {};
  an.mainline = moves.map((m) => ({ san: m.san, uci: m.lan, from: m.from, to: m.to, fen: m.after }));
  an.line = an.mainline.slice();
  an.cur = 0;
  an.review = null;
  // orient to the user's side if this came from a Play game
  if (headers && (headers.White === "You" || headers.Black === "You")) {
    an.orientation = headers.Black === "You" ? "black" : "white";
    board.setOrientation(an.orientation);
    syncEvalBarOrientation();
  }
  $("review-summary").classList.add("hidden");
  $("eval-graph").classList.add("hidden");
  $("review-progress").classList.add("hidden");
  renderAnalysis();
}

// ---- engine lines
let analysisToken = 0;
let rafPending = false;
$("engine-toggle").addEventListener("change", () => renderAnalysis());
$("multipv-sel").addEventListener("change", () => { store.set("multipv", $("multipv-sel").value); renderAnalysis(); });
$("multipv-sel").value = store.get("multipv", "3");

async function startLiveAnalysis() {
  const token = ++analysisToken;
  an.lines = [];
  drawLines();
  if (an.reviewing || asleep()) return; // the review owns the engine
  if (!$("engine-toggle").checked) { engine.stop(); return; }
  const fen = currentFen();
  if (untouched()) { engine.stop(); return; }
  const c = chessFromFen(fen);
  if (c.isGameOver()) {
    engine.stop();
    if (c.isCheckmate()) { an.lines = [{ terminal: c.turn() === "w" ? "Black wins by checkmate" : "White wins by checkmate", pv: [] }]; setEvalBar(null, c.turn() === "w" ? -1 : 1); setEvalText("#"); }
    else { an.lines = [{ terminal: "Draw", cp: 0, mate: null, pv: [] }]; setEvalBar(0, null); }
    drawLines();
    return;
  }
  await engineReady();
  if (token !== analysisToken) return;
  engine.search(fen, { ...LIVE, multipv: +$("multipv-sel").value }, (lines) => {
    if (token !== analysisToken) return;
    an.lines = lines;
    if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; if (token === analysisToken) drawLines(); }); }
  });
}
// In the panel, don't spin up the engine just because chess.com was opened.
function untouched() { return embed && !an.line.length && an.startFen === DEFAULT_POSITION; }
// A full tab thinks until you move on. The panel stops after a while, since it
// sits on every chess.com page.
const LIVE = embed ? { movetime: 20000 } : { infinite: true };
function setEvalText(t) { $("evalbar-text").textContent = t; }

function pvToSan(fen, pv, max = 14) {
  const c = chessFromFen(fen);
  const out = [];
  let moveNo = +fen.split(" ")[5] || 1;
  let turn = fen.split(" ")[1];
  for (let i = 0; i < Math.min(pv.length, max); i++) {
    const u = pv[i];
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    if (turn === "w") out.push(`${moveNo}. ${m.san}`);
    else out.push(i === 0 ? `${moveNo}… ${m.san}` : m.san);
    if (turn === "b") moveNo++;
    turn = turn === "w" ? "b" : "w";
  }
  return out.join(" ");
}

function drawLines() {
  if (mode !== "analyze" || ed.active) return;
  const el = $("lines");
  const fen = currentFen();
  if (!$("engine-toggle").checked) {
    el.innerHTML = `<div class="muted">Engine off</div>`;
    $("depth-info").textContent = "";
    setEvalBar(0, null, { off: true });
    board.setArrows([]);
    return;
  }
  if (an.reviewing) { el.innerHTML = `<div class="muted">Engine busy with the game review…</div>`; return; }
  const lines = an.lines;
  if (untouched()) {
    setEvalBar(0, null);
    board.setArrows([]);
    return;
  }
  if (!lines.length) {
    el.innerHTML = `<div class="muted">Thinking…</div>`;
    $("depth-info").textContent = "";
    board.setArrows([]);
    return;
  }
  if (lines[0].terminal) {
    el.innerHTML = `<div class="muted">${lines[0].terminal}</div>`;
    $("depth-info").textContent = "";
    board.setArrows([]);
    return;
  }
  el.innerHTML = "";
  lines.forEach((l) => {
    const d = document.createElement("div");
    d.className = "line";
    const white = l.mate !== null ? l.mate > 0 : l.cp >= 0;
    d.innerHTML = `<span class="score ${white ? "w" : "b"}">${formatScore(l.cp, l.mate)}</span><span class="pv">${esc(pvToSan(fen, l.pv))}</span>`;
    d.title = "Click to play the first move";
    d.addEventListener("click", () => {
      const u = l.pv[0];
      if (u) analyzeUserMove(u.slice(0, 2), u.slice(2, 4), u[4]);
    });
    el.appendChild(d);
  });
  const top = lines[0];
  const nps = top.nps ? ` · ${(top.nps / 1000).toFixed(0)}k nodes/s` : "";
  $("depth-info").textContent = `depth ${top.depth}${nps}`;
  setEvalBar(top.cp, top.mate);
  const arrows = [];
  lines.slice(0, 3).forEach((l, i) => {
    const u = l.pv[0];
    if (!u) return;
    arrows.unshift({ from: u.slice(0, 2), to: u.slice(2, 4), color: i === 0 ? "#15781B" : "#3b6fb6", width: i === 0 ? 0.17 : 0.11, opacity: i === 0 ? 0.85 : 0.55 });
  });
  board.setArrows(arrows);
}

// ---- rendering
function renderAnalysis() {
  if (mode !== "analyze" || ed.active) return;
  const fen = currentFen();
  const c = chessFromFen(fen);
  const last = an.cur ? an.line[an.cur - 1] : null;
  board.setPosition(fen, { lastMove: last ? [last.from, last.to] : null, check: checkSquare(c) });

  const h = an.headers;
  if (h.White || h.Black) {
    const we = h.WhiteElo ? ` (${h.WhiteElo})` : "", be = h.BlackElo ? ` (${h.BlackElo})` : "";
    $("game-title").textContent = `${h.White || "?"}${we} vs ${h.Black || "?"}${be}${h.Result && h.Result !== "*" ? " · " + h.Result : ""}`;
  } else {
    $("game-title").textContent = an.mainline.length ? `Game · ${an.mainline.length} plies` : an.startFen === DEFAULT_POSITION ? "Starting position" : "Custom position";
  }

  document.documentElement.classList.toggle("untouched", untouched());
  const d = divergeIndex();
  $("variation-bar").classList.toggle("hidden", d === null || !an.mainline.length);

  const cls = an.review ? an.review.cls : [];
  const items = an.line.map((m, i) => ({
    san: m.san,
    variation: d !== null && i >= d,
    cls: d === null || i < d ? cls[i] : null,
  }));
  renderMoveList($("analyze-moves"), items, an.startFen, an.cur, goto, "No moves yet — move pieces for either side to explore");
  renderFeedback(d);
  renderGraphCursor();
  startLiveAnalysis();
  saveSession();
}

const CLS_INFO = {
  best: { label: "Best move", tag: "★" },
  excellent: { label: "Excellent", tag: "" },
  good: { label: "Good", tag: "" },
  inaccuracy: { label: "Inaccuracy", tag: "?!" },
  mistake: { label: "Mistake", tag: "?" },
  blunder: { label: "Blunder", tag: "??" },
};

function renderFeedback(d) {
  const el = $("feedback");
  const i = an.cur - 1;
  if (!an.review || i < 0 || (d !== null && i >= d) || !an.review.cls[i]) { el.classList.add("hidden"); return; }
  const k = an.review.cls[i];
  const prevEval = an.review.evals[i];
  const thisEval = an.review.evals[i + 1];
  const mv = an.line[i];
  const colors = { best: "var(--best)", excellent: "var(--excellent)", good: "var(--good)", inaccuracy: "var(--inacc)", mistake: "var(--mistake)", blunder: "var(--blunder)" };
  let html = `<b class="c-${k}">${esc(mv.san)} — ${CLS_INFO[k].label}</b> <span class="muted">(${formatScore(thisEval.cp, thisEval.mate)})</span>`;
  if (k !== "best" && prevEval.best && prevEval.best !== mv.uci) {
    const fenBefore = i === 0 ? an.startFen : an.line[i - 1].fen;
    const bestSan = pvToSan(fenBefore, [prevEval.best], 1).replace(/^\d+\.(…)?\s*/, "");
    html += `<br>Best was <b>${esc(bestSan)}</b> <span class="muted">(${formatScore(prevEval.cp, prevEval.mate)})</span>`;
  }
  el.innerHTML = html;
  el.style.borderLeftColor = colors[k];
  el.classList.remove("hidden");
}

// shared move-list renderer
function renderMoveList(el, items, startFen, cur, onClick, emptyText = "No moves yet") {
  el.innerHTML = "";
  if (!items.length) { el.innerHTML = `<div class="empty-note">${esc(emptyText)}</div>`; return; }
  let moveNo = +startFen.split(" ")[5] || 1;
  let turn = startFen.split(" ")[1];
  let idx = 0;
  const cell = (i) => {
    const it = items[i];
    const d = document.createElement("div");
    d.className = "mv" + (cur === i + 1 ? " current" : "") + (it.variation ? " variation" : "");
    d.innerHTML = esc(it.san);
    if (it.cls) {
      const t = CLS_INFO[it.cls].tag;
      if (t) d.innerHTML += ` <span class="tag c-${it.cls}">${t}</span>`;
    }
    d.addEventListener("click", () => onClick(i + 1));
    return d;
  };
  const blank = () => { const d = document.createElement("div"); d.className = "mv empty"; d.textContent = "…"; return d; };
  while (idx < items.length) {
    const n = document.createElement("div");
    n.className = "num";
    n.textContent = moveNo + ".";
    el.appendChild(n);
    if (turn === "b") { el.appendChild(blank()); el.appendChild(cell(idx)); idx++; turn = "w"; }
    else {
      el.appendChild(cell(idx)); idx++;
      if (idx < items.length) { el.appendChild(cell(idx)); idx++; } else el.appendChild(document.createElement("div"));
    }
    moveNo++;
  }
  const curEl = el.querySelector(".current");
  if (curEl) {
    const top = curEl.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  } else if (cur >= items.length) el.scrollTop = el.scrollHeight;
}

// ---- copy
$("copy-fen").addEventListener("click", () => copy(currentFen(), "FEN copied"));
$("copy-pgn").addEventListener("click", () => {
  const c = new Chess(an.startFen);
  for (const [k, v] of Object.entries(an.headers || {})) if (v) c.setHeader(k, v);
  if (an.startFen !== DEFAULT_POSITION) { c.setHeader("SetUp", "1"); c.setHeader("FEN", an.startFen); }
  for (const m of an.line) c.move({ from: m.from, to: m.to, promotion: m.uci[4] });
  copy(c.pgn(), "PGN copied");
});
function copy(text, msg) {
  navigator.clipboard.writeText(text).then(() => toast(msg), () => toast("Couldn't copy"));
}

// ================================================================= REVIEW
$("review-run").addEventListener("click", () => (an.reviewing ? cancelReview() : runReview()));
let reviewToken = 0;

function cancelReview() {
  reviewToken++;
  an.reviewing = false;
  engine.stop();
  $("review-progress").classList.add("hidden");
  $("review-run").textContent = "Run review";
  renderAnalysis();
}

async function runReview() {
  if (!an.mainline.length) { toast("Load a game with moves first"); return; }
  await engineReady();
  const token = ++reviewToken;
  analysisToken++;
  an.reviewing = true;
  engine.stop();
  drawLines();
  const depth = +$("review-depth").value;
  $("review-run").textContent = "Cancel";
  $("review-progress").classList.remove("hidden");
  $("review-summary").classList.add("hidden");
  const fens = [an.startFen, ...an.mainline.map((m) => m.fen)];
  const evals = [];
  engine.newGame();
  for (let i = 0; i < fens.length; i++) {
    if (token !== reviewToken) return;
    const pct = Math.round((i / fens.length) * 100);
    $("review-bar").style.width = pct + "%";
    $("review-pct").textContent = `Analyzing move ${Math.ceil(i / 2) || 1} of ${Math.ceil(an.mainline.length / 2)} · ${pct}%`;
    const c = chessFromFen(fens[i]);
    if (c.isCheckmate()) { evals.push({ cp: null, mate: c.turn() === "w" ? -1 : 1, best: null, terminal: true }); continue; }
    if (c.isGameOver()) { evals.push({ cp: 0, mate: null, best: null, terminal: true }); continue; }
    const res = await engine.search(fens[i], { depth, multipv: 1 });
    if (token !== reviewToken) return;
    if (!res) { i--; continue; }
    const l = res.lines[0] || { cp: 0, mate: null };
    evals.push({ cp: l.cp, mate: l.mate, best: res.bestmove });
  }

  const cls = [];
  const stats = { w: { loss: [], counts: {} }, b: { loss: [], counts: {} } };
  for (let i = 0; i < an.mainline.length; i++) {
    const mover = fens[i].split(" ")[1];
    const before = winPercent(evals[i].cp, evals[i].mate);
    const after = winPercent(evals[i + 1].cp, evals[i + 1].mate);
    const loss = Math.max(0, mover === "w" ? before - after : after - before);
    let k;
    if (evals[i].best && evals[i].best === an.mainline[i].uci) k = "best";
    else if (loss < 2) k = "excellent";
    else if (loss < 10) k = "good";
    else if (loss < 20) k = "inaccuracy";
    else if (loss < 30) k = "mistake";
    else k = "blunder";
    // a "loss" from an already-lost/won position shouldn't be flagged harshly
    cls.push(k);
    stats[mover].loss.push(loss);
    stats[mover].counts[k] = (stats[mover].counts[k] || 0) + 1;
  }
  an.review = { evals, cls, depth, stats };
  an.reviewing = false;
  $("review-progress").classList.add("hidden");
  $("review-run").textContent = "Run review";
  renderSummary();
  drawGraph();
  renderAnalysis();
}

function accuracy(losses) {
  if (!losses.length) return null;
  const accs = losses.map((l) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * l) - 3.1669)));
  return accs.reduce((a, b) => a + b, 0) / accs.length;
}

function renderSummary() {
  const r = an.review;
  const h = an.headers;
  const aw = accuracy(r.stats.w.loss), ab = accuracy(r.stats.b.loss);
  const fmt = (a) => (a === null ? "–" : a.toFixed(1));
  const rows = ["best", "excellent", "good", "inaccuracy", "mistake", "blunder"].map((k) =>
    `<div class="c-${k}">${CLS_INFO[k].label} ${CLS_INFO[k].tag ? `<span class="tag">${CLS_INFO[k].tag}</span>` : ""}</div><div class="n">${r.stats.w.counts[k] || 0}</div><div class="n">${r.stats.b.counts[k] || 0}</div>`
  ).join("");
  $("review-summary").innerHTML = `
    <div class="summary">
      <div class="hdr">Depth ${r.depth}</div><div class="hdr n">${esc(h.White || "White")}</div><div class="hdr n">${esc(h.Black || "Black")}</div>
      <div><b>Accuracy</b></div><div class="n acc">${fmt(aw)}</div><div class="n acc">${fmt(ab)}</div>
      ${rows}
    </div>`;
  $("review-summary").classList.remove("hidden");
}

function drawGraph() {
  const svg = $("eval-graph");
  const r = an.review;
  if (!r) { svg.classList.add("hidden"); return; }
  svg.classList.remove("hidden");
  const W = 600, H = 120, n = r.evals.length - 1 || 1;
  const pts = r.evals.map((e, i) => [(i / n) * W, H - (winPercent(e.cp, e.mate) / 100) * H]);
  const area = `M0,${H} ` + pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ") + ` L${W},${H} Z`;
  let marks = "";
  r.cls.forEach((k, i) => {
    if (k === "mistake" || k === "blunder" || k === "inaccuracy") {
      const [x, y] = pts[i + 1];
      const col = k === "blunder" ? "#d6453d" : k === "mistake" ? "#e58a2e" : "#e6b72e";
      marks += `<circle cx="${x}" cy="${y}" r="3.5" fill="${col}" vector-effect="non-scaling-stroke"/>`;
    }
  });
  svg.innerHTML = `
    <rect x="0" y="0" width="${W}" height="${H}" fill="#3a3732"/>
    <path d="${area}" fill="#e9e6de"/>
    <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
    ${marks}
    <line id="graph-cursor" x1="0" y1="0" x2="0" y2="${H}" stroke="#7fa650" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  renderGraphCursor();
}
$("eval-graph").addEventListener("click", (e) => {
  if (!an.review) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const n = an.review.evals.length - 1;
  const ply = Math.round(((e.clientX - rect.left) / rect.width) * n);
  an.line = an.mainline.slice();
  goto(ply);
});
function renderGraphCursor() {
  const c = document.getElementById("graph-cursor");
  if (!c || !an.review) return;
  const d = divergeIndex();
  const n = an.review.evals.length - 1 || 1;
  const ply = d !== null && an.cur > d ? d : an.cur;
  const x = (ply / n) * 600;
  c.setAttribute("x1", x); c.setAttribute("x2", x);
}


// ================================================================= BOARD EDITOR
const ed = { active: false, tool: "move", turn: "w", castling: "KQkq", saved: null };
const editorHooks = { getTool: () => ed.tool, onChange: () => edUpdate() };
const PALETTE = ["wk", "wq", "wr", "wb", "wn", "wp", "bk", "bq", "br", "bb", "bn", "bp"];

(function buildPalette() {
  const pal = $("palette");
  for (const p of PALETTE) {
    const b = document.createElement("button");
    b.className = "pal";
    b.dataset.tool = p;
    b.title = (p[0] === "w" ? "White " : "Black ") + { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" }[p[1]] + " — click to select, or drag onto the board";
    b.innerHTML = `<svg class="piece" viewBox="0 0 40 40"><use href="#${p}"></use></svg>`;
    b.addEventListener("pointerdown", (e) => { if (e.button === 0) board.startExternalDrag(p, e); });
    b.addEventListener("click", () => setTool(ed.tool === p ? "move" : p));
    pal.appendChild(b);
  }
  document.querySelectorAll(".tool").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
})();

function setTool(t) {
  ed.tool = t;
  document.querySelectorAll(".pal, .tool").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
}

function openEditor(fen) {
  if (an.reviewing) cancelReview();
  analysisToken++;
  engine.stop();
  const f = fen.split(" ");
  ed.active = true;
  ed.turn = f[1] === "b" ? "b" : "w";
  ed.castling = f[2] && f[2] !== "-" ? f[2] : "";
  setTool("move");
  board.setArrows([]);
  board.setPiecesMap(parseFenBoard(fen));
  board.setEditor(editorHooks);
  ["load-card", "analysis-card", "review-card"].forEach((id) => $(id).classList.add("hidden"));
  $("editor-card").classList.remove("hidden");
  edUpdate();
}

function closeEditor() {
  ed.active = false;
  analysisToken++;
  engine.stop();
  board.setEditor(null);
  board.setArrows([]);
  ["load-card", "analysis-card", "review-card"].forEach((id) => $(id).classList.remove("hidden"));
  $("editor-card").classList.add("hidden");
}

function castleOk(pos, c) {
  if (c === "K") return pos.e1 === "wk" && pos.h1 === "wr";
  if (c === "Q") return pos.e1 === "wk" && pos.a1 === "wr";
  if (c === "k") return pos.e8 === "bk" && pos.h8 === "br";
  if (c === "q") return pos.e8 === "bk" && pos.a8 === "br";
  return false;
}

function edFen() {
  const pos = board.getPiecesMap();
  const c = "KQkq".split("").filter((x) => ed.castling.includes(x) && castleOk(pos, x)).join("") || "-";
  return `${piecesToFenBoard(pos)} ${ed.turn} ${c} - 0 1`;
}

function edValidate(pos, fen) {
  const count = (p) => Object.values(pos).filter((x) => x === p).length;
  if (count("wk") !== 1) return count("wk") ? "White can only have one king." : "Add a white king.";
  if (count("bk") !== 1) return count("bk") ? "Black can only have one king." : "Add a black king.";
  for (const [sq, p] of Object.entries(pos)) {
    if (p[1] === "p" && (sq[1] === "1" || sq[1] === "8")) return "Pawns can't stand on the first or last rank.";
  }
  const other = fen.replace(/ [wb] /, ed.turn === "w" ? " b " : " w ");
  try {
    if (new Chess(other, { skipValidation: true }).inCheck())
      return `${ed.turn === "w" ? "Black" : "White"} is in check, so it must be ${ed.turn === "w" ? "Black" : "White"}'s move. Switch the side to move.`;
    new Chess(fen);
  } catch (e) { return e.message.replace(/^Invalid FEN: /, ""); }
  return null;
}

function edUpdate() {
  if (!ed.active || mode !== "analyze") return;
  saveSession();
  const pos = board.getPiecesMap();
  document.querySelectorAll(".castle-grid input").forEach((cb) => {
    const ok = castleOk(pos, cb.dataset.c);
    cb.disabled = !ok;
    cb.checked = ok && ed.castling.includes(cb.dataset.c);
  });
  document.querySelectorAll("#ed-turn button").forEach((b) => b.classList.toggle("active", b.dataset.v === ed.turn));
  const fen = edFen();
  if (document.activeElement !== $("ed-fen")) $("ed-fen").value = fen;
  const err = edValidate(pos, fen);
  $("ed-error").textContent = err || "";
  $("ed-error").classList.toggle("hidden", !err);
  $("ed-done").disabled = $("ed-play").disabled = !!err;

  const token = ++analysisToken;
  board.setArrows([]);
  const out = $("ed-eval");
  if (err) { engine.stop(); out.innerHTML = `<span class="muted">Fix the position to see Stockfish's evaluation.</span>`; setEvalBar(0, null, { off: true }); return; }
  const c = new Chess(fen);
  if (c.isGameOver()) $("ed-play").disabled = true;
  if (c.isCheckmate()) { engine.stop(); out.innerHTML = `<b>Checkmate</b> — ${c.turn() === "w" ? "Black" : "White"} has won.`; setEvalBar(null, c.turn() === "w" ? -1 : 1); return; }
  if (c.isStalemate()) { engine.stop(); out.innerHTML = `<b>Stalemate</b> — it's a draw.`; setEvalBar(0, null); return; }
  if (asleep()) return;
  out.innerHTML = `<span class="muted">Thinking…</span>`;
  engineReady().then(() => {
    if (token !== analysisToken) return;
    engine.search(fen, { ...LIVE, multipv: 1 }, (lines) => {
      if (token !== analysisToken || !ed.active) return;
      const l = lines[0];
      if (!l || !l.pv.length) return;
      const white = l.mate !== null ? l.mate > 0 : l.cp >= 0;
      out.innerHTML = `<span class="score ${white ? "w" : "b"}">${formatScore(l.cp, l.mate)}</span>Best: <b>${esc(pvToSan(fen, l.pv, 8))}</b> <span class="muted">· depth ${l.depth}</span>`;
      setEvalBar(l.cp, l.mate);
      const u = l.pv[0];
      board.setArrows([{ from: u.slice(0, 2), to: u.slice(2, 4), color: "#15781B", width: 0.17, opacity: 0.85 }]);
    });
  });
}

document.querySelectorAll("#ed-turn button").forEach((b) =>
  b.addEventListener("click", () => { ed.turn = b.dataset.v; edUpdate(); })
);
document.querySelectorAll(".castle-grid input").forEach((cb) =>
  cb.addEventListener("change", () => {
    ed.castling = [...document.querySelectorAll(".castle-grid input")].filter((x) => x.checked || (x.disabled && ed.castling.includes(x.dataset.c))).map((x) => x.dataset.c).join("");
    edUpdate();
  })
);
$("ed-start").addEventListener("click", () => {
  board.setPiecesMap(parseFenBoard(DEFAULT_POSITION));
  ed.turn = "w"; ed.castling = "KQkq";
  edUpdate();
});
$("ed-clear").addEventListener("click", () => { board.setPiecesMap({}); edUpdate(); });
$("ed-fen").addEventListener("change", () => {
  const v = $("ed-fen").value.trim();
  if (!/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+/.test(v)) { $("ed-fen").blur(); edUpdate(); toast("That doesn't look like a FEN"); return; }
  const f = v.split(/\s+/);
  board.setPiecesMap(parseFenBoard(v));
  ed.turn = f[1] === "b" ? "b" : "w";
  ed.castling = f[2] && f[2] !== "-" ? f[2] : "";
  $("ed-fen").blur();
  edUpdate();
});
$("ed-cancel").addEventListener("click", () => { closeEditor(); renderAnalysis(); });
$("ed-done").addEventListener("click", () => {
  const fen = edFen();
  closeEditor();
  $("load-card").classList.remove("collapsed");
  $("game-pick").classList.add("hidden");
  setGame({ startFen: fen, headers: {}, moves: [] });
});
$("ed-play").addEventListener("click", async () => {
  const fen = edFen();
  if (play.active && !play.result && play.game.history().length > 0 && !(await ask("Abandon your current game against Stockfish?", "Abandon"))) return;
  closeEditor();
  play.token++;
  play.active = false;
  play.result = null;
  savePlay();
  $("play-fen").value = fen;
  document.querySelector("details.fen-start").open = true;
  // you play the side to move by default
  colorChoice = fen.split(" ")[1];
  document.querySelectorAll("#color-seg button").forEach((x) => x.classList.toggle("active", x.dataset.v === colorChoice));
  renderAnalysis();
  setMode("play");
  toast("Position loaded — pick your settings and press Start game");
});

// ================================================================= SETTINGS
$("settings-btn").addEventListener("click", async () => {
  await engineReady();
  $("set-flavor").textContent = engine.flavor || "–";
  const max = engine.maxThreads || 1;
  const ti = $("threads-in");
  ti.max = max;
  ti.value = Math.min(settings.threads, max);
  ti.disabled = !engine.threaded;
  $("threads-max").textContent = `(this computer has ${navigator.hardwareConcurrency || "?"} logical cores)`;
  $("threads-val").textContent = ti.value + " thread" + (ti.value > 1 ? "s" : "");
  $("hash-sel").value = String(settings.hash);
  $("settings-modal").classList.remove("hidden");
});
$("threads-in").addEventListener("input", (e) => ($("threads-val").textContent = e.target.value + " thread" + (e.target.value > 1 ? "s" : "")));
$("settings-cancel").addEventListener("click", () => $("settings-modal").classList.add("hidden"));
$("settings-save").addEventListener("click", async () => {
  settings.threads = +$("threads-in").value;
  settings.hash = +$("hash-sel").value;
  store.set("settings", settings);
  $("settings-modal").classList.add("hidden");
  engine.stop();
  play.token++; analysisToken++;
  while (engine.busy) await new Promise((r) => setTimeout(r, 20));
  await engine.configure(settings);
  engine.onStatus("ready");
  toast("Engine settings saved");
  if (mode === "play") { play.thinking = false; renderPlay(); maybeEngineMove(); } else renderAnalysis();
});

// ================================================================= utils
function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
// In-page confirm: Chrome blocks confirm() inside a frame on another site.
function ask(question, yes) {
  $("ask-text").textContent = question;
  $("ask-yes").textContent = yes;
  $("ask-modal").classList.remove("hidden");
  $("ask-yes").focus();
  return new Promise((resolve) => {
    const close = (v) => { $("ask-modal").classList.add("hidden"); resolve(v); };
    $("ask-yes").onclick = () => close(true);
    $("ask-no").onclick = () => close(false);
  });
}
let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2200);
}

// ================================================================= boot
restorePlay();
board.setOrientation(play.orientation);
syncEvalBarOrientation();
if (restoreSession() === "analyze") setMode("analyze");
else { renderPlay(); maybeEngineMove(); }
tellPanel();

// expose for debugging / tests
window.__sfl = { engine, play, an, ed, board, loadText, runReview, setMode };
