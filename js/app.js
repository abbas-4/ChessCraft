import { Chess, DEFAULT_POSITION } from "../lib/chess.js";
import { Board, pieceSvg, mapFromFen, fenFromMap } from "./board.js";
import { Engine, winPercent } from "./engine.js";
import { moveWords, scoreWords, side, low } from "./words.js";

const $ = (id) => document.getElementById(id);
const icon = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  back: icon('<path d="M15 5l-7 7 7 7"/>'), next: icon('<path d="M9 5l7 7-7 7"/>'), 
  undo: icon('<path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>'), flip: icon('<path d="M7 4v15M3.5 15.5L7 19l3.5-3.5M17 20V5M13.5 8.5L17 5l3.5 3.5"/>'),
  erase: icon('<path d="M9 19h11M5.2 13.6L13.5 5.3a1.8 1.8 0 0 1 2.6 0l3 3a1.8 1.8 0 0 1 0 2.6L11 19H8l-2.8-2.8a1.8 1.8 0 0 1 0-2.6zM9.5 9.3l5.8 5.8"/>'),
  clear: icon('<path d="M4 4h16v16H4zM9 9l6 6M15 9l-6 6"/>'), full: icon('<path d="M4 4h16v16H4zM4 9h16M4 15h16"/>'),
  gear: icon('<path d="M3.500 7h9M17.500 7h3M3.500 17h3M11.500 17h9"/><circle cx="15" cy="7" r="2.500"/><circle cx="9" cy="17" r="2.500"/>'),
  hint: icon('<path d="M9 18h6M10 21h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-.5 1-.5 1.500h-6c0-.5.1-1-.5-1.500z"/>'), flag: icon('<path d="M6 21V4M6 4h12l-3 4.500 3 4.500H6"/>'),
};
const embed = document.documentElement.classList.contains("embed"); // running in the chess.com panel

// Saved state lives in extension storage, so the panel and the full tab share it.
const saved = await chrome.storage.local.get(["sfl.app", "sfl.power", "sfl.games"]);
const store = {
  get: (k, d) => saved["sfl." + k] ?? d,
  set: (k, v) => { saved["sfl." + k] = v; return chrome.storage.local.set({ ["sfl." + k]: v }); },
};
$("sprite").innerHTML = await fetch("assets/pieces.svg").then((r) => r.text());

const engine = new Engine();
const cores = navigator.hardwareConcurrency || 4;
const POWER = [
  { name: "Low", note: "Good for old laptops", threads: 1, hash: 64 },
  { name: "Normal", note: "Half your computer", threads: Math.max(1, cores >> 1), hash: 128 },
  { name: "High", note: "Strongest", threads: Math.max(1, Math.min(32, cores - 1)), hash: 256 },
];
let power = store.get("power", 2);
let engineDead = false, engineStart = null; // starts the first time it's needed
function engineReady() {
  return (engineStart ||= engine.init(POWER[power], embed).then(
    () => { engineDead = false; return true; },
    (e) => { console.error("ChessCraft engine:", e); engineStart = null; engineDead = true; refresh(); return false; }));
}
engine.onLost = () => { engineStart = null; resume(); };

let screen = "home";
let job = 0; // every new question to the engine gets a number, so late answers are ignored
let tipSeen = false;
let panelOpen = true;
const asleep = () => !panelOpen || document.hidden;

async function ask(fen, opts, onInfo) {
  const id = ++job;
  if (!(await engineReady()) || id !== job) return null;
  const r = await engine.search(fen, opts, onInfo && ((l) => id === job && onInfo(l)));
  return id === job ? r : null;
}
function hush() { job++; engine.stop(); }

const chessOf = (fen) => new Chess(fen, { skipValidation: true });
const kingSquare = (map, c) => Object.keys(map).find((s) => map[s] === c + "k");
const checkSq = (c) => (c.inCheck() ? kingSquare(mapFromFen(c.fen()), c.turn()) : null);
const toMove = (c, uci) => { try { return new Chess(c.fen(), { skipValidation: true }).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; } };
const targets = (c, sq) => { try { return c.moves({ square: sq, verbose: true }); } catch { return []; } };

function setBar(cp, mate) {
  const w = winPercent(cp ?? 0, mate);
  $("bar").classList.remove("off");
  $("bar-w").style.height = Math.max(3, Math.min(97, w)) + "%";
  $("bar").setAttribute("aria-label", mate === undefined && cp === undefined ? "Who is ahead" : scoreWords(cp, mate, "w"));
}

/* ------------------------------------------------------------ board */
const board = new Board($("board"), {
  canGrab: (sq) => (screen === "best" ? true : screen === "play" ? game.myTurn() && targets(game.c, sq).length > 0 : false),
  targets: (sq) => (screen === "best" ? (best.ok ? targets(chessOf(best.fen()), sq) : []) : screen === "play" && game.myTurn() ? targets(game.c, sq) : []),
  free: () => screen === "best",
  onMove: (f, t, p) => (screen === "best" ? best.play(f, t, p) : game.mine(f, t, p)),
  onFree: (f, t, p) => best.put(f, t, p),
  onTap: (sq) => {
    if (!$("tip").hidden) { $("tip").hidden = true; tipSeen = true; }
    return screen === "best" && best.tap(sq);
  },
});

/* ------------------------------------------------------------ 1. find the best move */
const HOMES = { K: ["e1wk", "h1wr"], Q: ["e1wk", "a1wr"], k: ["e8bk", "h8br"], q: ["e8bk", "a8br"] };
const atHome = (map, r) => HOMES[r].every((h) => map[h.slice(0, 2)] === h.slice(2));

const best = {
  s: null, old: [], tool: null, ok: false, move: null, note: "",
  load(fen) {
    const [, turn, castle, ep] = fen.split(" ");
    this.s = { map: mapFromFen(fen), turn, castle: castle === "-" ? "" : castle, ep, last: null };
  },
  fen() { const s = this.s; return `${fenFromMap(s.map)} ${s.turn} ${s.castle || "-"} ${s.ep} 0 1`; },
  save() { this.old.push(JSON.stringify(this.s)); if (this.old.length > 60) this.old.shift(); this.note = ""; },
  undo() { if (this.old.length) { this.s = JSON.parse(this.old.pop()); this.note = ""; this.update(); } },

  // a proper chess move
  play(from, to, promo) {
    const c = chessOf(this.fen());
    const m = c.move({ from, to, promotion: promo });
    this.save();
    this.load(c.fen());
    this.s.last = [m.from, m.to];
    this.update([m.from, m.to]);
  },
  // anything else: just put the piece there (or take it off the board)
  put(from, to, piece) {
    if (to && piece[1] === "p" && (to[1] === "1" || to[1] === "8")) { this.note = "Pawns can’t go there"; board.set(this.s.map, { last: this.s.last }); return this.paint(); }
    this.save();
    const map = { ...this.s.map }, was = this.s.map;
    if (from) delete map[from];
    if (to) {
      if (piece[1] === "k") { const k = kingSquare(map, piece[0]); if (k) delete map[k]; }
      map[to] = piece;
    }
    this.edited(map, was);
  },
  edited(map, was) {
    const castle = ["K", "Q", "k", "q"].filter((r) => atHome(map, r) && (this.s.castle.includes(r) || !atHome(was, r))).join("");
    this.s = { ...this.s, map, castle, ep: "-", last: null };
    if (this.wrongTurn() && !this.wrongTurn(this.s.turn === "w" ? "b" : "w")) this.s.turn = this.s.turn === "w" ? "b" : "w";
    this.update();
  },
  tap(sq) {
    if (!this.tool) return false;
    if (this.tool === "erase") { if (this.s.map[sq]) this.put(sq, null, this.s.map[sq]); }
    else if (this.s.map[sq] === this.tool) this.put(sq, null, this.tool);
    else this.put(null, sq, this.tool);
    return true;
  },
  pick(t) { this.tool = this.tool === t ? null : t; board.selected = null; board.render(); this.trays(); },
  clear() {
    this.save();
    if (Object.keys(this.s.map).length) this.s = { map: {}, turn: "w", castle: "", ep: "-", last: null };
    else this.load(DEFAULT_POSITION);
    this.tool = null;
    this.update();
  },
  turn(t) {
    if (t === this.s.turn) return;
    if (this.wrongTurn(t)) { this.note = `${side(this.s.turn)} is in check, so it’s ${side(this.s.turn)}’s turn`; return this.paint(); }
    this.save();
    this.s = { ...this.s, turn: t, ep: "-", last: null };
    this.update();
  },
  // the side that just moved can't still be in check
  wrongTurn(turn = this.s.turn) {
    const other = turn === "w" ? "b" : "w", k = kingSquare(this.s.map, other);
    if (!k || !kingSquare(this.s.map, turn)) return false;
    return chessOf(`${fenFromMap(this.s.map)} ${turn} - - 0 1`).isAttacked(k, turn);
  },
  problem() {
    const all = Object.values(this.s.map), n = (c) => all.filter((p) => p[0] === c).length;
    if (!all.length) return { text: "Put the pieces on the board" };
    for (const c of ["w", "b"]) if (!all.includes(c + "k")) return { text: `Add the ${side(c).toLowerCase()} king`, need: c + "k" };
    for (const c of ["w", "b"]) if (n(c) > 16) return { text: `Too many ${side(c).toLowerCase()} pieces` };
    const [a, b] = ["w", "b"].map((c) => kingSquare(this.s.map, c));
    if (Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) < 2 && Math.abs(a[1] - b[1]) < 2) return { text: "The kings are too close" };
    if (this.wrongTurn()) return { text: "Both kings are in check" };
    return null;
  },

  update(slide) {
    hush();
    this.move = null; this.words = null;
    this.bad = this.problem();
    this.ok = !this.bad;
    this.end = null;
    let check = null;
    if (this.ok) {
      const c = chessOf(this.fen());
      check = checkSq(c);
      if (c.isCheckmate()) { this.end = ["Checkmate!", `${side(c.turn() === "w" ? "b" : "w")} wins`]; setBar(0, c.turn() === "w" ? -1 : 1); }
      else if (c.isStalemate()) { this.end = ["It’s a draw", `${side(c.turn())} can’t move`]; setBar(0, null); }
      else if (c.isInsufficientMaterial()) { this.end = ["It’s a draw", "Not enough pieces to win"]; setBar(0, null); }
      else if (!asleep()) this.think(c);
    } else { $("bar").classList.add("off"); $("bar-w").style.height = "50%"; }
    board.set(this.s.map, { last: this.s.last, check, slide });
    this.trays();
    this.paint();
    keep();
  },
  think(c) {
    const show = (l) => {
      const x = l[0];
      if (!x?.pv?.length || (x.depth < 9 && x.mate === null)) return;
      const m = toMove(c, x.pv[0]);
      if (!m) return;
      setBar(x.cp, x.mate);
      const words = scoreWords(x.cp, x.mate, c.turn());
      if (this.move?.lan === m.lan && this.words === words) return;
      this.move = m; this.words = words;
      board.setArrow([m.from, m.to]);
      this.paint();
    };
    ask(c.fen(), { movetime: 3500, depth: 24 }, show).then((r) => r && show(r.lines));
  },

  trays() {
    const row = (c) => ["k", "q", "r", "b", "n", "p"].map((p) => {
      const id = c + p;
      return `<button class="${c === "w" ? "w" : "bk"}${this.bad?.need === id ? " need" : ""}" data-piece="${id}" aria-pressed="${this.tool === id}" aria-label="${side(c)} ${{ k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" }[p]}">${pieceSvg(id)}</button>`;
    }).join("");
    const empty = !Object.keys(this.s.map).length;
    const tools = [`<button class="t" data-tool="erase" aria-pressed="${this.tool === "erase"}">${I.erase}Erase</button>`, `<button class="t" data-tool="clear">${empty ? I.full : I.clear}${empty ? "Fill" : "Clear"}</button>`];
    const up = board.orientation === "white" ? "b" : "w";
    $("top").className = $("bottom").className = "strip tray";
    $("top").innerHTML = row(up) + tools[0];
    $("bottom").innerHTML = row(up === "b" ? "w" : "b") + tools[1];
  },
  paint() {
    $("undo").disabled = !this.old.length;
    tellPanel();
    const t = this.s.turn, m = this.move;
    let cls = "say", icon = "", a = "Thinking…", b = "", go = "";
    if (this.note) [cls, a] = ["say warn", this.note];
    else if (this.bad) [cls, a] = ["say warn", this.bad.text];
    else if (this.end) [a, b] = this.end;
    else if (engineDead) [cls, a] = ["say warn", "The engine couldn’t start here"];
    else if (m) { icon = pieceSvg(m.color + m.piece); a = moveWords(m); b = this.words; go = `<button class="go" id="play-it">Play it</button>`; }
    $("foot").innerHTML = `<div class="turn"><span id="tl">Whose turn?</span><div role="group" aria-labelledby="tl">${["w", "b"].map((c) =>
      `<button class="${c === "w" ? "w" : "bk"}" data-turn="${c}" aria-label="${side(c)}" aria-pressed="${t === c}">${pieceSvg(c + "k")}</button>`).join("")}</div></div>
      <div class="${cls}" aria-live="polite">${icon}<p><b>${a}</b>${b ? `<small>${b}</small>` : ""}</p>${go}</div>`;
  },
};

/* ------------------------------------------------------------ 2. play the computer */
const LEVELS = [
  { name: "Easy", note: "Makes mistakes", easy: true },
  { name: "Medium", note: "1350", elo: 1350 },
  { name: "Hard", note: "1800", elo: 1800 },
  { name: "Expert", note: "2400", elo: 2400 },
  { name: "Unbeatable", note: "Full strength" },
];
const choice = { color: "w", level: 0 };
function drawSetup() {
  $("sides").innerHTML = ["w", "b"].map((c) => `<button data-side="${c}" aria-pressed="${choice.color === c}"><span class="k ${c === "w" ? "w" : "bk"}">${pieceSvg(c + "k")}</span>${side(c)}</button>`).join("");
  $("levels").innerHTML = LEVELS.map((l, i) => `<button data-level="${i}" aria-pressed="${choice.level === i}"><i class="dots">${LEVELS.map((_, k) => `<i class="${k <= i ? "on" : ""}" style="height:${7 + k * 4}px"></i>`).join("")}</i><span>${l.name}</span><small>${l.note}</small></button>`).join("");
}

const game = {
  c: new Chess(), color: "w", level: 0, busy: false, over: null, hint: null,
  myTurn() { return !this.over && !this.busy && this.c.turn() === this.color; },
  id: 0,
  going() { return !this.over && this.c.history().length > 0; },
  start(color, level) {
    hush();
    Object.assign(this, { c: new Chess(), color, level, busy: false, over: null, hint: null, id: Date.now() });
    this.resume();
  },
  resume() {
    this.busy = false; this.hint = null;
    board.orient(this.color === "w" ? "white" : "black");
    setBar(0, null);
    this.update();
    this.turn();
  },
  last() { return this.c.history({ verbose: true }).at(-1); },
  mine(from, to, promotion) {
    this.hint = null;
    const m = this.c.move({ from, to, promotion });
    this.update([m.from, m.to]);
    this.turn();
  },
  ended() {
    const c = this.c;
    if (this.over) return true;
    if (c.isCheckmate()) { const won = c.turn() !== this.color; this.over = [won ? "You won!" : "You lost", "Checkmate"]; setBar(0, c.turn() === "w" ? -1 : 1); }
    else if (c.isStalemate()) this.over = ["It’s a draw", "No moves left"];
    else if (c.isInsufficientMaterial()) this.over = ["It’s a draw", "Not enough pieces to win"];
    else if (c.isThreefoldRepetition()) this.over = ["It’s a draw", "Same position three times"];
    else if (c.isDraw()) this.over = ["It’s a draw", "50 moves without progress"];
    if (this.over) this.record();
    return !!this.over;
  },
  record() { // the last few games show up under "Check my game"
    if (this.c.history().length < 2) return;
    const g = { id: this.id, color: this.color, won: this.over[0] === "You won!", title: this.over[0], level: LEVELS[this.level].name, pgn: this.c.pgn() };
    store.set("games", [g, ...store.get("games", []).filter((x) => x.id !== g.id)].slice(0, 5));
  },
  async turn() {
    if (this.ended()) { hush(); return this.update(); }
    if (this.c.turn() === this.color) { // quietly refresh the bar while you think
      const r = await ask(this.c.fen(), { movetime: 350 });
      if (r?.lines[0]) setBar(r.lines[0].cp, r.lines[0].mate);
      return;
    }
    if (asleep()) return; // carries on when the panel is open again
    this.busy = true; this.paint();
    const l = LEVELS[this.level], wait = new Promise((r) => setTimeout(r, 450));
    const r = await ask(this.c.fen(), l.easy ? { multipv: 8, depth: 4 } : { movetime: l.elo ? 700 : 1800, strength: l.elo ? { limit: true, elo: l.elo } : null });
    await wait;
    if (!r?.bestmove || !this.busy || screen !== "play") return;
    if (r.lines[0]) setBar(r.lines[0].cp, r.lines[0].mate);
    const uci = l.easy ? this.easy(r) : r.bestmove;
    const m = this.c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    this.busy = false;
    this.update([m.from, m.to]);
    this.turn();
  },
  // Easy: usually a sensible move, sometimes a poor or random one
  easy(r) {
    if (Math.random() < 0.18) { const all = this.c.moves({ verbose: true }); return all[Math.floor(Math.random() * all.length)].lan; }
    const l = r.lines.filter((x) => x.pv.length);
    return l.length ? l[Math.floor(Math.random() ** 1.6 * l.length)].pv[0] : r.bestmove;
  },
  undo() {
    if (!this.c.history().length) return;
    hush(); this.busy = false; this.over = null; this.hint = null;
    this.c.undo();
    if (this.c.turn() !== this.color) this.c.undo();
    this.update();
    this.turn();
  },
  async help() {
    if (!this.myTurn()) return;
    this.hint = "wait"; this.paint();
    const r = await ask(this.c.fen(), { movetime: 1000 });
    if (!r?.bestmove || screen !== "play") return;
    this.hint = toMove(this.c, r.bestmove);
    if (r.lines[0]) setBar(r.lines[0].cp, r.lines[0].mate);
    board.setArrow([this.hint.from, this.hint.to]);
    this.paint();
  },
  quit() { hush(); this.busy = false; this.over = ["You gave up", "Good try"]; this.record(); this.update(); },
  update(slide) {
    const l = this.last();
    board.set(mapFromFen(this.c.fen()), { last: l && [l.from, l.to], check: checkSq(this.c), slide });
    const gone = { w: [], b: [] };
    this.c.history({ verbose: true }).forEach((m) => m.captured && gone[m.color].push((m.color === "w" ? "b" : "w") + m.captured));
    const strip = (c) => `<span class="k ${c === "w" ? "w" : "bk"}">${pieceSvg(c + "k")}</span><b>${c === this.color ? "You" : `Computer · ${LEVELS[this.level].name}`}</b><span class="lost">${gone[c].sort((a, b) => "qrbnp".indexOf(a[1]) - "qrbnp".indexOf(b[1])).map(pieceSvg).join("")}</span>`;
    const down = board.orientation === "white" ? "w" : "b";
    $("top").className = $("bottom").className = "strip who";
    $("top").innerHTML = strip(down === "w" ? "b" : "w");
    $("bottom").innerHTML = strip(down);
    this.paint();
    keep();
  },
  paint() {
    const l = this.last(), none = !this.c.history().length;
    let a = "Your turn", b = l ? `Computer: ${low(moveWords(l))}` : "You go first";
    if (this.over) [a, b] = this.over;
    else if (engineDead) [a, b] = ["The engine couldn’t start here", ""];
    else if (this.c.turn() !== this.color) [a, b] = ["Computer is thinking…", ""];
    else if (this.hint === "wait") b = "Looking for a good move…";
    else if (this.hint) b = `Try: ${low(moveWords(this.hint))}`;
    else if (this.c.inCheck()) b = "You’re in check";
    const btns = this.over
      ? `<button id="again">Play again</button><button class="go" id="mistakes" ${none ? "disabled" : ""}>See my mistakes</button>`
      : `<button id="g-undo" ${none || (this.c.history().length < 2 && this.color === "b") ? "disabled" : ""}>${I.undo}Undo</button><button id="g-hint" ${this.myTurn() ? "" : "disabled"}>${I.hint}Hint</button><button id="g-quit">${I.flag}Give up</button>`;
    $("foot").innerHTML = `<div class="stack"><div class="line" aria-live="polite"><b>${a}</b><small>${b}</small></div><div class="btns">${btns}</div></div>`;
  },
};

/* ------------------------------------------------------------ 3. check a game */
const SAMPLES = [
  { won: false, color: "w", note: "Sample game, 7 moves", pgn: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1" },
  { won: false, color: "b", note: "Sample game, 7 moves", pgn: "1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0" },
  { won: true, color: "w", note: "Sample game, 17 moves", pgn: "1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0" },
];
let was = "w";
function gameList() {
  const today = new Date().toDateString();
  const own = store.get("games", []).map((g) => {
    const d = new Date(g.id), when = d.toDateString() === today ? "Today" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return { ...g, note: `${when}, against ${g.level}` };
  });
  return own.length < 3 ? [...own, ...SAMPLES] : own;
}
function drawPick() {
  $("games").innerHTML = gameList().map((g, i) => `<button class="card" data-game="${i}"><span class="k ${g.color === "w" ? "w" : "bk"}${g.won || g.title === "It’s a draw" ? "" : " fell"}">${pieceSvg(g.color + "k")}</span><span><b>${g.title ?? (g.won ? "You won" : "You lost")}</b><small>${g.note}</small></span>${I.next}</button>`).join("");
  $("was").innerHTML = ["w", "b"].map((c) => `<button data-was="${c}" aria-pressed="${was === c}">${side(c)}</button>`).join("");
}
function pasteMode(on) {
  $("paste").hidden = !on; $("games").hidden = on;
  document.querySelector("#s-pick h2").textContent = on ? "Paste a game" : "Pick a game";
  $("paste-btn").textContent = on ? "Check it" : "Paste a game";
  $("paste-btn").classList.toggle("go", on);
  $("pgn-bad").textContent = "";
}

// Reads a pasted game. Only the first one, if there are several.
function readGame(text) {
  const first = text.replace(/\r\n?/g, "\n").trim().split(/\n\s*\n(?=\s*\[Event\s)/)[0];
  let plain = first.replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ").replace(/\$\d+/g, " "), before;
  do { before = plain; plain = plain.replace(/\([^()]*\)/g, " "); } while (plain !== before);
  for (const t of [first, plain]) {
    const c = new Chess();
    try { c.loadPgn(t); if (c.history().length) return c; } catch {}
  }
  return null;
}

const review = {
  async start(pgn, color) {
    this.pgn = pgn;
    this.moves = readGame(pgn).history({ verbose: true });
    this.color = color; this.done = false; this.miss = []; this.i = 0;
    const id = (this.id = (this.id || 0) + 1);
    show("review");
    board.orient(color === "w" ? "white" : "black");
    setBar(0, null);
    $("top").className = "strip head2"; $("top").textContent = "Looking for mistakes…";
    $("bottom").className = "strip"; $("bottom").innerHTML = "";
    board.set(mapFromFen(this.moves[0].before));
    const ev = (this.ev = []), n = this.moves.length;
    $("foot").innerHTML = `<div class="stack"><div class="prog"><i id="pr"></i></div></div>`;
    for (let k = 0; k <= n; k++) {
      const fen = k < n ? this.moves[k].before : this.moves[n - 1].after, x = chessOf(fen);
      if (x.isCheckmate()) ev.push({ mate: x.turn() === "w" ? -1 : 1, cp: 0 });
      else if (x.isGameOver()) ev.push({ cp: 0, mate: null });
      else {
        const r = await ask(fen, { depth: 14, movetime: 700 });
        if (!r || id !== this.id || screen !== "review") return;
        ev.push({ cp: r.lines[0]?.cp ?? 0, mate: r.lines[0]?.mate ?? null, best: r.bestmove });
      }
      $("pr").style.width = (100 * (k + 1)) / (n + 1) + "%";
      if (k) { const m = this.moves[k - 1]; board.set(mapFromFen(m.after), { last: [m.from, m.to] }); setBar(ev[k].cp, ev[k].mate); }
    }
    const win = (e) => { const w = winPercent(e.cp, e.mate); return color === "w" ? w : 100 - w; };
    this.moves.forEach((m, k) => {
      if (m.color === color && m.lan !== ev[k].best && win(ev[k]) - win(ev[k + 1]) >= 10) this.miss.push(k);
    });
    this.ready();
    this.go(this.miss[0] ?? n - 1);
  },
  restore(r) {
    Object.assign(this, r, { moves: readGame(r.pgn).history({ verbose: true }), done: true });
    show("review");
    board.orient(r.color === "w" ? "white" : "black");
    this.ready(); this.go(r.i);
  },
  ready() {
    const n = this.moves.length;
    this.done = true;
    $("top").className = "strip head2";
    $("bottom").className = "strip track";
    const at = (k) => `calc(22px + 8px + (100% - 60px) * ${k / Math.max(1, n - 1)})`;
    $("bottom").innerHTML = `<input type="range" id="slide" min="0" max="${n - 1}" value="0" aria-label="Move">${this.miss.map((k) => `<i style="left:${at(k)}"></i>`).join("")}`;
  },
  go(k) {
    if (!this.done) return;
    const n = this.moves.length;
    this.i = k = Math.max(0, Math.min(n - 1, k));
    const m = this.moves[k], e = this.ev[k], which = this.miss.indexOf(k), bad = which >= 0;
    $("slide").value = k;
    $("top").textContent = bad ? `Mistake ${which + 1} of ${this.miss.length}` : this.miss.length ? `Move ${Math.floor(k / 2) + 1}` : "No big mistakes. Nice!";
    const who = m.color === this.color ? "You" : "They", w = moveWords(m);
    const said = w === "Castle" ? `${who} castled.` : `${who} played ${low(w)}.`;
    let line = "";
    if (bad) {
      const b = toMove(chessOf(m.before), e.best);
      board.set(mapFromFen(m.before), { marks: { [m.from]: "bad", [m.to]: "bad" }, arrow: [b.from, b.to] });
      setBar(e.cp, e.mate);
      const mate1 = b.san.endsWith("#");
      line = `<b>${moveWords(b)} ${mate1 ? "was checkmate" : "was better"}</b>`;
    } else {
      board.set(mapFromFen(m.after), { last: [m.from, m.to], check: checkSq(chessOf(m.after)), slide: [m.from, m.to] });
      setBar(this.ev[k + 1].cp, this.ev[k + 1].mate);
      line = `<b>${m.san.endsWith("#") ? "Checkmate" : scoreWords(this.ev[k + 1].cp, this.ev[k + 1].mate, m.color)}</b>`;
    }
    const next = this.miss.find((x) => x > k);
    const label = next === undefined ? (this.miss.length ? "First mistake" : "Done") : "Next mistake";
    $("foot").innerHTML = `<div class="stack"><div class="two" aria-live="polite"><span>${said}</span>${line}</div><div class="btns"><button class="sq1" id="r-prev" aria-label="Back one move" ${k ? "" : "disabled"}>${I.back}</button><button class="sq1" id="r-next" aria-label="Forward one move" ${k < n - 1 ? "" : "disabled"}>${I.next}</button><button class="go" id="r-miss">${label}</button></div></div>`;
    keep();
  },
  nextMiss() {
    if (!this.miss.length) return show("home");
    this.go(this.miss.find((x) => x > this.i) ?? this.miss[0]);
  },
};

/* ------------------------------------------------------------ screens */
const TITLES = { home: "ChessCraft", best: "Best move", setup: "Play", play: "Play", pick: "Check my game", review: "Check my game", power: "Settings" };
function show(s) {
  hush();
  screen = s;
  const onBoard = ["best", "play", "review"].includes(s);
  $("panel").dataset.screen = s;
  for (const k of ["home", "setup", "pick", "power"]) $("s-" + k).hidden = k !== s;
  $("s-board").hidden = !onBoard;
  $("title").textContent = TITLES[s];
  $("back").hidden = s === "home";
  $("gear").hidden = s !== "home";
  $("undo").hidden = s !== "best";
  $("flip").hidden = !onBoard;
  $("tip").hidden = !(s === "best" && !tipSeen);
  if (s === "setup") drawSetup();
  if (s === "power") drawPower();
  if (s === "pick") { pasteMode(false); drawPick(); }
  if (s === "best") {
    if (!best.s) best.load(DEFAULT_POSITION);
    board.orient("white"); best.tool = null; best.update();
  }
  tellPanel();
  keep();
}
// pick the thinking back up after the panel was hidden or the engine went away
function resume() {
  if (asleep()) return;
  if (screen === "best") best.update();
  if (screen === "play" && !game.over) { hush(); game.resume(); }
  if (screen === "review" && !review.done) review.start(review.pgn, review.color);
}
function drawPower() {
  $("powers").innerHTML = POWER.map((p, i) => `<button data-power="${i}" aria-pressed="${power === i}"><i class="dots">${POWER.map((_, k) => `<i class="${k <= i ? "on" : ""}" style="height:${9 + k * 6}px"></i>`).join("")}</i><span>${p.name}</span><small>${p.note}</small></button>`).join("");
}
function refresh() { if (screen === "best") best.paint(); if (screen === "play") game.paint(); }

const click = (id, fn) => $(id).addEventListener("click", fn);
$("back").innerHTML = I.back; $("gear").innerHTML = I.gear; $("undo").innerHTML = I.undo + "Undo"; $("flip").innerHTML = I.flip + "Flip";
click("back", () => {
  if (screen === "pick" && !$("paste").hidden) return pasteMode(false);
  show(screen === "review" ? "pick" : "home");
});
click("gear", () => show("power"));
click("powers", async (e) => {
  const b = e.target.closest("[data-power]");
  if (!b) return;
  power = +b.dataset.power;
  store.set("power", power);
  drawPower();
  if (!engineStart || !(await engineStart)) return;
  hush();
  while (engine.busy) await new Promise((r) => setTimeout(r, 30));
  engine.configure(POWER[power]);
});
click("undo", () => best.undo());
click("flip", () => {
  board.orient(board.orientation === "white" ? "black" : "white");
  $("bar").classList.toggle("flip", board.orientation === "black");
  if (screen === "best") best.trays();
  if (screen === "play") game.update();
});
const orient = board.orient.bind(board);
board.orient = (o) => { orient(o); $("bar").classList.toggle("flip", o === "black"); };

click("s-home", (e) => { const s = e.target.closest("[data-go]")?.dataset.go; if (!s) return;
  if (s === "setup" && game.going()) { show("play"); return game.resume(); } // carry on with your game
  show(s);
});
click("s-setup", (e) => {
  const b = e.target.closest("button");
  if (b?.dataset.side) choice.color = b.dataset.side;
  else if (b?.dataset.level) choice.level = +b.dataset.level;
  else return;
  drawSetup();
});
click("start", () => { show("play"); game.start(choice.color, choice.level); });
click("games", (e) => {
  const b = e.target.closest("[data-game]");
  if (!b) return;
  const g = gameList()[b.dataset.game];
  review.start(g.pgn, g.color);
});
click("was", (e) => { const c = e.target.closest("button")?.dataset.was; if (c) { was = c; drawPick(); } });
click("paste-btn", () => {
  if ($("paste").hidden) { pasteMode(true); $("pgn").focus(); return; }
  const text = $("pgn").value.trim();
  if (/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+(\s|$)/.test(text) && !text.includes("\n")) { // one position (FEN)
    const f = text.split(/\s+/);
    best.old = [];
    best.load([f[0], f[1] === "b" ? "b" : "w", /^[KQkq]+$/.test(f[2]) ? f[2] : "-", /^[a-h][36]$/.test(f[3]) ? f[3] : "-", "0 1"].join(" "));
    return show("best");
  }
  if (!text || !readGame(text)) { $("pgn-bad").textContent = text ? "That doesn’t look like a chess game" : "Paste a game first"; return; }
  review.start(text, was);
});

// piece rows: tap to pick, or drag straight onto the board
for (const id of ["top", "bottom"]) {
  $(id).addEventListener("pointerdown", (e) => {
    const p = e.target.closest("[data-piece]")?.dataset.piece;
    if (p && !e.button) { e.target.releasePointerCapture?.(e.pointerId); board.grabNew(p, e); }
  });
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.piece) best.pick(b.dataset.piece);
    else if (b?.dataset.tool === "erase") best.pick("erase");
    else if (b?.dataset.tool === "clear") best.clear();
    if (b && !$("tip").hidden) { $("tip").hidden = true; tipSeen = true; }
  });
  $(id).addEventListener("input", (e) => e.target.id === "slide" && review.go(+e.target.value));
}
let sure = 0;
click("foot", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.turn || b.id === "play-it") { $("tip").hidden = true; tipSeen = true; }
  if (b.dataset.turn) return best.turn(b.dataset.turn);
  switch (b.id) {
    case "play-it": return best.play(best.move.from, best.move.to, best.move.promotion);
    case "g-undo": return game.undo();
    case "g-hint": return game.help();
    case "g-quit":
      if (Date.now() - sure < 4000) { sure = 0; return game.quit(); }
      sure = Date.now(); b.textContent = "Sure?";
      setTimeout(() => { if (b.isConnected) b.innerHTML = I.flag + "Give up"; }, 4000);
      return;
    case "again": return show("setup");
    case "mistakes": { const g = game.c.pgn(), c = game.color; return review.start(g, c); }
    case "r-prev": return review.go(review.i - 1);
    case "r-next": return review.go(review.i + 1);
    case "r-miss": return review.nextMiss();
  }
});
addEventListener("keydown", (e) => {
  if (screen !== "review" || e.target.matches("textarea, input")) return;
  if (e.key === "ArrowLeft") review.go(review.i - 1);
  if (e.key === "ArrowRight") review.go(review.i + 1);
});

/* small pictures on the start screen */
const pic = (cells, arrow) => cells.map(([c, p]) => `<i class="${c}">${p ? pieceSvg(p) : ""}</i>`).join("") + (arrow ? `<svg viewBox="0 0 2 2" aria-hidden="true"><path d="${arrow}"/></svg>` : "");
$("pic-best").innerHTML = pic([["y", ""], ["d", "bp"], ["d y", "wr"], ["", ""]], "M.42 1.12V.55H.24L.5.16.76.55H.58V1.120Z");
$("pic-check").innerHTML = pic([["", "bn"], ["d", ""], ["d r", "wq"], ["r", ""]]);
$("pic-play").innerHTML = pic([["d", "wk"], ["", "bk"], ["", "wp"], ["d", "bp"]]);

/* ------------------------------------------------------------ the panel around us on chess.com */
function tellPanel(msg) {
  if (!embed) return;
  parent.postMessage(msg || { type: "state", title: $("title").textContent, back: !$("back").hidden, undo: !$("undo").hidden, undoOn: !$("undo").disabled, flip: !$("flip").hidden, home: screen === "home" }, "*");
}
function setAwake() {
  if (!asleep()) return resume();
  if (screen === "best") hush(); // a game or a check keeps going
}
if (embed) {
  document.addEventListener("visibilitychange", setAwake);
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data?.sfl) return;
    const { type, value } = e.data;
    if (type === "press" && ["back", "undo", "flip", "gear"].includes(value)) $(value).click();
    else if (type === "full") {
      keep(true).then(() => {
        chrome.runtime.sendMessage({ type: "full-tab" });
        tellPanel({ type: "popped-out" });
      });
    } else if (type === "visible" && value !== panelOpen) { panelOpen = value; setAwake(); }
  });
}

/* Remember where you were, so moving to another chess.com page (which reloads
   the panel) or to the full tab picks up from the same place. */
let keepTimer = null, booted = false;
function keep(now) {
  if (!booted) return;
  clearTimeout(keepTimer);
  if (!now) { keepTimer = setTimeout(() => keep(true), 150); return; }
  keepTimer = null;
  const g = game, r = review;
  return store.set("app", {
    screen, tipSeen, choice, best: best.s, old: best.old,
    game: { pgn: g.c.pgn(), color: g.color, level: g.level, over: g.over, id: g.id },
    review: r.pgn ? { pgn: r.pgn, color: r.color, ...(r.done && { ev: r.ev, miss: r.miss, i: r.i }) } : null,
  });
}
addEventListener("pagehide", () => { if (keepTimer) keep(true); });

function boot(d) {
  booted = true;
  if (!d) return show("home");
  tipSeen = d.tipSeen;
  Object.assign(choice, d.choice);
  if (d.best) { best.s = d.best; best.old = d.old || []; }
  if (d.game?.pgn) {
    const c = new Chess();
    try { c.loadPgn(d.game.pgn); Object.assign(game, d.game, { c }); } catch {}
  }
  if (d.screen === "play") { show("play"); return game.resume(); }
  if (d.screen === "review" && d.review) return d.review.ev ? review.restore(d.review) : review.start(d.review.pgn, d.review.color);
  show(d.screen in TITLES && d.screen !== "review" ? d.screen : "home");
}
boot(store.get("app", null));
window.__cc = { best, game, review, board, engine, screen: () => screen }; // for tests
