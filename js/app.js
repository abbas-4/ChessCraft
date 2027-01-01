import { Chess, DEFAULT_POSITION } from "../lib/chess.js";
import { Board, pieceSvg, mapFromFen, fenFromMap, arrowShapes } from "./board.js";
import { Engine, winPercent } from "./engine.js";
import { odd, searchOdd, stopOdd } from "./odd.js";
import { moveWords, shortWords, scoreWords, lossWords, gainWords, side, low, NAMES } from "./words.js";
import { POWERS, DEFAULT_POWER, powerFacts } from "./power.js";
import { movesFor, needsLines } from "./human.js";
import { listGames, savedGames, ago } from "./account.js";
import { readBoard } from "./vision.js";
import { RATINGS, rating, badge, shield, TICK, CROSS, rateGame, winFor } from "./rate.js";
import { checkGame, boardAt, FOUND } from "./check.js";
import { explain } from "./why.js";
import { play, playMove } from "./sound.js";
import { TRICKS, parse, split, allPuzzles, clockPuzzle, isRight, fromGame } from "./puzzles.js";
import { LINES, lineOf } from "./lines.js";

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // names from the web are only ever text
const icon = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  back: icon('<path d="M15 5l-7 7 7 7"/>'), next: icon('<path d="M9 5l7 7-7 7"/>'), 
  undo: icon('<path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>'), flip: icon('<path d="M7 4v15M3.5 15.5L7 19l3.5-3.5M17 20V5M13.5 8.5L17 5l3.5 3.5"/>'),
  erase: icon('<path d="M9 19h11M5.2 13.6L13.5 5.3a1.8 1.8 0 0 1 2.6 0l3 3a1.8 1.8 0 0 1 0 2.6L11 19H8l-2.8-2.8a1.8 1.8 0 0 1 0-2.6zM9.5 9.3l5.8 5.8"/>'),
  clear: icon('<path d="M4 4h16v16H4zM9 9l6 6M15 9l-6 6"/>'), full: icon('<path d="M4 4h16v16H4zM4 9h16M4 15h16"/>'),
  gear: icon('<path d="M3.500 7h9M17.500 7h3M3.500 17h3M11.500 17h9"/><circle cx="15" cy="7" r="2.500"/><circle cx="9" cy="17" r="2.500"/>'),
  hand: icon('<path d="M8 12V5.500a1.500 1.500 0 0 1 3 0V11V4a1.500 1.500 0 0 1 3 0v7V5.500a1.500 1.500 0 0 1 3 0V14c0 4-2.500 7-6.500 7-3 0-4.500-1.500-6-4l-2-3.500c-.8-1.500 1-2.500 2-1.300L8 14"/>'),
  pic: icon('<path d="M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17"/><circle cx="15.500" cy="9" r="1.300"/>'), screen: icon('<path d="M3 4h18v12H3zM8 20h8M12 16v4"/>'), look: icon('<circle cx="11" cy="11" r="6"/><path d="M15.500 15.500L20 20"/>'),
  hint: icon('<path d="M9 18h6M10 21h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-.5 1-.5 1.500h-6c0-.5.1-1-.5-1.500z"/>'), flag: icon('<path d="M6 21V4M6 4h12l-3 4.500 3 4.500H6"/>'),
  first: icon('<path d="M18 5l-7 7 7 7M7 5v14"/>'), last: icon('<path d="M6 5l7 7-7 7M17 5v14"/>'),
  on: icon('<path d="M5 12h13M12.500 6l6 6-6 6"/>'), yes: icon('<path d="M5 12.500l5 5 9.500-10.500"/>'), no: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  play: icon('<path d="M8 5l11 7-11 7z"/>'), pause: icon('<path d="M9 5v14M15 5v14"/>'),
};
const embed = document.documentElement.classList.contains("embed"); // running in the chess.com panel

// Saved state lives in extension storage, so the panel and the full tab share it.
const saved = await chrome.storage.local.get(["sfl.app", "sfl.power2", "sfl.games", "sfl.who", "sfl.me", "sfl.checked", "sfl.popped", "sfl.look", "sfl.puzzles", "sfl.mistakes", "sfl.points"]);
const store = {
  get: (k, d) => saved["sfl." + k] ?? d,
  set: (k, v) => { saved["sfl." + k] = v; return chrome.storage.local.set({ ["sfl." + k]: v }); },
};
$("sprite").innerHTML = await fetch("assets/pieces.svg").then((r) => r.text());

// Redraws part of the screen. The button you were on keeps the keyboard, and what [data-say]
// holds is read out by screen readers once it has stopped changing.
let sayTimer;
function fill(id, html) {
  const box = $(id), on = box.contains(document.activeElement) ? document.activeElement : null;
  const same = on && (on.id ? `#${on.id}` : [...on.attributes].filter((x) => x.name.startsWith("data-")).map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join(""));
  const keys = on?.matches(":focus-visible"), nth = [...box.querySelectorAll("button")].indexOf(on);
  box.innerHTML = html;
  if (same) box.querySelector(same)?.focus({ preventScroll: true });
  if (keys && !box.contains(document.activeElement)) ([...box.querySelectorAll("button")].slice(0, nth + 1).reverse().find((x) => !x.disabled) || box.querySelector("button:enabled") || $("board")).focus({ preventScroll: true }); // that button is gone: the nearest one
  const say = box.querySelector("[data-say]");
  if (!say) return;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { const t = [...say.querySelectorAll("b, small, :scope > span")].map((x) => x.textContent.trim()).filter(Boolean).join(", "); if ($("said").textContent !== t) $("said").textContent = t; }, 700);
}

const engine = new Engine();
// "power2": the choices changed in 2.1, so an old "High" starts on Balanced again
let power = store.get("power2", DEFAULT_POWER);
let engineDead = false, engineStart = null; // starts the first time it's needed
function engineReady() {
  return (engineStart ||= engine.init(POWERS[power], embed).then(
    () => { engineDead = false; return true; },
    (e) => { console.error("ChessCraft engine:", e); engineStart = null; engineDead = true; refresh(); return false; }));
}
const warm = () => { if (!asleep()) engineReady().then((ok) => ok && engine.impl.wake()).catch(() => {}); };
engine.onLost = () => { engineStart = null; resume(); };

let screen = "home";
let job = 0; // every new question to the engine gets a number, so late answers are ignored
let tipSeen = false, altSeen = false; // the two "you can move the pieces" tips
let panelOpen = true;
let playing = false; // full page only: a live game against a person is on in a chess.com tab
let onBot = false, hints = false; // panel only: a game against a bot is on the page, and its arrows are switched on
const asleep = () => (!panelOpen && !hints && !(review.onPage && screen === "review") && !(puzzle.onPage && screen === "play")) || document.hidden || playing;

async function ask(fen, opts, onInfo) {
  const id = ++job;
  if (playing) return null;
  if (odd(fen)) { // Stockfish would crash on it
    const r = await searchOdd(fen, opts, onInfo && ((l) => id === job && onInfo(l)));
    return id === job ? r : null;
  }
  if (!(await engineReady()) || id !== job) return null;
  const r = await engine.search(fen, opts, onInfo && ((l) => id === job && onInfo(l)));
  return id === job ? r : null;
}
function hush() { job++; engine.stop(); stopOdd(); }

const chessOf = (fen) => new Chess(fen, { skipValidation: true });
const kingSquare = (map, c) => Object.keys(map).find((s) => map[s] === c + "k");
const checkSq = (c) => (c.inCheck() ? kingSquare(mapFromFen(c.fen()), c.turn()) : null);
const toMove = (c, uci) => { try { return new Chess(c.fen(), { skipValidation: true }).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; } };
const targets = (c, sq) => { try { return c.moves({ square: sq, verbose: true }); } catch { return []; } };

const placing = (fen) => fen.split(" ")[0];
const spot = (fen) => Object.entries(mapFromFen(fen)).sort().join(); // a position the way content.js writes it
// The move that turns one position into another board, or the second of two moves (yours and the reply).
function moveTo(fen, want) {
  const all = (f) => chessOf(f).moves({ verbose: true }), hit = (l) => l.find((m) => placing(m.after) === want);
  const one = all(fen), m = hit(one);
  if (m) return m;
  for (const a of one) { const b = hit(all(a.after)); if (b) return b; }
}

const barWords = (cp, mate, over) => over || (mate ? `${side(mate > 0 ? "w" : "b")} can checkmate in ${Math.abs(mate)}` : mate === undefined && cp === undefined ? "Who is ahead" : scoreWords(cp, mate, "w"));
// The bar next to chess.com's board. It's wide enough for the score too, in pawns: 1.4, M5 for checkmate in 5, 1-0 when it's over
const pageBar = (cp, mate, over) => ({
  w: Math.max(3, Math.min(97, winPercent(cp ?? 0, mate))), black: (mate || cp || 0) < 0, say: barWords(cp, mate, over),
  text: over ? (mate ? (mate > 0 ? "1-0" : "0-1") : "½") : mate ? "M" + Math.abs(mate) : (Math.abs(cp ?? 0) / 100).toFixed(1),
});
function setBar(cp, mate, over) {
  const w = winPercent(cp ?? 0, mate), n = over ? 0 : Math.abs(mate ?? 0); // n: moves to a forced checkmate. A finished game has none left
  $("bar").classList.remove("off");
  $("bar-m").textContent = n ? "M\n" + n : "";
  $("bar-m").className = (mate < 0 ? "b" : "") + (n > 99 ? " long" : "");
  $("bar-w").style.height = Math.max(3, Math.min(97, w)) + "%";
  $("bar").setAttribute("aria-label", barWords(cp, mate, over));
}

const ARROWS = ["best", "second", "third"];

/* ------------------------------------------------------------ board */
const board = new Board($("board"), {
  canGrab: (sq) => (screen === "best" ? true : screen === "play" ? puzzle.myTurn() && targets(puzzle.c, sq).length > 0 : review.targets(sq).length > 0),
  targets: (sq) => (screen === "best" ? (best.ok ? targets(chessOf(best.fen()), sq) : []) : screen === "review" ? review.targets(sq) : screen === "play" && puzzle.myTurn() ? targets(puzzle.c, sq) : []),
  free: () => screen === "best",
  onMove: (f, t, p) => (screen === "best" ? best.play(f, t, p) : screen === "review" ? review.tryMove(f, t, p) : puzzle.mine(f, t, p)),
  onFree: (f, t, p) => best.put(f, t, p),
  onTap: (sq) => {
    hideTip();
    if (screen === "play") puzzle.start();
    return screen === "best" && best.tap(sq);
  },
});

let tipTimer;
function tip(text) {
  $("tip").textContent = text; $("tip").hidden = !text;
  clearTimeout(tipTimer);
  if (text) tipTimer = setTimeout(hideTip, 4000); // long enough to read, then out of the way
}
function hideTip() {
  if ($("tip").hidden) return;
  $("tip").hidden = true;
  if (screen === "review") altSeen = true; else tipSeen = true;
}

/* ------------------------------------------------------------ 1. find the best move */
// Who picks the move. Only "full" is the engine at full strength; the rest guess what
// a player with that rating would do. Green always means the best move, for everyone.
const WHO = [
  { id: "full", name: "Full power", note: "Strongest", chip: "Stockfish 19" },
  { id: "2850", name: "World class", elo: 2850 },
  { id: "2500", name: "Grandmaster", elo: 2500 },
  { id: "2000", name: "Expert", elo: 2000 },
  { id: "1500", name: "Club player", elo: 1500 },
  { id: "1000", name: "Casual player", elo: 1000 },
  { id: "300", name: "Beginner", elo: 300 },
];
let who = WHO.find((w) => w.id === store.get("who", "full")) || WHO[0];
const LAST = { w: "8", b: "1" }; // a pawn that gets here turns into something else
const HOMES = { K: ["e1wk", "h1wr"], Q: ["e1wk", "a1wr"], k: ["e8bk", "h8br"], q: ["e8bk", "a8br"] };
const atHome = (map, r) => HOMES[r].every((h) => map[h.slice(0, 2)] === h.slice(2));

const best = {
  s: null, old: [], tool: null, ok: false, picks: null, note: "",
  load(fen) {
    const [, turn, castle, ep] = fen.split(" ");
    this.s = { map: mapFromFen(fen), turn, castle: castle === "-" ? "" : castle, ep, last: null };
    this.note = "";
  },
  fen() { const s = this.s; return `${fenFromMap(s.map)} ${s.turn} ${s.castle || "-"} ${s.ep} 0 1`; },
  warn(text) {
    this.note = text; this.paint();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.note === text) { this.note = ""; if (screen === "best") this.paint(); } }, 3000);
  },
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
    playMove(m.san);
  },
  // anything else: just put the piece there (or take it off the board)
  put(from, to, piece) {
    if (to && piece[1] === "p" && to[1] === LAST[piece[0]]) return this.warn("Pawns can’t go there");
    this.save();
    const map = { ...this.s.map }, was = this.s.map;
    if (from) delete map[from];
    if (to) {
      if (piece[1] === "k") { const k = kingSquare(map, piece[0]); if (k) delete map[k]; }
      map[to] = piece;
    }
    this.edited(map, was);
    play(to && was[to] ? "capture" : "move");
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
    if (this.wrongTurn(t)) return this.warn(`${side(this.s.turn)} is in check, so it’s ${side(this.s.turn)}’s turn`);
    this.save();
    this.s = { ...this.s, turn: t, ep: "-", last: null };
    this.update();
  },
  // the side that just moved can't still be in check
  wrongTurn(turn = this.s.turn) {
    const k = kingSquare(this.s.map, turn === "w" ? "b" : "w");
    return !!k && chessOf(`${fenFromMap(this.s.map)} ${turn} - - 0 1`).isAttacked(k, turn);
  },
  problem() {
    const all = Object.values(this.s.map);
    if (!all.length) return { text: "Put the pieces on the board" };
    for (const c of ["w", "b"]) if (all.filter((p) => p === c + "k").length > 1) return { text: `Only one ${side(c).toLowerCase()} king` };
    if (Object.entries(this.s.map).some(([q, p]) => p[1] === "p" && q[1] === LAST[p[0]])) return { text: "Pawns can’t be on the last row" };
    const [a, b] = ["w", "b"].map((c) => kingSquare(this.s.map, c));
    if (a && b && Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) < 2 && Math.abs(a[1] - b[1]) < 2) return { text: "The kings are too close" };
    if (this.wrongTurn()) return { text: "Both kings are in check" };
    return null;
  },

  update(slide) {
    hush();
    this.picks = null;
    this.bad = this.problem();
    this.ok = !this.bad;
    this.end = null;
    let check = null;
    if (this.ok) {
      const c = chessOf(this.fen()), gone = ["w", "b"].find((x) => !Object.values(this.s.map).some((p) => p[0] === x));
      check = checkSq(c);
      if (gone) { this.end = [`${side(gone === "w" ? "b" : "w")} wins`, `${side(gone)} has no pieces left`]; setBar(0, gone === "w" ? -1 : 1, "Game over"); }
      else if (c.isCheckmate()) { this.end = ["Checkmate!", `${side(c.turn() === "w" ? "b" : "w")} wins`]; setBar(0, c.turn() === "w" ? -1 : 1, "Checkmate"); }
      else if (c.isStalemate()) { this.end = ["It’s a draw", `${side(c.turn())} can’t move`]; setBar(0, null); }
      else if (!odd(this.fen()) && c.isInsufficientMaterial()) { this.end = ["It’s a draw", "Not enough pieces to win"]; setBar(0, null); }
      else if (!asleep()) this.think(c);
    } else { $("bar").classList.add("off"); $("bar-w").style.height = "50%"; }
    board.set(this.s.map, { last: this.s.last, check, slide });
    this.trays();
    this.paint();
    keep();
  },
  // picks: [{ m, kind: which arrow, small: words under the move }]
  setPicks(picks) {
    this.picks = picks;
    board.setArrows(picks.map((p) => ({ sq: [p.m.from, p.m.to], kind: p.kind })));
    shot.hint();
    this.paint();
  },
  think(c) {
    // the players only know normal chess, so with other pieces it's always the best moves
    const me = c.turn(), small = odd(c.fen()), elo = small ? 0 : who.elo, quick = elo && !needsLines(elo);
    let shown = 0, top1 = null;
    const read = (l) => l.filter((x) => x?.pv?.length).map((x) => ({ m: toMove(c, x.pv[0]), x })).filter((p) => p.m);
    const show = (l, last) => {
      const x = l[0];
      if (!x?.pv?.length || (!last && x.depth < (small ? 4 : 10) && x.mate === null)) return;
      if (!last && Date.now() - shown < (x.pv[0] === top1 ? 600 : 100)) return; // so the buttons don't jump around
      shown = Date.now(); top1 = x.pv[0];
      setBar(x.cp, x.mate);
      if (elo) { if (!last) draw(l).catch(() => {}); return; } // if it can't be loaded, that's said at the end
      const top = winFor(me, x);
      this.setPicks(read(l).slice(0, 3).map((p, i) => ({ m: p.m, kind: ARROWS[i], small: i ? lossWords(top - winFor(me, p.x)) : this.bestWords(p.x, me) })));
    };
    if (!elo) {
      ask(c.fen(), { movetime: POWERS[power].think, multipv: 3, settle: true }, show).then((r) => r && show(r.lines, true));
      return;
    }
    // Shows the likely moves with what the engine knows so far. Gives back the ones it hasn't looked at.
    let turn = 0;
    const draw = async (l, more = []) => {
      const id = job, n = ++turn, likely = (await movesFor(c.fen(), elo, { lines: l })).slice(0, 3);
      if (id !== job || n !== turn) return null; // a newer answer is already on its way
      const lines = read(l), seen = new Map([...lines, ...read(more)].map((p) => [p.m.lan, p.x])), top = winFor(me, lines[0].x);
      let blue = 1;
      this.setPicks(likely.map((x) => {
        const m = toMove(c, x.uci), e = seen.get(m.lan), isBest = m.lan === lines[0].m.lan;
        return { m, kind: isBest ? "best" : ARROWS[blue === 1 ? blue++ : 2], small: isBest ? "Best move" : e ? lossWords(top - winFor(me, e)) : "", p: x.p < 0.01 ? "Under 1" : Math.round(x.p * 100) };
      }));
      return likely.map((x) => x.uci).filter((u) => !seen.has(u));
    };
    (async () => {
      const r = await ask(c.fen(), { movetime: quick ? 1000 : 1800, multipv: quick ? 3 : 8, settle: true }, show);
      if (!r?.lines.length) return;
      const id = job;
      show(r.lines, true);
      try {
        const miss = await draw(r.lines);
        if (!miss?.length) return; // now see how good the moves are that the engine didn't list
        const e = await ask(c.fen(), { movetime: 500, multipv: miss.length, searchmoves: miss });
        if (e) await draw(r.lines, e.lines);
      } catch (e) {
        console.error("ChessCraft players:", e);
        if (id === job) { this.picks = null; this.note = "Couldn’t load this player"; this.paint(); }
      }
    })();
  },
  bestWords(x, me) { return x.mate && x.mate > 0 === (me === "w") ? `${kingSquare(this.s.map, me === "w" ? "b" : "w") ? "Checkmate" : "Wins"} in ${Math.abs(x.mate)}` : "Best move"; },

  trays() {
    const row = (c) => ["k", "q", "r", "b", "n", "p"].map((p) => {
      const id = c + p;
      return `<button class="${c === "w" ? "w" : "bk"}" data-piece="${id}" aria-pressed="${this.tool === id}" aria-label="${side(c)} ${NAMES[p]}">${pieceSvg(id)}</button>`;
    }).join("");
    const empty = !Object.keys(this.s.map).length;
    const tools = [`<button class="t" data-tool="erase" aria-pressed="${this.tool === "erase"}">${I.erase}Erase</button>`, `<button class="t" data-tool="clear">${empty ? I.full : I.clear}${empty ? "Fill" : "Clear"}</button>`];
    const up = board.orientation === "white" ? "b" : "w";
    $("top").className = $("bottom").className = "strip tray";
    fill("top", row(up) + tools[0]);
    fill("bottom", row(up === "b" ? "w" : "b") + tools[1]);
  },
  paint() {
    if (this.held) return; // a button that is being pressed isn't swapped for a new one: see pointerup
    $("undo").disabled = !this.old.length;
    tellPanel();
    const t = this.s.turn;
    let warn = true, a = "", b = "", moves = "";
    if (this.note) a = this.note;
    else if (this.bad) a = this.bad.text;
    else if (this.end) { [a, b] = this.end; warn = false; }
    else if (engineDead) a = "The engine couldn’t start here";
    else if (this.picks) moves = this.picks.map((p, i, all) => `<button class="mv ${p.kind}" data-play="${i}">${pieceSvg(p.m.color + p.m.piece)}<span><b>${shortWords(p.m, all.some((q) => q !== p && shortWords(q.m) === shortWords(p.m)))}</b><small>${p.small}</small>${p.p ? `<small>${p.p}% likely</small>` : ""}</span></button>`).join("");
    else moves = ARROWS.map((k) => `<div class="mv wait"></div>`).join("");
    const small = this.ok && odd(this.fen()), label = small ? "Small engine, for unusual pieces" : who.elo ? `${who.name}, ${who.elo}` : who.chip, watching = shot.video || shot.direct;
    fill("foot", `<div class="stack">
      <div class="ask1"><div class="turn" role="group" aria-label="Whose turn?">${["w", "b"].map((c) =>
        `<button class="${c === "w" ? "w" : "bk"}" data-turn="${c}" aria-label="${side(c)}" aria-pressed="${t === c}">${pieceSvg(c + "k")}</button>`).join("")}<span>${side(t)}’s turn</span></div>
        <button id="use-pic" aria-label="Use a picture">${I.pic}<small><span>Use a </span>picture</small></button>
        ${$("grab").hidden && !onBot ? "" : `<button id="see" class="${watching ? "on" : ""}" aria-label="${watching ? "Stop watching my screen" : "See my screen"}">${I.screen}<small>${watching ? "Stop<span> watching</span>" : "<span>See my </span>screen"}</small></button>`}
        <button id="who-btn" aria-label="Who’s picking the move? ${label}"><span><small>${small ? "Unusual pieces" : who.elo ? `Rating ${who.elo}` : "Full power, 3600+"}</small><b>${small ? "Small engine" : who.elo ? who.name : who.chip}</b></span>${I.next}</button></div>
      ${moves ? `<div class="mvs" ${this.picks ? "data-say" : 'role="img" aria-label="Thinking"'}>${moves}</div>` : `<div class="say${warn ? " warn" : ""}" data-say><p><b>${a}</b>${b ? `<small>${b}</small>` : ""}</p></div>`}</div>`);
  },
};

$("foot").addEventListener("pointerdown", () => { best.held = screen === "best"; });
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => {
  if (!best.held) return;
  best.held = false;
  setTimeout(() => { if (screen === "best" && !best.held) best.paint(); }); // after the click itself
});

/* ------------------------------------------------------------ 2. puzzles */
function drawTricks() {
  const heart = '<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21C-6 9 4-4 12 4.5C20-4 30 9 12 21Z"/></svg>';
  const pic = { yours: '<img src="crew/detective.webp" alt="">', clock: `<span class="two-min">${heart.repeat(3)}<b>2:00</b></span>` };
  fill("tricks", Object.entries(TRICKS).map(([id, t]) => `<button data-trick="${id}"><i>${pic[id] || pieceSvg(t.pic)}</i><b>${t.name}</b><small>${t.note}</small></button>`).join(""));
}
const learned = () => store.get("puzzles", {}).open || []; // openings you played without a mistake or a hint
function drawLines() {
  fill("lines", ["w", "b"].map((c) => `<h3>You play ${side(c)}</h3>` + LINES.map(([color, name], n) => (color === c
    ? `<button class="card" data-line="${n}"><span class="k ${c === "w" ? "w" : "bk"}">${pieceSvg(c + "k")}</span><b>${name}</b>${learned().includes(color + name) ? `<i class="known">${I.yes}<span class="sr">Learned</span></i>` : I.next}</button>` : "")).join("")).join(""));
}

const BULB = shield(`<g class="ln" transform="translate(4.500 4) scale(.62)">${I.hint.replace(/<\/?svg[^>]*>/g, "")}</g>`, "Hint", "bulb");
const RUN = 120000; // Beat the clock: two minutes
// Runs inside chess.com's page, where its board has these controls. fens: the puzzle's position, then the one after each
// move. It has to end up on the last one. Only what's on the board goes there, never the answer. marks: the squares to
// colour. chess.com's board does that itself, just like in its own puzzles.
async function setBoard(fens, moves, flipped, gentle, marks) {
  const game = () => document.querySelector("wc-chess-board, chess-board")?.game;
  for (let i = 0; i < 40 && !game()?.load; i++) await new Promise((r) => setTimeout(r, 100)); // the page is still loading
  const g = game(), key = (fen) => fen.split(" ", 2).join(" "), on = (i) => key(g.getFEN()) === key(fens.at(i));
  if (!g?.load || !/^(\/[a-z]{2,3}(-[a-z]{2,4})?)?\/analysis\/?$/i.test(location.pathname)) return false;
  if (gentle && !fens.some((_, i) => on(i)) && !g.getFEN().startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w")) return false;
  if (!moves.length) g.setOptions({ flipped }); // an opening starts on the board that may be there already
  if (!on(-1)) {
    if (moves.length && on(-2)) g.move({ ...moves.at(-1), animate: true });
    else try { g.undo(); } catch {} // a wrong move that is taken back
  }
  if (!on(-1)) {
    g.load({ fen: fens[0] });
    g.setOptions({ flipped });
    for (const m of moves) g.move(m);
  }
  try {
    const color = { good: "#acce59", bad: "#ff7769", hinted: "#1baca6" };
    g.markings.removeAll();
    g.markings.addMany(Object.entries(marks).map(([square, k]) => ({ type: "highlight", data: { square, color: color[k], opacity: 0.5 } })));
  } catch {} // the puzzle works without them
  return on(-1);
}
const puzzle = {
  // mode: a key of TRICKS. line: the puzzle as it's written in the file. log: the moves on the board. wrong: yours wasn't the answer.
  // over: null | "solved" | "gave". busy: the engine is looking at your move. them: who you played, if it's from your own game. n: which one it is in its list.
  // run: Beat the clock only, { left, lives, log, seen, on, over }
  // paid: your first answer has been counted. gain: the points it gave or took. hint: it's on the board now. helped: you had one
  // onPage: it's on chess.com's own board, or on its way there. there: that board is ready. puts, done: how often we set it, and the last one that finished
  c: new Chess(), log: [], moves: [], line: "", mode: "", them: "", n: 0, color: "w", wrong: false, busy: false, over: null, hint: false, helped: false, run: null, timer: 0, beat: 0,
  paid: false, gain: 0, onPage: false, there: false, gentle: false, since: 0, late: 0, puts: 0, done: 0, marks: {},
  myTurn() { return !!this.line && !this.over && !this.wrong && !this.busy && !this.run?.over && this.c.turn() === this.color; },
  load(line, mode, them = "", over = null, n = 0) {
    const p = parse(line), c = new Chess(p.fen), log = over ? p.moves.map((u) => c.move(split(u))) : [];
    clearTimeout(this.timer);
    Object.assign(this, p, { c, log, line, mode, them, over, n, wrong: false, busy: false, hint: false, helped: false, paid: false, gain: 0 });
  },
  clear() { this.stop(); Object.assign(this, { line: "", mode: "", them: "", log: [], c: new Chess(), color: "w", over: null, wrong: false, busy: false, run: null }); },
  // picked: you chose it from the tiles, so chess.com goes to its analysis board if it isn't there yet
  // n: which opening
  async next(mode, picked = false, n = this.n + 1) {
    const from = screen, all = await allPuzzles().catch(() => null);
    if (!all || screen !== from) return;
    this.clear(); this.mode = mode;
    if (mode === "clock") { this.run = { left: RUN, lives: 3, log: [], seen: new Set(), on: false, over: null }; this.deal(all); }
    else if (mode === "open") this.load(lineOf(n % LINES.length), mode, "", null, n % LINES.length);
    else if (mode === "yours") {
      const [first] = store.get("mistakes", []);
      if (first) this.load(first.line, mode, first.them);
    } else {
      const list = all.filter((l) => l.startsWith(mode + ",")), n = store.get("puzzles", {})[mode] || 0; // how far you are in each trick
      this.load(list[n % list.length], mode, "", null, n);
    }
    if (screen !== "play") show("play");
    if (picked || !this.onPage) this.toPage(picked);
    this.resume();
  },
  deal(all) {
    const line = clockPuzzle(all, this.solved(), this.run.seen);
    this.run.seen.add(line);
    this.load(line, "clock");
  },
  // Solved or given up: it had its turn. Until then the same one comes back
  finish(how) {
    this.over = how;
    if (this.mode === "yours") {
      const all = store.get("mistakes", []), it = all.find((o) => o.line === this.line);
      if (it) store.set("mistakes", [...all.filter((o) => o !== it), it]);
    } else if (!this.run && this.mode !== "open") store.set("puzzles", { ...store.get("puzzles", {}), [this.mode]: this.n + 1 });
  },
  // Points work like chess.com's: a puzzle above your level gives more and costs less. Only your first answer counts, and a hint halves it.
  // Openings don't give any: you play them over and over. They get a tick in the list instead.
  score(ok) {
    if (this.run || this.paid) return;
    if (this.mode === "open") {
      const key = this.color + this.id;
      this.paid = true;
      if (ok && !this.helped && !learned().includes(key)) store.set("puzzles", { ...store.get("puzzles", {}), open: [...learned(), key] });
      return;
    }
    const now = store.get("points", 400), gap = ((this.rating || now) - now) / 400;
    const d = Math.max(1, Math.round((ok && this.helped ? 10 : 20) / (1 + 10 ** (ok ? -gap : gap))));
    this.paid = true; this.gain = ok ? d : Math.max(100 - now, -d); // never under 100
    store.set("points", now + this.gain);
  },
  again() { this.load(this.line, this.mode, this.them, null, this.n); this.paid = this.mode !== "open"; this.resume(); }, // you know the answer by now
  resume() { board.orient(this.color === "w" ? "white" : "black"); this.update(); this.step(); },
  // The other side's moves play themselves. After "Give up", so do yours.
  step() {
    clearTimeout(this.timer);
    if (!this.line || this.wrong || this.busy || this.log.length >= this.moves.length || (this.onPage && !this.there)) return;
    if (this.over ? this.over !== "gave" : this.c.turn() === this.color) return;
    this.timer = setTimeout(() => {
      if (screen !== "play") return; // resume() carries on
      const m = this.c.move(split(this.moves[this.log.length]));
      this.log.push(m);
      this.update([m.from, m.to]);
      this.step();
    }, this.run ? 60 : 600);
  },
  async mine(from, to, promotion) {
    const want = this.moves[this.log.length], m = this.c.move({ from, to, promotion }), run = this.run;
    this.log.push(m);
    let ok = isRight(m, this.c, want, this.trick);
    if (ok && this.log.length < this.moves.length && !this.c.isCheckmate()) { this.hint = false; this.update([from, to]); return this.step(); } // right, and there's more to come
    if (!ok && this.mode === "yours") {
      this.busy = true; this.update([from, to]);
      ok = await this.asGood(m);
      if (this.log.at(-1) !== m) return; // you've moved on
      this.busy = false;
      if (ok === null) { this.wrong = true; return this.undo(); } // paused before there was an answer: your move again
      this.score(ok);
      ok ? this.finish("solved") : (this.wrong = true);
      this.update();
    } else {
      this.score(ok);
      ok ? this.finish("solved") : (this.wrong = true);
      if (run) { run.log.push(ok); if (!ok) run.lives--; }
      this.update([from, to]);
    }
    if (run) this.timer = setTimeout(async () => {
      if (!run.lives) return this.end("Out of lives!");
      if (!ok) return this.undo();
      const all = await allPuzzles();
      if (this.run === run && !run.over) { this.deal(all); this.resume(); }
    }, 700);
    else if (ok && !this.c.isCheckmate()) play("end", 350); // checkmate already has its own sound
  },
  // In your own games another move can be just as good as the saved one, so the engine compares them. null: it couldn't look
  async asGood(m) {
    const want = this.moves[1], r = await ask(m.before, { movetime: 700, multipv: 2, searchmoves: [want, m.lan] });
    if (!r) return engineDead ? false : null;
    const [a, b] = [want, m.lan].map((u) => r.lines.find((l) => l.pv[0] === u));
    return !!a && !!b && winFor(m.color, a) - winFor(m.color, b) < 2; // the same line between "excellent" and "good" as in rate.js
  },
  undo() {
    if (!this.wrong) return;
    this.c.undo(); this.log.pop(); this.wrong = false;
    this.update();
  },
  help() { if (this.busy) return; this.undo(); if (this.myTurn()) { this.hint = this.helped = true; this.update(); } },
  quit() {
    if (this.run) return this.end("Run over");
    if (this.busy) return;
    this.undo(); this.score(false); this.finish("gave"); this.update(); this.step();
  },

  /* ---- Beat the clock */
  solved() { return this.run.log.filter(Boolean).length; },
  start() { // the first tap on the board
    const r = this.run;
    if (!r || r.on || r.over) return;
    r.on = true;
    let last = performance.now();
    this.beat = setInterval(() => {
      const now = performance.now();
      if (!asleep()) r.left = Math.max(0, r.left - (now - last)); // it waits while you can't see the board
      last = now;
      r.left ? this.face() : this.end("Time’s up!");
    }, 200);
  },
  end(why) { this.stop(); this.run.over = why; this.update(); play("end"); },
  stop() { clearInterval(this.beat); clearTimeout(this.timer); },
  face() { // only the clock itself changes, five times a second
    const s = Math.ceil(this.run.left / 1000), t = document.querySelector("#foot time");
    if (t) t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    document.querySelector("#foot .ring")?.style.setProperty("--left", this.run.left / RUN);
  },

  update(slide) {
    if (screen !== "play") return; // resume() draws it when you come back
    const l = this.log.at(-1), mark = this.wrong ? "bad" : l?.color === this.color && !this.busy ? "good" : "", next = this.moves[this.log.length];
    const marks = mark ? { [l.from]: mark, [l.to]: mark } : this.hint && this.myTurn() ? { [next.slice(0, 2)]: "hinted", ...(this.mode === "open" && { [next.slice(2, 4)]: "hinted" }) } : {}; // nobody can guess an opening: show the whole move
    board.set(mapFromFen(this.c.fen()), { last: l && [l.from, l.to], check: checkSq(this.c), slide, marks, badge: mark && { sq: l.to, cls: mark, html: mark === "good" ? TICK : CROSS } });
    if (slide && !this.onPage) playMove(l.san); // chess.com's board makes its own sound
    this.run ? this.paintRun() : this.paint();
    this.marks = marks; this.mark = mark;
    this.put();
    keep();
  },

  /* ---- in the panel: the puzzle is on chess.com's own board, and you move the pieces there */
  // gentle: only if that board isn't being used for something else
  toPage(go, gentle = false) {
    if (!embed || !this.line) return;
    this.there = false; this.gentle = gentle;
    this.page(true);
    this.late = setTimeout(() => this.page(false), 10000); // no board came: use ours
    keep(true).then(() => tellPanel({ type: "puzzle", on: true, go })).then((r) => { if (r === "nobody") this.page(false); }); // that can load a new page, where it goes on
  },
  page(on) {
    clearTimeout(this.late);
    this.onPage = on;
    if (!on) this.there = false;
    $("panel").classList.toggle("onpage", on);
    tellPanel();
    if (!on) this.step();
  },
  leave() {
    if (this.there) myTab.then((t) => chrome.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", func: () => document.querySelector("wc-chess-board, chess-board")?.game?.markings?.removeAll() })).catch(() => {});
    this.page(false); tellPanel({ type: "puzzle", on: false });
    if (this.run) this.clear();
  },
  async put() {
    if (!this.there) return;
    const id = ++this.puts, tab = await myTab;
    const args = [[this.fen, ...this.log.map((m) => m.after)], this.log.map(({ from, to, promotion }) => (promotion ? { from, to, promotion } : { from, to })), this.color === "b", this.gentle, this.marks];
    const ok = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: setBoard, args }).then(([r]) => r.result, () => false);
    if (id !== this.puts) return;
    this.done = id; this.gentle = false;
    if (!this.there) return;
    ok ? tellPanel({ type: "puzzle", on: true }) : this.page(false); // on: tell us what's on it now
  },
  // What chess.com's board shows now. Nothing: you went to a page without that board
  saw(g) {
    if (screen !== "play" || !this.onPage) return;
    if (!g) return this.page(false);
    if (!this.there) { clearTimeout(this.late); this.there = true; this.since = Date.now(); this.put(); return this.step(); }
    if (this.puts !== this.done) return; // we're just changing it, and ask again after that
    const now = fenFromMap(g.map), last = this.log.at(-1), from = (fen) => chessOf(fen).moves({ verbose: true }).find((m) => placing(m.after) === now);
    if (now === placing(this.c.fen())) return tellPanel({ type: "mark", id: g.id, look: this.mark && { svg: this.mark === "good" ? TICK : CROSS, color: this.mark === "good" ? "#6da338" : "#f0604d", to: last.to, top: true } });
    if (this.over || this.run?.over) return; // solved: play on as you like
    const m = from(this.c.fen());
    if (m && this.myTurn()) { this.start(); return this.mine(m.from, m.to, m.promotion); }
    if (this.wrong && now === placing(last.before)) return this.undo(); // you stepped back there
    // Not your turn, or you stepped away: put it back. Anything else is a board of your own, so that one is yours, unless the page was still loading.
    if (m || [this.fen, ...this.log.map((x) => x.after)].some((f) => placing(f) === now) || Date.now() - this.since < 4000) this.put();
    else this.page(false);
  },
  words() {
    const t = TRICKS[this.mode], [a, b, say] = t.go, x = NAMES[this.piece], m = this.log.at(-1);
    if (!this.line) return ["Nothing", "yet.", "Check a game first."];
    const open = this.mode === "open", next = this.moves[this.log.length];
    if (this.over === "gave") return ["There", "it is.", open ? "Watch, then start over." : "That was the one. Next!"];
    if (this.wrong) return ["Not", "that.", open ? "Not in this opening. Hit Undo." : "Nope. Hit Undo and try again."];
    if (this.over && !this.c.isCheckmate() && this.mode === "yours") return [...t.won, explain({ before: m.before, move: m, cls: "best", best: m, last: this.log[0] })];
    if (this.over) { const [c, d, won] = (this.c.isCheckmate() ? TRICKS.mate : t).won; return [c, d, won(x)]; }
    if (this.busy) return [a, b, "Let me check…"];
    if (this.hint) return [a, b, open ? `${moveWords(toMove(this.c, next))}.` : `Psst. Look at your ${NAMES[this.c.get(next.slice(0, 2)).type]}.`];
    return [a, b, (this.log.length > 1 && t.then) || say(x)];
  },
  // what the pawn's words are about: an icon and a word or two
  state() {
    if (this.over) return this.over === "gave" ? ["", CROSS, "The answer"] : ["", TICK, "Solved"];
    if (this.wrong) return ["", CROSS, "Incorrect"];
    if (this.log.at(-1)?.color === this.color && !this.busy) return ["", TICK, "Correct"]; // they're about to answer
    return this.hint ? ["", BULB, "Hint"] : [this.color, "", `${side(this.color)} to move`];
  },
  paint() {
    const [cls, icon, head] = this.state(), pts = this.wrong || this.over ? this.gain : 0;
    const [a, b, say] = this.words(), size = a.length > 6 ? 112 : 122; // as wide as the panel allows
    const open = this.mode === "open", did = this.log.filter((m) => m.color === this.color).length - this.wrong;
    const about = open ? `<span>${esc(this.id)}</span><b>${did}/${Math.ceil(this.moves.length / 2)}</b>` : `${this.them ? `<span>vs ${esc(this.them)}</span>` : ""}<b>Rating ${store.get("points", 400)}</b>`;
    const btns = !this.line ? `<button class="go" id="p-check">Check my game</button>`
      : this.over ? `<button id="p-again">${I.undo}Start over</button><button class="go" id="p-next">${I.on}Next ${open ? "opening" : "puzzle"}</button>`
      : `<button id="p-undo" ${this.wrong ? "" : "disabled"}>${I.undo}Undo</button><button id="p-hint">${I.hint}Hint</button><button id="p-quit">${I.flag}Give up</button>`;
    fill("foot", `<div class="pz"><div class="tell" data-say>${this.line ? `<span class="vs">${about}${pts ? `<b class="${pts > 0 ? "up" : "down"}">${pts > 0 ? "+" : "−"}${Math.abs(pts)}</b>` : ""}</span>` : ""}<b class="big" style="--size:${size}">${a} <em>${b}</em></b><div class="pal"><img src="crew/puzzle-pawn.webp" alt=""><small class="${say.length > 60 ? "long" : ""}">${this.line ? `<b class="st"><i aria-hidden="true" class="${cls}">${icon}</i>${head}</b>` : ""}<span>${esc(say)}</span></small></div></div><div class="btns${this.line ? "" : " one"}">${btns}</div></div>`);
  },
  paintRun() {
    const r = this.run, n = this.solved(), last = r.log.slice(-8);
    const heart = (k) => `<svg viewBox="0 0 24 22" aria-hidden="true"${k < r.lives ? "" : ' class="lost"'}><path d="M12 21C-6 9 4-4 12 4.5C20-4 30 9 12 21Z"/></svg>`;
    fill("foot", `<div class="pz clock"><div class="tell"><div class="ring"><div data-say><b>${n}</b><small>solved</small>${r.over ? `<span class="sr">${r.over}</span>` : ""}</div></div>${r.over ? `<b class="ended">${r.over}</b>` : "<time></time>"}<div class="hearts" role="img" aria-label="Lives left: ${r.lives}">${[0, 1, 2].map(heart).join("")}</div><div class="marks" role="img" aria-label="Last answers: ${last.map((ok) => (ok ? "right" : "wrong")).join(", ") || "none"}">${last.map((ok) => (ok ? `<i>${I.yes}</i>` : `<i class="no">${I.no}</i>`)).join("")}</div></div><div class="btns one">${r.over ? `<button class="go" id="p-next">${I.undo}Play again</button>` : `<button id="p-quit">${I.flag}Give up</button>`}</div></div>`);
    this.face();
  },
};

/* ------------------------------------------------------------ 3. check a game */
// Your chess.com games, plus any you played against the computer here before puzzles took its place.
let was = "w";
const mine = { name: null, games: [], more: false, state: "", form: false, show: 20 }; // state: "" | loading | nobody | offline | busy
const checked = () => store.get("checked", {}); // game id -> what we found, so a game is only checked once
const SAID = { won: "Beat", lost: "Lost to", drew: "Drew with" };
const RESULT = { "You won!": "won", "It’s a draw": "drew" };

function gameList() {
  const here = store.get("games", []).map((g) => ({ id: "pc" + g.id, pgn: g.pgn, color: g.color, result: RESULT[g.title] || "lost", them: "the computer", extra: g.level, when: g.id }));
  return [...(mine.name ? mine.games : []), ...here].sort((a, b) => b.when - a.when);
}
// { name, typed } was typed here, { name, auto } was found by content.js on chess.com, { off } means "forget me"
const savedName = () => store.get("me", null)?.name || null;
// tried: a name that was just typed. It's only saved once chess.com knows it.
async function openPick(fresh = true, tried = null) {
  if (fresh) mine.trying = tried;
  const name = mine.trying || savedName();
  if (name !== mine.name) Object.assign(mine, { name, label: "", games: [], more: false, state: "", form: false, show: 20 });
  if (!name || (!fresh && mine.games.length)) return drawPick();
  mine.state = "loading"; drawPick();
  if (!mine.games.length) {
    const old = await savedGames(name);
    if (mine.name !== name) return;
    if (old?.games?.length) { mine.games = old.games; mine.label = old.name; drawPick(); }
  }
  took(name, await listGames(name));
}
async function took(name, r) {
  if (mine.name !== name) { if (!savedName()) chrome.storage.local.remove("sfl.mygames"); return; } // forgotten while this was on its way
  if (r.ok) Object.assign(mine, { label: r.name, games: r.games, more: r.more, state: "" });
  else mine.state = r.why;
  const set = r.ok && mine.trying && store.set("me", { name: mine.name = r.name, typed: true });
  if (r.ok) mine.trying = null;
  if (screen === "pick") drawPick();
  await set;
  if (embed && r.ok) checkSoon(); // the full page has its own engine, and one at a time is enough
}
// background.js has the newest games checked, or stops that when you're forgotten
const checkSoon = () => chrome.runtime.sendMessage({ type: "check-soon" }).catch(() => {});
async function older() {
  mine.show += 20;
  if (gameList().length >= mine.show || !mine.more) return drawPick();
  mine.state = "loading"; drawPick();
  took(mine.name, await listGames(mine.name, { more: true }));
}
function drawPick() {
  const { name, state } = mine, list = gameList(), bad = state === "nobody";
  const form = !name || mine.form || bad;
  if (!(form && !bad && document.activeElement === $("me-name"))) $("me").innerHTML = form
    ? `<form id="me-form"><label for="me-name">${bad ? `Can’t find “${esc(name)}” on chess.com` : "Want your games checked? What’s your chess.com username?"}</label><div><input id="me-name" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="60" value="${esc(name || "")}"><button class="go">Show my games</button></div>${savedName() || store.get("me", null)?.off ? "" : "<small>Signed in on chess.com? Open it and I’ll find you by myself.</small>"}${savedName() ? '<button type="button" class="link" id="me-forget">Forget me and my games</button>' : store.get("me", null)?.off ? '<button type="button" class="link" id="me-auto">Find me automatically</button>' : ""}</form>`
    : `<p><span>Games by <b>${esc(mine.label || name.replace(/^.*\/(?=[^/?#]+)|[?#].*$/g, ""))}</b></span><button id="me-not">Not you?</button></p>`;
  const note = { offline: "Can’t reach chess.com right now.", busy: "chess.com is busy. Try again in a minute." }[state];
  const found = checked();
  fill("games", (note ? `<p class="note">${note}${mine.games.length ? " These are from last time." : ""}</p>` : "")
    + list.slice(0, mine.show).map((g) => {
      const f = found[g.id + g.color], m = f?.miss.length, a = f?.acc?.[g.color], wow = f?.cls?.some((c, i) => c === "brilliant" && (i % 2 ? "b" : "w") === (/\[FEN "\S+ b /.test(g.pgn) ? { w: "b", b: "w" }[g.color] : g.color));
      return `<button class="card ${g.result}" data-game="${esc(g.id)}"><span class="k ${g.color === "w" ? "w" : "bk"}${g.result === "lost" ? " fell" : ""}">${pieceSvg(g.color + "k")}</span><span><b>${SAID[g.result]} ${esc(g.them)}</b><small>${ago(g.when)}${g.extra ? `, ${g.extra}` : g.moves ? `, ${g.moves} moves` : ""}${m === undefined ? "" : ` <em>${a == null ? "" : `${a}%, `}${m ? `${m} mistake${m > 1 ? "s" : ""}` : "no mistakes"}</em>`}${wow ? badge("brilliant") : ""}</small></span>${I.next}</button>`;
    }).join("")
    + (state === "loading" && !mine.games.length ? '<div class="card wait"></div>'.repeat(3) : "")
    + (!state && name && !form && !mine.games.length && !mine.more ? '<p class="note">No games yet. Play one on chess.com, then come back.</p>' : "")
    + ((mine.more || list.length > mine.show) && !form ? `<button id="older" ${state === "loading" ? "disabled" : ""}>${state === "loading" ? "Getting more…" : "Older games"}</button>` : ""));
}

/* ------------------------------------------------------------ 4. read the board from a picture */
const shot = {
  from: "home", got: null, n: 0,
  mac: /Mac/.test(navigator.platform),
  // ui: "ask" | "reading" | "found" | "paste"
  draw(ui, bad = "") {
    if (ui === "ask" || ui === "paste") this.stop(); // starting over with another picture
    this.ui = ui;
    $("shot-ask").hidden = ui !== "ask" && ui !== "reading";
    $("shot-found").hidden = ui !== "found";
    $("paste").hidden = ui !== "paste";
    $("shot-bad").textContent = bad;
    $("drop").classList.toggle("reading", ui === "reading");
    if (ui === "ask") fill("look", ["On", "Off"].map((t) => `<button data-look="${t}" aria-pressed="${store.get("look", false) === (t === "On")}">${t}</button>`).join(""));
    if (ui === "ask") $("drop").innerHTML = `${I.pic}<b>Paste a screenshot</b><span class="keys"><kbd>${this.mac ? "⌘" : "Ctrl"}</kbd> + <kbd>V</kbd></span><small>or tap here to choose a picture</small>`;
    if (ui === "reading") $("drop").innerHTML = `${I.look}<b>Reading the board…</b>`;
    if (ui === "paste") {
      fill("was", ["w", "b"].map((c) => `<button data-was="${c}" aria-pressed="${was === c}">${side(c)}</button>`).join(""));
      $("pgn-bad").textContent = "";
    }
    if (ui === "found") this.drawFound();
  },
  drawFound() {
    const g = this.got, up = g.white === "bottom", doubt = new Set(g.doubts);
    $("mini").innerHTML = Array.from({ length: 64 }, (_, i) => {
      const f = up ? i % 8 : 7 - (i % 8), row = up ? 8 - (i >> 3) : 1 + (i >> 3), sq = "abcdefgh"[f] + row;
      return `<i class="${(f + row) % 2 ? "" : "d"}${doubt.has(sq) ? " q" : ""}">${g.map[sq] ? pieceSvg(g.map[sq]) : ""}</i>`;
    }).join("");
    $("shot-sure").textContent = g.sure < 0.5 ? "I’m not sure I got this right. Compare the two boards. You can fix pieces next." : "If a piece is wrong, you can fix it next.";
    // with only a few pieces left, a board looks the same upside down: ask instead of guessing
    $("shot-side").hidden = !!g.sideSure;
    fill("shot-side-pick", ["w", "b"].map((c) => `<button data-below="${c}" aria-pressed="${up === (c === "w")}">${side(c)}</button>`).join(""));
    fill("shot-turn", ["w", "b"].map((c) => `<button data-turn="${c}" aria-pressed="${g.turn === c}"><span class="k ${c === "w" ? "w" : "bk"}">${pieceSvg(c + "k")}</span>${side(c)}</button>`).join(""));
  },
  // The board was the other way up: every piece moves to the opposite square.
  turned(g) {
    const t = (sq) => "hgfedcba"["abcdefgh".indexOf(sq[0])] + (9 - sq[1]);
    g.map = Object.fromEntries(Object.entries(g.map).map(([sq, p]) => [t(sq), p]));
    Object.assign(g, { fen: fenFromMap(g.map), doubts: g.doubts.map(t), white: g.white === "top" ? "bottom" : "top", turn: null });
  },
  turnRound() { this.turned(this.got); this.drawFound(); },
  // src: a Blob, or anything that can be drawn. quiet: only say something if a board was found.
  async read(src, quiet) {
    const n = ++this.n;
    if (!quiet) { if (screen !== "shot") { this.from = "home"; show("shot"); } this.draw("reading"); }
    await new Promise((r) => setTimeout(r, 30)); // let "Reading…" show first
    let pic, got = null;
    try {
      const b = src instanceof Blob ? await createImageBitmap(src) : src;
      pic = document.createElement("canvas");
      const k = Math.min(1, 3840 / Math.max(b.width, b.height));
      pic.width = Math.round(b.width * k); pic.height = Math.round(b.height * k);
      pic.getContext("2d", { willReadFrequently: true }).drawImage(b, 0, 0, pic.width, pic.height);
      b.close?.(); // a big picture holds a lot of memory
    } catch { return n === this.n && !quiet && this.draw("ask", "I can’t open that picture. Try a screenshot."); }
    try { got = await readBoard(pic); } catch (e) { console.error("ChessCraft picture:", e); }
    if (n !== this.n) return;
    if (quiet && got?.sure < 0.15) return null; // not worth interrupting anyone for a bad guess
    if (!got) return quiet ? null : this.draw("ask", "I can’t find a chess board in that picture. Make sure the whole board shows.");
    this.got = got;
    const { x, y, size } = got.box, c = $("crop"), w = (c.width = c.height = 480);
    c.getContext("2d").drawImage(pic, x, y, size, size, 0, 0, w, w);
    if (quiet) return got;
    $("seen").hidden = true; // that button was about the picture this one replaces
    if (screen === "shot") this.draw("found");
  },
  load(g, turn) {
    const castle = ["K", "Q", "k", "q"].filter((r) => atHome(g.map, r)).join("");
    best.load(`${g.fen} ${turn} ${castle || "-"} - 0 1`);
    const other = turn === "w" ? "b" : "w";
    if (best.wrongTurn() && !best.wrongTurn(other)) best.s.turn = other; // that king is in check, so it must be their turn
  },
  use(turn) {
    const g = this.got;
    best.old = [];
    this.load(g, turn);
    this.got = null; $("seen").hidden = true;
    show("best");
    if (g.white === "top") { board.orient("black"); best.trays(); }
    tip(this.video ? "Watching your screen. Just keep playing." : "Something wrong? Drag the pieces to fix it.");
  },
  // Chrome asks which tab or window. Then we keep one single frame, or watch until you stop it.
  async grab(watch) {
    this.stop();
    let stream, v;
    const c = document.createElement("canvas");
    try {
      const o = { video: { displaySurface: "browser" }, audio: false, selfBrowserSurface: "exclude" };
      if (window.CaptureController) { o.controller = new CaptureController(); }
      const asking = navigator.mediaDevices.getDisplayMedia(o);
      stream = await asking;
      try { o.controller?.setFocusBehavior("no-focus-change"); } catch {} // only for tabs and windows
      v = document.createElement("video");
      v.muted = true; v.srcObject = stream;
      await v.play();
      await new Promise((r) => setTimeout(r, 500));
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
    } catch (e) {
      // "denied by system": macOS itself said no. Any other NotAllowedError is you pressing Cancel.
      if (/system/i.test(e.message) && this.mac) this.draw("ask", "Your Mac blocked that. Pick a tab instead, or allow your browser in System Settings, Privacy & Security, Screen Recording.");
      else if (e.name !== "NotAllowedError") this.draw("ask", "That didn’t work. Try a screenshot instead.");
      watch = false;
      return;
    } finally { if (!watch) stream?.getTracks().forEach((t) => t.stop()); }
    if (watch) {
      this.video = v;
      stream.getVideoTracks()[0].addEventListener("ended", () => { if (this.video === v) this.stop(); }); // Chrome's own "Stop sharing", or the tab was closed
    }
    await this.read(c);
    const g = this.got;
    if (screen !== "shot" || this.ui !== "found") return this.stop();
    if (g.turn && g.sideSure && g.sure >= 0.5) this.use(g.turn); // straight to the best move, unless there's something only you can answer
    if (this.video === v) this.watch(v, g);
  },
  stop() {
    const v = this.video;
    if (this.direct) { this.direct = null; tellPanel({ type: "watch", on: false }); }
    else if (!v) return;
    this.video = null;
    v?.srcObject.getTracks().forEach((t) => t.stop());
    if (screen === "best") best.paint();
  },

  // Playing a bot on chess.com, nothing has to be filmed: content.js tells us where the pieces stand,
  // the moment one moves. direct: { id, fen, white } of that board, or {} until we've heard of it.
  look() {
    if (this.direct || playing) return;
    this.stop();
    const d = (this.direct = {});
    show("best"); // this asks for the board
    setTimeout(() => {
      if (this.direct !== d) return;
      this.blind = true; // chess.com must have changed its page: "See my screen" films it from now on
      this.stop();
      if (screen === "best") best.warn("Can’t read this board. Try again");
    }, 3000);
  },
  saw(g) {
    if (!this.direct || screen !== "best") return; // show("best") asks for it again
    const first = !this.direct.fen, turned = g.white !== this.direct.white;
    g.fen = fenFromMap(g.map);
    if (g.fen === placing(DEFAULT_POSITION)) g.turn = "w";
    g.known = !!g.turn;
    g.turn ||= g.white === "bottom" ? "w" : "b"; // no move is marked: most likely it's yours
    this.direct = { id: g.id, fen: g.fen, white: g.white };
    if (first) { this.at = best.fen(); tip("Watching your game. Just keep playing."); }
    if (turned) { board.orient(g.white === "bottom" ? "white" : "black"); best.trays(); }
    if (first && g.known && g.fen === placing(this.at)) best.turn(g.turn);
    this.follow(g);
    this.hint();
  },
  // The arrows, for the board on chess.com's page. Only while it shows the same position as ours.
  hint() {
    const d = this.direct;
    if (d?.fen && best.picks && d.fen === placing(best.fen())) tellPanel({ type: "arrows", id: d.id, turn: best.s.turn, shapes: arrowShapes(board.arrows, d.white === "bottom" ? "white" : "black") });
  },

  // The other board shows g now. Work out what was played, and do the same here. at: what it showed before
  follow(g) {
    const mine = fenFromMap(best.s.map);
    if (placing(this.at) === mine) this.at = best.fen(); // you may have changed whose turn it is
    if (g.fen === mine) { this.at = best.fen(); return; } // you made the same move here first
    if (g.fen === placing(this.at)) return; // nothing new there, so leave what you're trying out here alone
    const [, turn, castle] = this.at.split(" ");
    let m = moveTo(this.at, g.fen) || moveTo(`${placing(this.at)} ${turn === "w" ? "b" : "w"} ${castle} - 0 1`, g.fen);
    if (m && g.known && m.after.split(" ")[1] !== g.turn) m = null; // a move taken back can look like a move
    if (!m && g.sure < (odd(this.at) ? 0.15 : 0.5)) return; // a picture without kings never looks quite right
    best.save();
    if (m) { best.load(m.after); best.s.last = [m.from, m.to]; }
    else this.load(g, g.turn || (g.fen === placing(DEFAULT_POSITION) ? "w" : turn)); // another game, or moves we missed
    best.update(m && [m.from, m.to]);
    this.at = best.fen();
  },

  // Reading a board from a picture is slow, so ten times a second we only check if it looks different.
  // It's read once the pieces have stood still for two checks.
  async watch(v, first) {
    const c = document.createElement("canvas"), small = document.createElement("canvas");
    small.width = small.height = 80;
    const ctx = small.getContext("2d", { willReadFrequently: true });
    const look = (pic, { x, y, w, h }) => { ctx.drawImage(pic, x, y, w, h, 0, 0, 80, 80); return ctx.getImageData(0, 0, 80, 80).data; };
    const same = (a, b) => !!a && !!b && a.every((n, i) => Math.abs(n - b[i]) < 24);
    let white = first.white;
    let area = null, last = null, done = null, moving = 0, calm = 0;
    this.at = null;
    while (this.video === v) {
      await new Promise((r) => setTimeout(r, 100));
      if (this.video !== v) return;
      if (screen !== "best") continue;
      this.at ??= best.fen();
      const box = area || { x: 0, y: 0, w: v.videoWidth, h: v.videoHeight }, now = look(v, box);
      calm = same(now, last) ? calm + 1 : 0;
      last = now;
      if (calm < 2 && ++moving < 20) continue; // something else on the page may never stop moving
      moving = 0;
      if (same(now, done)) continue;
      done = now;
      c.width = box.w; c.height = box.h;
      c.getContext("2d", { willReadFrequently: true }).drawImage(v, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      const [g, live] = await Promise.all([readBoard(c).catch((e) => console.error("ChessCraft watching:", e)), liveNow()]);
      if (this.video !== v) return;
      if (!g) { area = null; continue; } // it was scrolled, resized or covered: look everywhere again
      if (!area) { // from now on only the board itself, with half a square around it
        const m = g.box.size / 16, x = Math.max(0, Math.floor(g.box.x - m)), y = Math.max(0, Math.floor(g.box.y - m)), size = Math.ceil(g.box.size + 2 * m);
        area = { x, y, w: Math.min(size, c.width - x), h: Math.min(size, c.height - y) };
        last = done = look(c, area);
      }
      if (live) { watchLive(); continue; } // never during a live game against a person
      if (screen !== "best") { done = null; continue; }
      if (g.sideSure) white = g.white; else if (g.white !== white) this.turned(g);
      this.follow(g);
    }
  },
};
// A game or a position, typed or copied as text
function usePaste() {
  const text = $("pgn").value.trim();
  if (/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+(\s|$)/.test(text) && !text.includes("\n")) { // one position (FEN)
    const f = text.split(/\s+/), map = mapFromFen(f[0]);
    // a row that isn't 8 squares wide would crash the engine
    if (!f[0].split("/").every((r) => [...r].reduce((n, c) => n + (+c || 1), 0) === 8)) { $("pgn-bad").textContent = "That doesn’t look like a chess position"; return; }
    const castle = ["K", "Q", "k", "q"].filter((r) => f[2]?.includes(r) && atHome(map, r)).join("");
    best.old = [];
    best.load([f[0], f[1] === "b" ? "b" : "w", castle || "-", realEp(f) ? f[3] : "-", "0 1"].join(" "));
    return show("best");
  }
  const c = text && readGame(text);
  if (!c) { $("pgn-bad").textContent = text ? "That doesn’t look like a chess game" : "Paste the moves first"; return; }
  c.deleteComments(); // writing them out again can go wrong
  review.start(c.pgn(), was); // only the one game, however much was pasted
}

// Reads a pasted game. Only the first one, if there are several.
function readGame(text) {
  const first = text.replace(/\r\n?/g, "\n").trim().split(/\n(?=\[Event\s)/)[0];
  if (first.length > 60000) return null; // far longer than any real game: reading it could freeze the page
  let plain = first.replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ").replace(/\$\d+/g, " "), before;
  for (let k = 0; k < 20 && plain !== before; k++) { before = plain; plain = plain.replace(/\([^()]*\)/g, " "); } // notes inside notes
  for (const t of [first, plain]) {
    const c = new Chess();
    try { c.loadPgn(t); if (c.history().length) return c; } catch {}
  }
  return null;
}

// is there really a pawn that just jumped over this square?
function realEp([map, turn, , ep]) {
  if (!/^[a-h][36]$/.test(ep)) return false;
  const m = mapFromFen(map), black = turn === "b", on = (r) => m[ep[0] + r];
  return ep[1] === (black ? "3" : "6") && on(black ? 4 : 5) === (black ? "wp" : "bp") && !on(ep[1]) && !on(black ? 2 : 7);
}

// Like chess.com: Play runs through the whole game, and Next takes you to your next key moment.
const KEY = ["brilliant", "great", "mistake", "miss", "blunder"];
const PLAY_MS = 600, LOOK_MS = 1800; // how long a move stays up while playing, and a key moment
const review = {
  // key: the game's id, so what we find can be remembered. link: its page on chess.com, "live/123"
  async start(pgn, color, key = null, link = null) {
    const known = key && checked()[key];
    if (known?.v === FOUND) return this.restore({ pgn, color, key, link, ...known, i: 0, alt: null });
    this.pgn = pgn; this.key = key; this.link = link;
    const moves = (this.moves = readGame(pgn).history({ verbose: true }));
    this.color = color; this.done = false; this.miss = []; this.cls = []; this.i = 0; this.alt = null;
    this.fresh();
    const id = (this.id = (this.id || 0) + 1);
    show("review");
    board.orient(color === "w" ? "white" : "black");
    setBar(0, null);
    $("top").className = "strip head2"; $("top").textContent = "Checking every move…";
    $("bottom").className = "strip"; fill("bottom", "");
    $("bar-was").hidden = true; $("moves").hidden = true;
    board.set(mapFromFen(moves[0].before));
    this.ev = [];
    fill("foot", `<div class="stack"><div class="prog"><i id="pr"></i></div><div class="helper"><img src="crew/detective.webp" alt=""></div></div>`);
    const here = () => id === this.id && screen === "review";
    const found = await checkGame(moves, color, async (fen, how) => {
      const r = await ask(fen, how);
      if (!r && engineDead && here()) $("top").textContent = "The engine couldn’t start here";
      return here() ? r : null;
    }, (part, k, e) => {
      if (!here()) return;
      $("pr").style.width = 100 * part + "%";
      if (k === undefined) $("top").textContent = "Double-checking…";
      else if (k) { const m = moves[k - 1]; board.set(mapFromFen(m.after), { last: [m.from, m.to] }); setBar(e.cp, e.mate, m.san.endsWith("#") && "Checkmate"); }
    });
    if (!found || !here()) return;
    Object.assign(this, found);
    if (key) {
      const all = { ...checked(), [key]: this.found() }, ids = Object.keys(all);
      ids.slice(0, -30).forEach((k) => delete all[k]);
      store.set("checked", all);
    }
    this.done = true;
    this.keepMistakes();
    this.labels();
    show("report");
  },
  /* ---- chess.com's own page of this game: its board shows our ratings and arrows, and the panel leaves the board out */
  fresh() {
    this.looked = new Map(); this.tried = new Map();
    this.page(false);
    this.labels();
  },
  page(there) {
    this.onPage = there;
    $("panel").classList.toggle("coach", there);
    tellPanel();
  },
  // Step the page to another move. They're counted, and the page says which was the last one it got: what it
  // told us before that is old news, sent while ours was on its way.
  step(msg) { tellPanel({ ...msg, n: (this.sent = (this.sent || 0) + 1) }); },
  // a rating as chess.com's page needs it. The colours come from rate.css.
  look(id) {
    const i = document.body.appendChild(document.createElement("i"));
    i.className = "r-" + id;
    const color = getComputedStyle(i).getPropertyValue("--r");
    i.remove();
    return { svg: badge(id), color };
  },
  // the rating of every move, and who's ahead before and after each. No link: there is no such page, so forget the last one
  labels() { this.step({ type: "labels", link: this.link, bars: this.done ? this.ev.map((e, k) => pageBar(e.cp, e.mate, k === this.moves.length && this.moves[k - 1].san.endsWith("#") && "Checkmate")) : [], to: this.moves.map((m) => m.to), cls: this.cls, looks: Object.fromEntries([...new Set(this.cls)].map((id) => [id, this.look(id)])) }); },
  // arrows for one position, and for a move you tried its rating and who's ahead now
  tips(fen, arrows, look = null, bar = null) { if (this.link) tellPanel({ type: "tips", at: spot(fen), shapes: arrowShapes(arrows, "white"), look, bar }); },
  // What its board shows now. value: a move of the game, -1 for the start. map: the pieces, if it's a move you tried
  heard(there, value, map, n) {
    if (!this.link) return;
    const on = screen === "review" && this.done;
    if (there !== this.onPage) {
      this.page(there);
      if (on) this.alt && !there ? this.sayAlt() : this.go(this.i, this.playing ? this.to : null, this.hurry);
    }
    if (!this.done || n !== this.sent || (value === null && !map)) return;
    if (map) return this.triedThere(map);
    if (screen === "report" && this.moves[value]) this.i = value;
    if (!on) return;
    if (value < 0) { if (this.alt && (this.alt.j || this.alt.moves.length)) this.go(0, null, 0, true); }
    else if (this.moves[value] && (value !== this.i || this.alt)) this.go(value, null, 0, true);
  },
  // You moved a piece on chess.com's board. We only get the position, so look for the move that leads to it:
  // from what's here now, then what you tried before, then anywhere in the game, nearest first.
  triedThere(map) {
    if (!["review", "report"].includes(screen)) return;
    const want = fenFromMap(map), a = this.alt, n = this.moves.length;
    const hit = (fen) => chessOf(fen).moves({ verbose: true }).find((m) => placing(m.after) === want)?.lan;
    if (a && placing(a.c.fen()) === want) return;
    const lan = hit(a ? a.c.fen() : this.moves[this.i].after);
    let line = lan ? { j: a ? a.j : this.i + 1, lans: [...(a?.moves || []).map((m) => m.lan), lan] } : this.tried.get(want);
    if (!line) for (const j of [...Array(n + 1).keys()].sort((x, y) => Math.abs(x - this.i) - Math.abs(y - this.i))) {
      const first = hit(j < n ? this.moves[j].before : this.moves[n - 1].after);
      if (first) { line = { j, lans: [first] }; break; }
    }
    if (!line) return;
    this.tried.set(want, line);
    if (screen === "report") { show("review"); board.orient(this.color === "w" ? "white" : "black"); this.list(); }
    if (line.j !== this.i && line.j !== this.i + 1) this.i = Math.max(0, line.j - 1); // where "Back to game" goes
    this.fork(line.j);
    this.alt.moves = line.lans.map((l) => this.alt.c.move({ from: l.slice(0, 2), to: l.slice(2, 4), promotion: l[4] }));
    this.drawAlt();
    this.judge();
  },
  // "From your games" in Puzzles. The newest are first in line, and the ones you've had longest drop out
  keepMistakes() {
    const old = store.get("mistakes", []), name = readGame(this.pgn).getHeaders()[this.color === "w" ? "Black" : "White"];
    const them = this.key?.startsWith("pc") ? "the computer" : name && name !== "?" ? name.slice(0, 60) : "";
    const add = fromGame(this.moves, this.ev, this.miss).filter((line) => !old.some((o) => o.line === line)).map((line) => ({ line, them, key: this.key }));
    if (add.length) store.set("mistakes", [...add, ...old].slice(0, 200));
  },
  found() { return { v: FOUND, ev: this.ev, miss: this.miss, cls: this.cls, acc: this.acc, opening: this.opening }; },
  restore(r) {
    this.id = (this.id || 0) + 1; this.deep = {};
    const alt = r.alt;
    Object.assign(this, r, { moves: readGame(r.pgn).history({ verbose: true }), done: true, alt: null, link: r.link || null });
    this.keepMistakes();
    this.fresh();
    if (r.i === undefined || !r.stepping) { this.i = r.i || 0; return show("report"); }
    this.open(r.i);
    if (alt) try { // carry on with the moves you were trying
      this.fork(alt.j);
      for (const lan of alt.moves) this.alt.moves.push(this.alt.c.move({ from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] }));
      this.drawAlt();
      this.judge();
    } catch { this.go(r.i); }
  },
  // step through the game, starting at move i. play: keep going by itself
  open(i, play) {
    show("review");
    board.orient(this.color === "w" ? "white" : "black");
    this.track(); this.list();
    this.go(i, play ? this.moves.length - 1 : null);
  },
  /* ---- the game plays like a video */
  isKey(k) { return this.moves[k].color === this.color && KEY.includes(this.cls[k]); },
  toggle() {
    const end = this.moves.length - 1;
    this.playing ? this.pause() : this.go(this.i < end ? this.i + 1 : 0, end);
  },
  // run quickly to your next key moment, or to the end if there isn't one. Pressed again on the way: go straight there
  next() {
    const end = this.moves.length - 1;
    if (this.i === end) return show("report");
    if (this.playing && this.hurry) return this.go(this.to);
    const to = this.moves.findIndex((_, k) => k > this.i && this.isKey(k)), stop = to < 0 ? end : to;
    this.go(this.i + 1, stop, Math.min(250, 2000 / (stop - this.i)));
  },
  paintPlay() {
    const b = $("r-play");
    if (b) { b.innerHTML = this.playing ? I.pause : I.play; b.setAttribute("aria-label", this.playing ? "Pause" : "Play"); }
  },
  pause() {
    clearTimeout(this.timer);
    if (!this.playing) return;
    this.playing = false;
    this.paintPlay();
  },
  queue() {
    clearTimeout(this.timer);
    if (this.playing) this.timer = setTimeout(() => (asleep() || !panelOpen ? this.pause() : this.go(this.i + 1, this.to, this.hurry)), this.hurry || (this.isKey(this.i) ? LOOK_MS : PLAY_MS));
  },
  // who was ahead, as a picture: white fills up from the bottom. The dots are the moves worth looking at.
  graph() {
    const n = this.moves.length, W = 1000, x = (k) => (W * k) / Math.max(1, n - 1);
    const y = (k) => { const w = winPercent(this.ev[k + 1].cp ?? 0, this.ev[k + 1].mate); return 100 - Math.max(3, Math.min(97, w)); };
    const pts = this.moves.map((_, k) => `${x(k).toFixed(1)} ${y(k).toFixed(1)}`).join("L");
    const dots = this.cls.map((c, k) => (["brilliant", "great", "mistake", "miss", "blunder"].includes(c) ? `<i class="r-${c}" style="left:${x(k) / 10}%;top:${Math.max(9, Math.min(91, y(k)))}%"></i>` : "")).join("");
    return `<div class="graph"><svg viewBox="0 0 ${W} 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 100L${pts}L${W} 100Z"/><line x1="0" x2="${W}" y1="50" y2="50"/></svg>${dots}<b class="now"></b></div>`;
  },
  track() {
    const n = this.moves.length;
    $("bottom").className = "strip track";
    fill("bottom", `${this.graph()}<input type="range" id="slide" min="0" max="${n - 1}" value="${this.i}" aria-label="Move" aria-valuetext="Move ${this.num(this.i)}">`);
  },
  // every move with its rating (on big screens, and next to chess.com's board)
  list() {
    const one = (m, k) => (m ? `<button data-ply="${k}">${badge(this.cls[k])}<span>${m.san}</span></button>` : "<i></i>");
    let rows = "";
    for (let k = this.moves[0].color === "b" ? -1 : 0; k < this.moves.length; k += 2) rows += `<b>${this.num(Math.max(0, k))}</b>${one(this.moves[k], k)}${one(this.moves[k + 1], k + 1)}`;
    $("moves").innerHTML = rows; $("moves").hidden = false;
  },

  /* ---- how the game went: a score for each side and how many of each kind of move */
  report() {
    const me = this.color, them = me === "w" ? "b" : "w", n = (id, c) => this.cls.filter((x, k) => x === id && this.moves[k].color === c).length;
    const acc = this.acc[me], g = gameList().find((x) => x.id + x.color === this.key);
    const title = acc === null ? "Your game" : acc >= 90 ? "Amazing game!" : acc >= 80 ? "Great game!" : acc >= 75 ? "Good game" : acc >= 55 ? "Some good, some bad" : "A rough one";
    const face = (c, name) => `<div><span class="k ${c === "w" ? "w" : "bk"}">${pieceSvg(c + "k")}</span><small>${name}</small><b>${this.acc[c] ?? "–"}${this.acc[c] === null ? "" : "<i>%</i>"}</b></div>`;
    const cell = (id, c, who) => { const x = n(id, c); return `<button data-find="${id}" data-of="${c}" ${x ? "" : "disabled"} aria-label="${who}: ${x} ${rating(id).name}">${x}</button>`; };
    const main = ["excellent", "good", "book", "inaccuracy"]; // the ones that can be left out when nobody played any
    const rows = RATINGS.filter(({ id }) => id !== "forced" && (!main.includes(id) || n(id, me) + n(id, them)));
    $("s-report").innerHTML = `<div class="sum"><h2>${title}</h2>${this.opening ? `<p class="open">${badge("book")}<span>${esc(this.opening)}</span></p>` : ""}
      <div class="acc">${face(me, "You")}${face(them, g ? esc(g.them) : "Them")}</div><p class="why">How close each side was to perfect</p>${this.graph()}</div>
      <div class="kinds"><div class="kind heads"><em>You</em><i></i><span></span><em>Them</em></div>${rows.map(({ id, name, say }) => `<div class="kind r-${id}">${cell(id, me, "You")}${badge(id)}<span><b>${name}</b><small>${say}</small></span>${cell(id, them, "Them")}</div>`).join("")}</div>
      <div class="btns">${this.miss.length ? `<button id="rep-miss">${this.miss.length === 1 ? "My mistake" : `My ${this.miss.length} mistakes`}</button>` : ""}<button class="go" id="rep-go">Start review</button></div>`;
  },
  // who is ahead, from your side: "They can checkmate in 4"
  words(e, turn) { return e.mate ? `${(e.mate > 0) === (this.color === "w") ? "You" : "They"} can checkmate in ${Math.abs(e.mate)}` : scoreWords(e.cp, e.mate, turn); },
  head(text, btn = `<button id="r-try">${I.hand}Try a move</button>`) {
    $("top").className = "strip head2";
    fill("top", `<span>${text}</span>${btn}`);
  },
  // to: keep playing until this move. hurry: how long each move stays up on the way. heard: chess.com's board is there already
  go(k, to = null, hurry = 0, heard = false) {
    if (!this.done) return;
    if (this.alt) { hush(); this.alt = null; $("bar-was").hidden = true; this.track(); }
    const n = this.moves.length;
    this.i = k = Math.max(0, Math.min(n - 1, k));
    const m = this.moves[k], e = this.ev[k], c = this.cls[k], me = m.color === this.color, slip = rating(c).bad || c === "inaccuracy";
    Object.assign(this, { to, hurry, playing: to !== null && k < to });
    const b = e.best && m.lan !== e.best ? toMove(chessOf(m.before), e.best) : null;
    $("slide").value = k; $("slide").setAttribute("aria-valuetext", `Move ${this.num(k)}, ${moveWords(m)}`);
    $("bottom").querySelector(".now").style.left = (100 * k) / Math.max(1, n - 1) + "%";
    this.head(`${badge(c)}<b class="r-${c}">${rating(c).name}</b><small>Move ${this.num(k)}</small>`);
    const arrows = slip && b ? [{ sq: [b.from, b.to], kind: "best" }] : [];
    board.set(mapFromFen(m.after), {
      last: [m.from, m.to], marks: { [m.from]: "r-" + c, [m.to]: "r-" + c }, badge: { sq: m.to, html: badge(c), cls: c },
      arrows, check: checkSq(chessOf(m.after)), slide: [m.from, m.to],
    });
    if (this.link && !heard) this.step({ type: "ply", value: k });
    this.tips(m.after, arrows);
    if (!this.onPage) playMove(m.san); // chess.com's board makes its own sound
    setBar(this.ev[k + 1].cp, this.ev[k + 1].mate, m.san.endsWith("#") && "Checkmate");
    const why = explain({ before: m.before, move: m, cls: c, best: b || (e.best ? m : null), e0: { ...e, cp2: e.second?.cp, mate2: e.second?.mate }, e1: this.ev[k + 1], me, last: this.moves[k - 1] || null });
    fill("foot", `<div class="stack"><div class="told"${this.playing ? "" : " data-say"}><b>${esc(why)}</b></div><div class="btns step"><button id="r-first" aria-label="Go to the start" ${k ? "" : "disabled"}>${I.first}</button><button id="r-prev" aria-label="Back one move" ${k ? "" : "disabled"}>${I.back}</button><button id="r-play"></button><button id="r-next" aria-label="Forward one move" ${k < n - 1 ? "" : "disabled"}>${I.next}</button><button id="r-last" aria-label="Go to the end" ${k < n - 1 ? "" : "disabled"}>${I.last}</button><button class="go" id="r-key">${k < n - 1 ? "Next" : "Results"}</button></div></div>`);
    const on = $("moves").querySelector(`[data-ply="${k}"]`), box = $("moves");
    box.querySelector(".on")?.classList.remove("on");
    if (on) { on.classList.add("on"); if (on.offsetTop < box.scrollTop || on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = on.offsetTop - box.clientHeight / 2; }
    this.paintPlay();
    this.queue();
    keep();
  },

  /* ---- what if? Play a different move from any point in the game.
     alt = { j: the game move being replaced, c: the board, moves: what you tried, ev: how it looks now } */
  // The board shows the position after the move, so a piece of the
  // side that just moved goes back to where it was and gets a different move instead.
  targets(sq) {
    if (!this.done) return [];
    if (this.alt) return targets(this.alt.c, sq);
    const m = this.moves[this.i];
    return board.map[sq]?.[0] === m.color ? targets(chessOf(m.before), this.home(sq)) : targets(chessOf(m.after), sq);
  },
  at(j) { return boardAt(this.moves, j); },
  // where a piece stood before the move on show
  home(sq) {
    const m = this.moves[this.i];
    if (m.san.startsWith("O-O") && sq === (m.to[0] === "g" ? "f" : "d") + m.to[1]) return (m.to[0] === "g" ? "h" : "a") + m.to[1];
    return sq === m.to ? m.from : sq;
  },
  num(j) { return (this.moves[j]?.before ?? this.moves.at(-1).after).split(" ")[5]; },
  tryMove(from, to, promotion) {
    if (!this.alt) {
      const m = this.moves[this.i], redo = board.map[from][0] === m.color;
      if (redo) from = this.home(from);
      this.fork(redo ? this.i : this.i + 1);
    }
    const a = this.alt, m = a.c.move({ from, to, promotion });
    if (!a.moves.length && m.lan === this.moves[a.j]?.lan) { a.c.undo(); a.same = true; return this.drawAlt(); }
    a.moves.push(m); a.same = false; a.ev = a.next = null;
    this.drawAlt([m.from, m.to]);
    this.judge();
  },
  fork(j) {
    hush(); this.pause();
    hideTip(); altSeen = true;
    this.alt = { j, c: this.at(j), moves: [], ev: null, next: null };
    $("moves").querySelector(".on")?.classList.remove("on");
  },
  tryHere() {
    this.fork(this.i);
    if (this.onPage) this.step({ type: "ply", value: this.i - 1 }); // it goes back to before that move too
    this.drawAlt();
  },
  undoAlt() {
    hush();
    this.alt.c.undo(); this.alt.moves.pop(); this.alt.ev = this.alt.next = null;
    if (this.onPage) this.step(this.alt.moves.length ? { type: "back" } : { type: "ply", value: this.alt.j - 1 });
    this.drawAlt(); this.judge();
  },
  over(c) {
    if (c.isCheckmate()) return { mate: c.turn() === "w" ? -1 : 1, cp: 0, text: "Checkmate!" };
    return c.isGameOver() ? { mate: null, cp: 0, text: "It’s a draw" } : null;
  },
  // Look at the new position, which gives the best answer to it, and then equally hard at the one from the game, to compare.
  async judge() {
    const a = this.alt, c = a.c, fen = c.fen(), how = { movetime: 1200, depth: 18, settle: true };
    const gone = () => this.alt !== a || c.fen() !== fen; // you've moved on
    a.ev = a.next = null;
    if (!a.moves.length) { a.hint = null; this.drawAlt(); return; }
    if (asleep()) return;
    const end = this.over(c);
    if (!end && !this.looked.has(fen)) {
      const r = await ask(fen, how);
      if (!r?.lines[0] || gone()) return;
      this.looked.set(fen, { ...r.lines[0], best: r.bestmove });
    }
    a.ev = end || this.looked.get(fen);
    a.next = a.ev.best ? toMove(c, a.ev.best) : null;
    this.sayAlt();
    const real = this.moves[a.j];
    if (real) {
      this.deep ||= {};
      const key = this.id + ":" + a.j;
      if (!this.deep[key]) {
        const x = this.at(a.j + 1), r = this.over(x) || (await ask(x.fen(), how))?.lines[0];
        if (!r || gone()) return;
        this.deep[key] = r;
      }
      a.was = this.deep[key];
      this.sayAlt();
    }
  },
  // the rating of the move you just tried, from how things looked before and after it
  rated() {
    const a = this.alt, m = a.moves.at(-1), before = m && (a.moves.length > 1 ? this.looked.get(m.before) : this.ev[a.j]);
    return before && a.ev ? rateGame([m], [before, a.ev], 0).cls[0] : null;
  },
  drawAlt(slide) {
    this.sayAlt();
    const a = this.alt, c = a.c, l = a.moves.at(-1);
    board.set(mapFromFen(c.fen()), { last: l && [l.from, l.to], check: checkSq(c), slide });
    if (slide) playMove(l.san);
    board.setArrows(this.arrowsAlt());
  },
  arrowsAlt() {
    const a = this.alt;
    return a.next ? [{ sq: [a.next.from, a.next.to], kind: "best" }] : (!a.moves.length && a.hint) || [];
  },
  // the words and arrows only, so an answer that comes in never drops a piece you're holding
  sayAlt() {
    const arrows = this.arrowsAlt(), id = this.rated();
    board.setArrows(arrows);
    const a = this.alt, c = a.c, real = this.moves[a.j], l = a.moves.at(-1), mine = (real?.color ?? chessOf(this.moves.at(-1).after).turn()) === this.color;
    this.tips(c.fen(), arrows, id && { ...this.look(id), to: l.to }, a.ev && pageBar(a.ev.cp, a.ev.mate, a.ev.text));
    this.head(id ? `${badge(id)}<b class="r-${id}">${rating(id).name}</b><small>What if?</small>` : `What if? Move ${this.num(a.j)}`, "");
    $("bottom").className = "strip trail";
    fill("bottom", a.moves.length ? a.moves.map((m) => `<span class="${m.color === "w" ? "w" : "bk"}">${pieceSvg(m.color + m.piece)}<b>${m.san.startsWith("O-O") ? "castle" : m.to}</b></span>`).join("") : `<em>${real ? `${real.color === this.color ? "You" : "They"} played: ${low(moveWords(real))}` : "The game ended here"}</em>`);
    $("bottom").scrollLeft = $("bottom").scrollTop = 1e6;
    let cls = "", text, sub;
    if (!a.moves.length) {
      const e = this.ev[a.j];
      setBar(e.cp, e.mate, c.isCheckmate() && "Checkmate"); $("bar-was").hidden = true;
      [text, sub] = a.same ? ["That’s what was played", "Try a different one"] : [mine ? "What would you play?" : "What should they play?", !a.hint ? "Move a piece to see if it’s better" : a.hint.length ? "Green is best. Blue is next best." : "Looking…"];
    } else if (!a.ev) [text, sub] = engineDead ? ["The engine couldn’t start here", ""] : ["Checking…", ""];
    else {
      setBar(a.ev.cp, a.ev.mate, a.ev.text);
      const now = a.ev.text || this.words(a.ev, c.turn());
      if (a.was) {
        const p = a.moves.length > 1 ? this.color : real.color; // one move: is it better for whoever moved. A longer line: is it better for you
        [cls, text] = gainWords(winFor(p, a.ev) - winFor(p, a.was));
        const top = a.moves.length === 1 && l.lan === this.ev[a.j].best;
        const than = a.moves.length > 1 ? "the real game" : mine ? "your move" : "their move";
        text += (cls === "same" ? " as " : " than ") + than;
        $("bar-was").hidden = false;
        const at = Math.max(2, Math.min(98, winPercent(a.was.cp ?? 0, a.was.mate))) + "%";
        $("bar-was").style.bottom = at; $("bar-was").style.setProperty("--was", at);
        sub = now;
        if (top && cls === "up") [text, sub] = ["That’s the best move!", `${text}. ${now}`];
      } else [text, sub] = [now, ""];
      if (a.next) sub += `${sub ? ". " : ""}${c.turn() === this.color ? "Your best move" : "Their best answer"}: ${low(moveWords(a.next))}`;
    }
    fill("foot", `<div class="stack"><div class="two verdict ${cls}" data-say><b>${text}</b><span>${sub}</span></div><div class="btns">
      ${a.moves.length ? `<button id="a-undo">${I.undo}Undo</button>${this.onPage ? "" : `<button id="a-next" ${a.next ? "" : "disabled"}>Play it</button>`}` : `<button id="a-hint" ${a.hint ? "disabled" : ""}>${I.hint}Best moves</button>`}<button class="go" id="a-back">Back to game</button></div></div>`);
    keep();
  },
  // before you've tried anything: show the three best moves on the board
  async hint() {
    const a = this.alt;
    a.hint = []; this.sayAlt();
    const r = await ask(a.c.fen(), { movetime: POWERS[power].think, multipv: 3, settle: true });
    if (this.alt !== a || a.moves.length) return;
    if (!r?.lines.length) { a.hint = null; return this.sayAlt(); }
    // on a mistake we've already said which move was better, so that one stays first
    const said = this.miss.includes(a.j) ? [this.ev[a.j].best] : [];
    a.hint = [...new Set([...said, ...r.lines.map((x) => x.pv[0])])].slice(0, 3).map((u, i) => ({ sq: [u.slice(0, 2), u.slice(2, 4)], kind: ARROWS[i] }));
    this.sayAlt();
  },
  reply() { const n = this.alt.next; if (n) this.tryMove(n.from, n.to, n.promotion); },
};

/* ------------------------------------------------------------ screens */
const TITLES = { home: "ChessCraft", best: "Best move", setup: "Puzzles", lines: "Openings", play: "Puzzles", pick: "Check my game", review: "Check my game", report: "Check my game", power: "Settings", who: "Best move", shot: "Use a picture" };
function show(s) {
  if (s !== "play") puzzle.leave(); // that ends a run on the clock
  hush(); review.pause(); clearTimeout(sayTimer);
  const from = screen, keys = document.activeElement?.matches(":focus-visible");
  if (from === "pick") mine.top = $("s-pick").scrollTop || document.scrollingElement.scrollTop;
  screen = s;
  if (!["best", "who", "shot"].includes(s)) shot.stop();
  const onBoard = ["best", "play", "review"].includes(s);
  $("panel").dataset.screen = s;
  for (const k of ["home", "setup", "lines", "pick", "power", "who", "shot", "report"]) $("s-" + k).hidden = k !== s;
  $("s-board").hidden = !onBoard;
  $("title").textContent = TITLES[s];
  $("back").hidden = s === "home";
  $("gear").hidden = s !== "home" && s !== "setup";
  $("undo").hidden = s !== "best";
  $("flip").hidden = !onBoard;
  tip(s === "best" && !tipSeen ? "Drag a piece. Or tap one, then tap a square." : "");
  $("bar-was").hidden = true;
  if (s === "setup") drawTricks();
  if (s === "lines") drawLines();
  if (s === "power") drawPower();
  if (s === "who") drawWho();
  const after = ["review", "report"].includes(from);
  if (s === "report") review.report();
  if (s === "pick") { mine.form = false; openPick(!after); if (after) { $("s-pick").scrollTop = mine.top; document.scrollingElement.scrollTop = mine.top; } }
  if (s === "shot") shot.draw("ask");
  if (s === "best") {
    if (!best.s) best.load(DEFAULT_POSITION);
    if (from !== "who") board.orient("white");
    best.tool = null; best.update();
    if (shot.direct) tellPanel({ type: "watch", on: true }); // tells us the board again, whatever happened meanwhile
  }
  if (s === "report") $("s-report").scrollTop = 0;
  if (keys && s !== from) { // the button that was pressed is gone: carry on from the top of the new screen
    const at = s === "review" ? $("s-board") : onBoard ? $("board") : [...$("s-" + s).querySelectorAll("h2")].find((h) => h.offsetParent) || $("s-" + s);
    if (at !== $("board")) at.tabIndex = -1; // in a review the arrow keys step through the game, not over the board
    at.focus({ preventScroll: true });
  }
  if (!(s === "pick" && after)) scrollTo(0, 0);
  if (s === "lines" && from === "play") $("lines").querySelector(`[data-line="${puzzle.n}"]`)?.scrollIntoView({ block: "center" }); // where you were in the list
  trail(s);
  tellPanel();
  keep();
}
// Full page: the browser's own Back button works like ours, and only leaves from the start screen.
let deep = !embed && !!history.state?.cc;
function trail(s) {
  if (embed) return;
  try {
    if (s !== "home" && !deep) { deep = true; history.pushState({ cc: 1 }, ""); }
    else if (s === "home" && deep) { deep = false; history.back(); }
  } catch {}
}
addEventListener("popstate", () => { if (deep) { deep = false; $("back").click(); trail(screen); } });
// pick the thinking back up after the panel was hidden or the engine went away
function resume() {
  if (asleep()) return;
  if (screen === "best") best.update();
  if (screen === "review" && !review.done && !engine.busy) review.start(review.pgn, review.color, review.key, review.link);
  if (screen === "review" && review.alt?.moves.length && !review.alt.ev) review.judge();
}
const dots = (n, on, step) => `<i class="dots">${Array.from({ length: n }, (_, k) => `<i class="${k <= on ? "on" : ""}" style="height:${7 + k * step}px"></i>`).join("")}</i>`;
function drawPower() {
  fill("powers", POWERS.map((p, i) => `<button data-power="${i}" aria-pressed="${power === i}">${dots(3, i, 6)}<span>${p.name}<small>${p.note}</small></span></button>`).join(""));
  $("power-facts").textContent = powerFacts(power);
}
function drawWho() {
  fill("whos", WHO.map((w, i) => `<button data-who="${w.id}" aria-pressed="${who === w}">${dots(7, 6 - i, 3)}<span>${w.name}</span><small>${w.elo ?? "Stockfish 19, 3600+"}</small></button>`).join(""));
}
function refresh() { if (screen === "best") best.paint(); if (screen === "review" && review.alt) review.sayAlt(); }

const click = (id, fn) => $(id).addEventListener("click", fn);
$("back").innerHTML = I.back + `<span>${icon('<path d="M19 12H6M11.500 6l-6 6 6 6"/>')}Back</span>`; $("gear").innerHTML = I.gear + "<span>Settings</span>"; $("undo").innerHTML = I.undo + "Undo"; $("flip").innerHTML = I.flip + "Flip";
click("back", () => {
  if (screen === "shot") { shot.n++; if (shot.ui !== "ask") return shot.draw("ask"); return show(shot.from); }
  show(screen === "review" ? (review.done ? "report" : "pick") : screen === "report" ? "pick" : screen === "who" ? "best" : screen === "play" ? (puzzle.mode === "open" ? "lines" : "setup") : screen === "lines" ? "setup" : screen === "power" ? before : "home");
});
let before = "home"; // where Settings was opened
click("gear", () => { before = screen; show("power"); });
// on the full page, the ChessCraft name in the top bar goes home
click("mark", () => { if (screen !== "home") show("home"); });
click("powers", async (e) => {
  const b = e.target.closest("[data-power]");
  if (!b) return;
  power = +b.dataset.power;
  store.set("power2", power);
  drawPower();
  if (!engineStart || !(await engineStart)) return;
  if (screen !== "power") return engine.configure(POWERS[power]); // already doing something else: don't cancel it
  hush();
  while (engine.busy) await new Promise((r) => setTimeout(r, 30));
  engine.configure(POWERS[power]);
});
click("whos", (e) => {
  const id = e.target.closest("[data-who]")?.dataset.who;
  if (!id) return;
  who = WHO.find((w) => w.id === id);
  store.set("who", id);
  best.note = "";
  show("best");
});
click("moves", (e) => { const k = e.target.closest("[data-ply]")?.dataset.ply; if (k) review.go(+k); });
click("s-report", (e) => {
  const b = e.target.closest("button"), g = !b && e.target.closest(".graph");
  if (g) { const r = g.getBoundingClientRect(); return review.open(Math.round(((e.clientX - r.left) / r.width) * (review.moves.length - 1))); }
  if (b?.id === "rep-go") review.open(0, true);
  if (b?.id === "rep-miss") review.open(review.miss[0]);
  if (b?.dataset.find) review.open(review.cls.findIndex((c, k) => c === b.dataset.find && review.moves[k].color === b.dataset.of));
});
click("top", (e) => { if (e.target.closest("#r-try")) review.tryHere(); });
click("undo", () => best.undo());
click("flip", () => {
  board.orient(board.orientation === "white" ? "black" : "white");
  if (screen === "best") best.trays();
  if (screen === "play") puzzle.update();
  keep();
});
const orient = board.orient.bind(board);
board.orient = (o) => { orient(o); $("bar").classList.toggle("flip", o === "black"); };

click("s-home", (e) => { const s = e.target.closest("[data-go]")?.dataset.go; if (!s) return;
  show(s);
});
click("s-setup", (e) => {
  const mode = e.target.closest("[data-trick]")?.dataset.trick;
  if (mode === "open") show("lines");
  else if (mode) puzzle.next(mode, true);
});
click("lines", (e) => { const n = e.target.closest("[data-line]")?.dataset.line; if (n) puzzle.next("open", true, +n); });
click("games", (e) => {
  if (e.target.closest("#older")) return older();
  const id = e.target.closest("[data-game]")?.dataset.game, g = id && gameList().find((x) => x.id === id);
  if (!g) return;
  review.start(g.pgn, g.color, g.id + g.color, g.link);
  if (embed && g.link) keep(true).then(() => tellPanel({ type: "open", link: g.link })); // that loads a new page, where the review goes on
});
// Everything that came from chess.com goes. Games against the computer stay.
async function forgetMe() {
  const pc = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith("pc")));
  store.set("checked", pc(checked()));
  store.set("mistakes", store.get("mistakes", []).filter((o) => o.key?.startsWith("pc")));
  await store.set("me", { off: true }); // or chess.com's page would give the name right back
  checkSoon();
  await chrome.storage.local.remove("sfl.mygames");
  dropGames(); openPick();
}
function dropGames() { // what this page still has of them
  if (review.pgn && !review.key?.startsWith("pc")) { if (["review", "report"].includes(screen)) show("home"); review.pgn = null; }
  if (puzzle.mode === "yours") { if (screen === "play") show("home"); puzzle.clear(); }
  Object.assign(mine, { name: null, label: "", games: [], more: false, state: "", form: false });
  if (!embed) sessionStorage.removeItem("app");
  keep();
}
click("me", (e) => { if (e.target.closest("#me-forget")) return forgetMe(); if (e.target.closest("#me-auto")) { delete saved["sfl.me"]; chrome.storage.local.remove("sfl.me"); return drawPick(); } if (e.target.closest("#me-not")) { mine.form = true; drawPick(); $("me-name").select(); } });
$("me").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("me-name").value.trim();
  if (!name) return $("me-name").focus();
  mine.form = false; mine.name = null;
  openPick(true, name);
});
chrome.storage.onChanged?.addListener((c, area) => { // the panel or the full page changed something
  if (area !== "local") return;
  for (const k of ["sfl.me", "sfl.checked", "sfl.games", "sfl.look", "sfl.puzzles", "sfl.mistakes", "sfl.points"]) if (c[k]) saved[k] = c[k].newValue; // the panel and the full page share these
  if (c["sfl.me"] && !c["sfl.me"].newValue?.name) { dropGames(); if (screen === "pick") openPick(); } // "Forget me" on another ChessCraft page
  const typing = document.activeElement === $("me-name") && $("me-name").value;
  if (c["sfl.me"] && screen === "pick" && savedName() !== mine.name && !mine.form && !mine.trying && !typing) { document.activeElement?.blur(); openPick(); }
  else if (c["sfl.checked"] && screen === "pick") drawPick(); // one was checked in the background: show how it went
});
click("other", () => { shot.from = "pick"; show("shot"); });

$("s-shot").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.id === "drop") { if (shot.ui === "ask") $("file").click(); }
  else if (b.id === "grab") shot.grab();
  else if (b.id === "to-paste") { shot.n++; shot.draw("paste"); $("pgn").focus(); }
  else if (b.id === "shot-again") shot.draw("ask");
  else if (b.id === "paste-go") usePaste();
  else if (b.dataset.look) { store.set("look", b.dataset.look === "On"); shot.draw("ask"); }
  else if (b.dataset.was) { was = b.dataset.was; const t = $("pgn").value; shot.draw("paste"); $("pgn").value = t; }
  else if (b.dataset.below) { if ((b.dataset.below === "w") !== (shot.got.white === "bottom")) shot.turnRound(); }
  else if (b.dataset.turn) shot.use(b.dataset.turn);
});
$("grab").hidden = !navigator.mediaDevices?.getDisplayMedia || document.featurePolicy?.allowsFeature("display-capture") === false;
$("file").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) shot.read(f); });
addEventListener("paste", (e) => { // Ctrl+V works on every screen
  if (e.target.closest?.("textarea, input") && e.clipboardData?.getData("text")) return;
  const f = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"))?.getAsFile();
  if (f) { e.preventDefault(); return shot.read(f); }
  const t = e.clipboardData?.getData("text").trim();
  if (screen === "shot" && t && !e.target.closest?.("textarea, input")) { shot.draw("paste"); $("pgn").value = t; }
});
addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); $("drop").classList.add("over"); } });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("drop").classList.remove("over"); });
addEventListener("drop", (e) => {
  const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
  $("drop").classList.remove("over");
  if (e.dataTransfer.files.length) e.preventDefault();
  if (f) shot.read(f);
  else if (e.dataTransfer.files.length && screen === "shot") shot.draw("ask", "That’s not a picture. Try a screenshot.");
});
click("seen", () => { shot.from = "home"; show("shot"); shot.draw("found"); });
// Opened from the toolbar on another website: was there a chess board on that page?
async function lookAtShot() {
  let busy = false; // you've already started doing something else here
  addEventListener("pointerdown", () => { busy = true; }, { once: true });
  const s = chrome.storage.session, { shot: x } = (await s?.get("shot").catch(() => null)) || {};
  if (!x) return;
  await s.remove("shot");
  if (Date.now() - x.at > 60000) return;
  const blob = await fetch(x.image).then((r) => r.blob()).catch(() => null);
  if (!blob || !(await shot.read(blob, true))) return;
  $("seen-from").textContent = x.title || "From the page you were on";
  $("seen-pic").replaceChildren(Object.assign(document.createElement("canvas"), { width: 480, height: 480 }));
  $("seen-pic").firstChild.getContext("2d").drawImage($("crop"), 0, 0);
  $("seen").hidden = false;
  if (screen !== "home" && !busy) show("home");
}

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
click("foot", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  hideTip();
  if (b.dataset.turn) return best.turn(b.dataset.turn);
  if (b.dataset.play) { const { m } = best.picks[b.dataset.play]; return best.play(m.from, m.to, m.promotion); }
  switch (b.id) {
    case "use-pic": shot.from = "best"; return show("shot");
    case "see": if (shot.video || shot.direct) return shot.stop(); if (onBot && !shot.blind) return shot.look(); shot.from = "best"; show("shot"); return shot.grab(true);
    case "who-btn": return show("who");
    case "a-undo": return review.undoAlt();
    case "a-next": return review.reply();
    case "a-hint": return review.hint();
    case "a-back": return review.go(review.i);
    case "p-undo": return puzzle.undo();
    case "p-hint": return puzzle.help();
    case "p-quit": return puzzle.quit();
    case "p-again": return puzzle.again();
    case "p-next": return puzzle.next(puzzle.mode);
    case "p-check": return show("pick");
    case "r-prev": return review.go(review.i - 1);
    case "r-next": return review.go(review.i + 1);
    case "r-play": return review.toggle();
    case "r-key": return review.next();
    case "r-first": return review.go(0);
    case "r-last": return review.go(review.moves.length - 1);
  }
});
// A press holds playback still, so the button under your finger isn't swapped before you let go. Touching the board pauses it.
$("s-board").addEventListener("pointerdown", (e) => { clearTimeout(review.timer); if (e.target.closest("#board")) review.pause(); });
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => review.queue());
addEventListener("keydown", (e) => {
  if (screen !== "review" || e.target.matches("textarea, input")) return;
  if (review.alt) { if (e.key === "ArrowLeft" && review.alt.moves.length) review.undoAlt(); return; }
  if (e.key === "ArrowLeft") review.go(review.i - 1);
  if (e.key === "ArrowRight") review.go(review.i + 1);
});

/* ------------------------------------------------------------ the panel around us on chess.com */
// Sent through the extension itself, never with parent.postMessage: the parent is
// chess.com's own window, so every script on the page could read it.
const myTab = embed && chrome.tabs?.getCurrent ? chrome.tabs.getCurrent().catch(() => null) : null;
async function tellPanel(msg) {
  if (!embed) return;
  msg ||= { type: "state", title: $("title").textContent, back: !$("back").hidden, undo: !$("undo").hidden, undoOn: !$("undo").disabled, flip: !$("flip").hidden && !(review.onPage && screen === "review") && !(puzzle.onPage && screen === "play"), home: screen === "home", full: screen === "home" || (review.done && ["review", "report"].includes(screen)) };
  const tab = await myTab;
  if (tab) return chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 }).catch((e) => (/Receiving end/.test(e) ? "nobody" : null));
}
function setAwake() {
  if (!asleep()) { if (hints) shot.look(); return resume(); }
  if (screen === "best") hush(); // a check keeps going
}
// chess.com's page takes the panel away during a live game. Every ChessCraft page also asks
// the chess.com tabs itself, so opening app.html some other way doesn't get around the pause.
const said = new Map(); // tab and address -> was a live game on?
async function liveNow() {
  if (!chrome.tabs?.query) return false;
  const tabs = await chrome.tabs.query({ url: ["https://www.chess.com/*", "https://chess.com/*"] }).catch(() => []);
  // A tab that is loading or too busy to answer: what it said last, or else what its address looks like.
  const known = (t) => said.get(t.id + t.url) ?? /chess\.com(\/[a-z]{2,3}(-[a-z]{2,4})?)?\/((game|live|puzzles\/battle)(\/(?!computer|coach)|[?#]|$)|variants\/[^/]+\/game\/)/i.test(t.url);
  const hear = (t) => chrome.tabs.sendMessage(t.id, { type: "live?" }).then((v) => { said.set(t.id + t.url, v); return v; }, () => t.status === "loading" && known(t));
  return (await Promise.all(tabs.map((t) => Promise.race([hear(t), new Promise((r) => setTimeout(() => r(known(t)), 500))])))).includes(true);
}
async function watchLive() {
  if (document.hidden && !engine.busy && !shot.video) return;
  const now = await liveNow();
  if (now === playing) return;
  playing = now;
  $("playing").hidden = !now;
  $("panel").inert = now;
  if (now) shot.stop();
  now ? hush() : setAwake();
  return true;
}
// Back in view: find out about a live game first, and only then think again.
document.addEventListener("visibilitychange", async () => { if (document.hidden || !(await watchLive())) setAwake(); });
if (embed) {
  // Only from our own script in this very tab: the chess.com page itself can't send these.
  const key = new URLSearchParams(location.search).get("panel"); // chess.com could put a second copy of this page in the tab
  const fromPanel = async ({ type, value, to, bot, hints: on, there, map, n }, from) => {
    if (to !== key || from.frameId !== 0 || !from.tab || from.tab.id !== (await myTab)?.id) return;
    if (type === "press" && ["back", "undo", "flip", "gear"].includes(value)) $(value).click();
    else if (type === "full") {
      store.set("popped", Date.now());
      keep(true).then(() => {
        chrome.runtime.sendMessage({ type: "full-tab" });
        tellPanel({ type: "popped-out" });
      });
    } else if (type === "game-over") { if (screen === "pick") openPick(); // your new game should be in the list
    } else if (type === "board") screen === "play" ? puzzle.saw(value) : value && shot.saw(value);
    else if (type === "ply") review.heard(there, value, map, n);
    else if (type === "visible") { // minimized, it goes on watching. It only stops thinking, unless the arrows need it
      const was = asleep(), moved = onBot !== bot;
      panelOpen = value; onBot = bot; hints = on;
      if (!bot) shot.direct = null; // you left that page
      if (moved && screen === "best") best.paint();
      if (hints) shot.look();
      if (asleep() !== was) setAwake();
    }
  };
  // Gives nothing back on purpose: a listener that returns a promise would answer messages meant for others.
  chrome.runtime.onMessage.addListener((m, from) => { fromPanel(m, from); });
}

/* Remember where you were, so moving to another chess.com page (which reloads
   the panel) or to the full tab picks up from the same place. */
let keepTimer = null, booted = false;
function keep(now) {
  if (!booted) return;
  clearTimeout(keepTimer);
  if (!now) { keepTimer = setTimeout(() => keep(true), 150); return; }
  keepTimer = null;
  const p = puzzle, r = review;
  const state = {
    at: Date.now(), view: board.orientation, screen, tipSeen, altSeen, best: best.s, old: best.old,
    puzzle: p.mode ? { mode: p.mode, ...(!p.run && { line: p.line, them: p.them, over: p.over, n: p.n, paid: p.paid, gain: p.gain }) } : null, // a run on the clock starts over
    review: r.pgn ? { pgn: r.pgn, color: r.color, key: r.key, link: r.link, ...(r.done && { ...r.found(), i: r.i, stepping: screen === "review", alt: r.alt && { j: r.alt.j, moves: r.alt.moves.map((m) => m.lan) } }) } : null,
  };
  if (!embed) try { sessionStorage.setItem("app", JSON.stringify(state)); } catch {}
  return store.set("app", state);
}
addEventListener("pagehide", () => { if (keepTimer) keep(true); });

function boot(d) {
  booted = true;
  if (!d) return show("home");
  tipSeen = d.tipSeen; altSeen = !!d.altSeen;
  if (d.best?.map && d.best.turn) { best.s = d.best; best.old = d.old || []; }
  if (d.puzzle?.line && TRICKS[d.puzzle.mode]) try { puzzle.load(d.puzzle.line, d.puzzle.mode, d.puzzle.them, d.puzzle.over, d.puzzle.n); puzzle.paid = !!d.puzzle.paid; puzzle.gain = d.puzzle.gain || 0; } catch {}
  if (d.screen === "play" && ["clock", "yours"].includes(d.puzzle?.mode) && !d.puzzle.line) { show("setup"); return puzzle.next(d.puzzle.mode); }
  if (d.screen === "play" && puzzle.line) { show("play"); puzzle.toPage(false, true); puzzle.resume(); if (d.view && d.view !== board.orientation) $("flip").click(); return; }
  if (["review", "report"].includes(d.screen) && d.review) return d.review.v === FOUND ? review.restore(d.review) : review.start(d.review.pgn, d.review.color, d.review.key, d.review.link);
  show(d.screen in TITLES && !["play", "review", "report"].includes(d.screen) ? d.screen : "home");
  if (screen === "best" && d.view === "black") { board.orient("black"); best.trays(); }
}
playing = await liveNow(); $("playing").hidden = !playing; $("panel").inert = playing; setInterval(watchLive, 2000);
let own = null;
if (!embed) try { own = JSON.parse(sessionStorage.getItem("app")); } catch {}
try { boot(own && own.at > store.get("popped", 0) ? own : store.get("app", null)); }
catch (e) { console.error("ChessCraft start:", e); show("home"); } // whatever was saved can't be read: start fresh
if (!embed) {
  lookAtShot();
  chrome.runtime?.onMessage?.addListener((m) => { if (m.type === "shot") lookAtShot(); }); // already open when the icon was clicked
}

if (!embed) setTimeout(warm, 0);
$("s-home").addEventListener("pointerenter", warm); // it closes itself when it isn't used, so wake it each time
$("board").addEventListener("pointerdown", warm);
