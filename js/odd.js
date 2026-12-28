// A small chess engine for boards Stockfish won't take, like only pawns and no king. See odd() for which ones.
// With a king you lose by checkmate, as always. Without one you lose when your last piece is gone.
//
// How it thinks: try every move, then every answer, and so on, one step deeper each round until time is up
// (iterative deepening). Lines that can't change the result are skipped (alpha-beta). At the end of a line it
// still plays out captures, so it never stops counting in the middle of a trade (quiescence).
//
// shortcut: it never suggests castling and doesn't see repetition. Use Fairy-Stockfish if this has to be master strength.

const [P, N, B, R, Q, K] = [1, 2, 3, 4, 5, 6], BLACK = 8, KINDS = " pnbrqk";
const WORTH = [0, 100, 320, 330, 500, 950, 0], RUN = [0, 0, 5, 12, 30, 70, 150, 0]; // RUN: a pawn is worth more the further it got
const LINES = { [B]: [15, 17, -15, -17], [R]: [1, -1, 16, -16], [Q]: [15, 17, -15, -17, 1, -1, 16, -16] };
const JUMPS = { [N]: [14, 18, 31, 33, -14, -18, -31, -33], [K]: LINES[Q] };
const MATE = 100000, INF = 1e6, PLIES = 64, LONGEST_MS = 1500;

// Stockfish gives no answer at all unless each side could have come from a normal game: one king, at most
// 8 pawns, none on the first or last row, and every extra piece paid for with a pawn.
export function odd(fen) {
  const rows = fen.split(" ")[0].split("/");
  if (/p/i.test(rows[0] + rows[7])) return true;
  return ["KPNBRQ", "kpnbrq"].some((side) => {
    const [k, p, n, b, r, q] = [...side].map((x) => rows.join("").split(x).length - 1), extra = (have, normal) => Math.max(0, have - normal);
    return k !== 1 || p + extra(n, 2) + extra(b, 2) + extra(r, 2) + extra(q, 1) > 8;
  });
}

// Squares are numbered 0 (a8) to 119 (h1), 16 a row, so "& 0x88" tells when a step leaves the board.
const num = (sq) => (8 - sq[1]) * 16 + "abcdefgh".indexOf(sq[0]);
const name = (i) => "abcdefgh"[i & 7] + (8 - (i >> 4));

// What a piece is worth on a square, from White's side
const VALUE = Array.from({ length: 15 }, (_, p) => Int16Array.from({ length: 128 }, (_, i) => {
  const kind = p & 7, black = p >= BLACK, row = black ? (i >> 4) + 1 : 8 - (i >> 4);
  if (!kind || kind > K || i & 0x88) return 0;
  const middle = 7 - Math.abs((i & 7) - 3.5) - Math.abs((i >> 4) - 3.5); // 0 in a corner, 6 in the middle
  const v = WORTH[kind] + (kind === P ? RUN[row - 1] : kind === N ? middle * 6 : kind === K ? 0 : middle * 2);
  return black ? -v : v;
}));

// Gives { bestmove, lines: [{ multipv, depth, cp, mate, pv }] }, scores from White's side like the big engine.
export function think(fen, { movetime = 1000, depth: deepest = 40, multipv = 1, searchmoves } = {}, onInfo) {
  const b = new Int8Array(128), men = [0, 0], king = [-1, -1], end = performance.now() + Math.min(movetime, LONGEST_MS);
  const [rows, who, , passing] = fen.split(" ");
  let turn = who === "b" ? 1 : 0, ep = /^[a-h][36]$/.test(passing) ? num(passing) : -1, score = 0, nodes = 0;
  rows.split("/").forEach((row, y) => {
    let i = y * 16;
    for (const ch of row) {
      if (+ch) { i += +ch; continue; }
      const kind = KINDS.indexOf(ch.toLowerCase()), c = ch < "a" ? 0 : 1;
      b[i] = kind + c * BLACK; men[c]++; score += VALUE[b[i]][i];
      if (kind === K) king[c] = i;
      i++;
    }
  });
  const lists = Array.from({ length: PLIES + 1 }, () => new Int32Array(1024)), ranks = lists.map(() => new Int32Array(1024));
  const killer = new Int32Array(PLIES + 1), history = new Int32Array(16 * 128);

  function attacked(sq, by) {
    const own = by * BLACK, down = by ? -16 : 16; // where a pawn that hits this square stands
    for (const d of [down - 1, down + 1]) if (!((sq + d) & 0x88) && b[sq + d] === P + own) return true;
    for (const d of JUMPS[N]) if (!((sq + d) & 0x88) && b[sq + d] === N + own) return true;
    for (const d of LINES[Q]) for (let i = sq + d, near = true; !(i & 0x88); i += d, near = false) {
      if (!b[i]) continue;
      const kind = b[i] - own;
      if (kind === Q || (near && kind === K) || kind === (d & 1 && Math.abs(d) > 1 ? B : R)) return true;
      break;
    }
    return false;
  }
  const inCheck = (c) => king[c] >= 0 && attacked(king[c], 1 - c);

  // A move is one number: from, to, what a pawn becomes, and whether it takes in passing.
  function moves(ply, onlyTakes) {
    const out = lists[ply], rank = ranks[ply], own = turn * BLACK;
    let n = 0;
    const add = (from, to, promo = 0, inPassing = 0) => {
      const took = inPassing ? P : b[to] & 7, m = from | (to << 7) | (promo << 14) | (inPassing << 17);
      if (onlyTakes && !took && promo !== Q) return;
      rank[n] = took || promo ? 1e8 + (took ? WORTH[took] + 50 : 0) * 16 + WORTH[promo] * 16 - (b[from] & 7) : m === killer[ply] ? 9e7 : Math.min(8e7, history[b[from] * 128 + to]);
      out[n++] = m;
    };
    for (let i = 0; i < 120; i++) {
      if (i & 0x88) { i += 7; continue; }
      if (!b[i] || b[i] >> 3 !== turn) continue;
      const kind = b[i] - own;
      if (kind === P) {
        const up = turn ? 16 : -16, row = turn ? (i >> 4) + 1 : 8 - (i >> 4);
        const step = (to, inPassing) => { if (row === 7) for (const p of [Q, N, R, B]) add(i, to, p); else add(i, to, 0, inPassing); };
        if (row === 8) continue;
        if (!b[i + up]) { step(i + up); if (row === 2 && !b[i + 2 * up]) add(i, i + 2 * up); }
        for (const to of [i + up - 1, i + up + 1]) if (!(to & 0x88)) { if (b[to] && b[to] >> 3 !== turn) step(to); else if (to === ep && !b[to]) step(to, 1); }
      } else if (JUMPS[kind]) {
        for (const d of JUMPS[kind]) { const to = i + d; if (!(to & 0x88) && (!b[to] || b[to] >> 3 !== turn)) add(i, to); }
      } else for (const d of LINES[kind]) for (let to = i + d; !(to & 0x88); to += d) {
        if (!b[to]) { add(i, to); continue; }
        if (b[to] >> 3 !== turn) add(i, to);
        break;
      }
    }
    return n;
  }
  // The most promising move that's left goes to place i.
  function next(ply, i, n) {
    const l = lists[ply], r = ranks[ply];
    let k = i;
    for (let j = i + 1; j < n; j++) if (r[j] > r[k]) k = j;
    const m = l[k]; l[k] = l[i]; r[k] = r[i];
    return (l[i] = m);
  }

  // Plays a move, asks what it's worth, and takes it back. null: it leaves your own king in check.
  function tried(m, worth) {
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, me = turn, up = me ? 16 : -16, piece = b[from];
    const hit = m >> 17 ? to - up : to, took = b[hit], oldEp = ep, oldScore = score;
    score -= VALUE[piece][from] + (took ? VALUE[took][hit] : 0);
    b[hit] = 0; b[from] = 0; b[to] = promo ? promo + me * BLACK : piece;
    score += VALUE[b[to]][to];
    if (took) men[1 - me]--;
    if ((piece & 7) === K) king[me] = to;
    ep = (piece & 7) === P && Math.abs(to - from) === 32 ? from + up : -1;
    turn = 1 - me;
    let v = null;
    try { if (!inCheck(me)) v = worth(); }
    finally {
      turn = me; ep = oldEp; score = oldScore;
      if ((piece & 7) === K) king[me] = from;
      if (took) men[1 - me]++;
      b[to] = 0; b[from] = piece; if (took) b[hit] = took;
    }
    return v;
  }

  const TIME = {};
  function search(depth, alpha, beta, ply) {
    if (!(++nodes & 1023) && performance.now() > end) throw TIME;
    if (!men[turn]) return ply - MATE; // nothing left: lost
    const check = inCheck(turn), quiet = depth <= 0 && !check;
    if (ply >= PLIES) return turn ? -score : score;
    let best = -INF;
    if (quiet) { best = turn ? -score : score; if (best >= beta) return best; if (best > alpha) alpha = best; }
    const n = moves(ply, quiet);
    let legal = 0;
    for (let i = 0; i < n; i++) {
      const m = next(ply, i, n), first = !legal;
      const v = tried(m, () => {
        if (first || quiet) return -search(depth - 1, -beta, -alpha, ply + 1);
        const w = -search(depth - 1, -alpha - 1, -alpha, ply + 1); // is it better at all? Only then look properly
        return w > alpha && w < beta ? -search(depth - 1, -beta, -alpha, ply + 1) : w;
      });
      if (v === null) continue;
      legal++;
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha < beta) continue;
      if (!b[(m >> 7) & 127]) { killer[ply] = m; history[b[m & 127] * 128 + ((m >> 7) & 127)] += depth * depth; }
      break;
    }
    if (!legal && !quiet) return check ? ply - MATE : 0;
    return best;
  }

  const uci = (m) => name(m & 127) + name((m >> 7) & 127) + KINDS[(m >> 14) & 7].trim();
  let root = Array.from(lists[0].slice(0, moves(0, false))).filter((m) => tried(m, () => 0) !== null && (!searchmoves || searchmoves.includes(uci(m))));
  let lines = [];
  try {
    for (let d = 1; d <= Math.min(deepest, PLIES - 1) && root.length; d++) {
      const top = [];
      for (const m of root) {
        const least = top.length < multipv ? -INF : top[multipv - 1].v;
        const v = tried(m, () => -search(d - 1, -INF, -least, 1));
        if (v <= least) continue;
        const at = top.findIndex((t) => v > t.v);
        top.splice(at < 0 ? top.length : at, 0, { m, v });
        top.length = Math.min(top.length, multipv);
      }
      const sign = turn ? -1 : 1;
      lines = top.map(({ m, v }, i) => {
        const far = MATE - Math.abs(v), won = far < 1000;
        return { multipv: i + 1, depth: d, cp: won ? null : v * sign, mate: won ? Math.ceil(far / 2) * Math.sign(v) * sign : null, pv: [uci(m)] };
      });
      onInfo?.(lines);
      if (lines.every((l) => l.mate !== null)) break;
      const first = top.map((t) => t.m);
      root = [...first, ...root.filter((m) => !first.includes(m))];
    }
  } catch (e) { if (e !== TIME) throw e; }
  return { bestmove: lines[0]?.pv[0] || null, lines };
}

/* ---- it runs in a worker, so the page never freezes. This same file is that worker. */
let worker = null, give = null;
export function stopOdd() { worker?.terminate(); give?.(null); worker = give = null; }
export function searchOdd(fen, opts, onInfo) {
  stopOdd();
  return new Promise((resolve) => {
    give = resolve;
    worker = new Worker(new URL(import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => { if (data.lines) onInfo?.(data.lines); else { give = null; resolve(data.result); stopOdd(); } };
    worker.onerror = (e) => { console.error("ChessCraft small engine:", e.message); stopOdd(); };
    worker.postMessage({ fen, opts });
  });
}
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope)
  self.onmessage = ({ data: { fen, opts } }) => postMessage({ result: think(fen, opts, (lines) => postMessage({ lines })) });
