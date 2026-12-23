// "What would a player rated N play here?" A ranked list of moves with probabilities.
//
//   1100 to 1900  Maia: small neural nets trained on millions of human games on
//                 Lichess (CSSLab, GPL-3.0). Ratings between two nets blend them.
//   below 1100    An approximation. There is no net for this range, see beginner().
//   above 1900    An approximation. Maia 1900 for taste, Stockfish for accuracy,
//                 see expert(). Needs Stockfish lines, see needsLines().
//
// Ratings are on the Lichess blitz scale. Everything here is deterministic.

import { Chess } from "../lib/chess.js";

export const HUMAN_MIN = 300;
export const HUMAN_MAX = 1900;  // highest rating Maia covers without Stockfish
export const EXPERT_MAX = 2850;

const NETS = [1100, 1500, 1700, 1900];

export const needsLines = (elo) => elo > HUMAN_MAX;

export async function movesFor(fen, elo, { lines = null } = {}) {
  const chess = new Chess(fen, { skipValidation: true });
  const moves = chess.moves({ verbose: true });
  if (!moves.length) return [];
  elo = Math.max(HUMAN_MIN, Math.min(EXPERT_MAX, Number(elo) || HUMAN_MAX));

  let p = await blended(fen, moves, Math.max(NETS[0], Math.min(HUMAN_MAX, elo)));
  if (elo < NETS[0]) p = beginner(moves, p, elo);
  else if (needsLines(elo) && lines && lines.length) p = expert(moves, p, elo, lines, chess.turn());

  return moves
    .map((m, i) => ({ uci: uciOf(m), p: p[i] }))
    .sort((a, b) => b.p - a.p || (a.uci < b.uci ? -1 : 1));
}

const uciOf = (m) => m.from + m.to + (m.promotion || "");

function softmax(logits) {
  const top = Math.max(...logits);
  const e = logits.map((x) => Math.exp(x - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}

// ---------------------------------------------------------------- ratings

async function blended(fen, moves, elo) {
  let hi = NETS.findIndex((r) => r >= elo);
  if (NETS[hi] === elo) return maia(fen, moves, NETS[hi]);
  const a = await maia(fen, moves, NETS[hi - 1]);
  const b = await maia(fen, moves, NETS[hi]);
  const t = (elo - NETS[hi - 1]) / (NETS[hi] - NETS[hi - 1]);
  return a.map((x, i) => x * (1 - t) + b[i] * t);
}

// Below 1100 this is a guess, not a trained model. It starts from Maia 1100 and,
// as the rating falls, (1) flattens it, so good moves get missed more often, and
// (2) leans towards simple beginner habits: take whatever can be taken without
// asking if it is defended, give checks, push pawns, bring the queen out, and
// rarely step back. A threat to one's own piece is not a habit, so it gets missed.
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
function beginner(moves, p, elo) {
  const s = (NETS[0] - elo) / (NETS[0] - HUMAN_MIN);  // 0 at 1100, 1 at 300
  const habit = moves.map((m) => {
    const up = (m.to[1] - m.from[1]) * (m.color === "w" ? 1 : -1);
    return (m.captured ? 0.8 + 0.2 * VALUE[m.captured] : 0)
      + (/[+#]/.test(m.san) ? 0.8 : 0)
      + (m.promotion ? (m.promotion === "q" ? 2.5 : -2) : 0)
      + (m.piece === "p" ? 0.3 : m.piece === "q" ? 0.2 : m.piece === "k" && !/^O/.test(m.san) ? -0.6 : 0)
      + (up < 0 ? -0.5 : 0);
  });
  const near = softmax(p.map((x, i) => Math.log(x + 1e-6) / (1 + 0.8 * s) + 0.6 * s * habit[i]));
  const wild = softmax(habit);
  const w = 0.3 * s;
  return near.map((x, i) => x * (1 - w) + wild[i] * w);
}

// Above 1900: Maia 1900's taste, times how much winning chance each move gives
// up according to Stockfish. The higher the rating, the less a mistake is
// forgiven; between equally good moves Maia's taste decides. Moves Stockfish did
// not list are treated as a bit worse than the worst listed one.
function expert(moves, p, elo, lines, turn) {
  const win = new Map();
  for (const l of lines) {
    const uci = l && l.pv && l.pv[0];
    if (uci && !win.has(uci)) win.set(uci, chances(l, turn));
  }
  const listed = moves.map((m) => win.get(uciOf(m))).filter((x) => x !== undefined);
  if (!listed.length) return p;
  const best = Math.max(...listed);
  const rest = Math.min(...listed) - 2;
  const t = (elo - HUMAN_MAX) / (EXPERT_MAX - HUMAN_MAX);  // 0 at 1900, 1 at 2850
  const strict = Math.pow(t, 1.2);                 // per point of winning chance
  return softmax(moves.map((m, i) => {
    const w = win.get(uciOf(m));
    return Math.log(p[i] + 1e-4) - strict * (best - (w === undefined ? rest : w));
  }));
}

// Winning chances 0..100 for the side to move. A quick mate counts for up to 3
// points more; a distant one is no better than any other won position.
function chances({ cp, mate }, turn) {
  const sign = turn === "w" ? 1 : -1;
  if (mate !== null && mate !== undefined) {
    const quick = Math.max(0, 3.5 - 0.5 * Math.abs(mate));
    return mate * sign > 0 ? 100 + quick : -quick;
  }
  return 100 / (1 + Math.exp(-0.00368208 * cp * sign));
}

// ---------------------------------------------------------------- Maia

const recent = new Map();  // "rating fen" -> probabilities, so moving a rating slider is instant

async function maia(fen, moves, rating) {
  const key = rating + " " + fen;
  let p = recent.get(key);
  if (!p) {
    const net = await loadNet(rating);
    const out = await forward(net, encode(fen));
    const black = moves[0].color === "b";
    p = softmax(moves.map((m) => out[policyIndex(m, black)]));
    recent.set(key, p);
    if (recent.size > 64) recent.delete(recent.keys().next().value);
  }
  return p;
}

// Lc0's classic 112 input planes, always seen from the side to move (black's
// board is flipped top to bottom). 8 positions of 13 planes, then castling,
// colour, fifty-move count, zeros and ones. We only have a FEN, so the older
// positions repeat this one, as Lc0 does, except in the starting position.
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
function encode(fen) {
  const [board, turn, castling = "-", ep = "-", clock = "0"] = fen.split(/\s+/);
  const black = turn === "b";
  const x = new Float32Array(112 * 64);
  const now = x.subarray(0, 13 * 64);
  board.split("/").forEach((row, r) => {
    let file = 0;
    for (const c of row) {
      if (c >= "1" && c <= "8") { file += +c; continue; }
      const mine = (c === c.toLowerCase()) === black;
      const plane = "pnbrqk".indexOf(c.toLowerCase()) + (mine ? 0 : 6);
      now[plane * 64 + (black ? r : 7 - r) * 8 + file++] = 1;
    }
  });
  if (board !== START || black || castling !== "KQkq") {
    for (let i = 1; i < 8; i++) x.set(now, i * 13 * 64);
    if (ep !== "-") {  // the last move was a two-square pawn push: take it back in the past
      const file = ep.charCodeAt(0) - 97;
      for (let i = 1; i < 8; i++) {
        x[(i * 13 + 6) * 64 + 32 + file] = 0;
        x[(i * 13 + 6) * 64 + 48 + file] = 1;
      }
    }
  }
  const fill = (plane, v) => x.fill(v, plane * 64, plane * 64 + 64);
  (black ? "qkQK" : "QKqk").split("").forEach((c, i) => castling.includes(c) && fill(104 + i, 1));
  if (black) fill(108, 1);
  fill(109, +clock || 0);
  fill(111, 1);
  return x;
}

// Where a move sits in the net's 80x64 output: 8 directions x 7 distances, then
// 8 knight jumps, then promotions to r, b, q (a knight promotion is a plain move).
const DIRS = ["0,1", "1,1", "1,0", "1,-1", "0,-1", "-1,-1", "-1,0", "-1,1"];
const JUMPS = ["1,2", "2,1", "2,-1", "1,-2", "-1,-2", "-2,-1", "-2,1", "-1,2"];
function policyIndex(m, black) {
  const rank = (s) => (black ? 8 - s[1] : s[1] - 1);
  const file = (s) => s.charCodeAt(0) - 97;
  let dx = file(m.to) - file(m.from);
  const dy = rank(m.to) - rank(m.from);
  if (m.piece === "k" && Math.abs(dx) === 2) dx = dx > 0 ? 3 : -4;  // castling: king takes rook
  const from = rank(m.from) * 8 + file(m.from);
  let plane = JUMPS.indexOf(dx + "," + dy);
  if (plane >= 0) plane += 56;
  else if (m.promotion && m.promotion !== "n") plane = 64 + (dx + 1) * 3 + "rbq".indexOf(m.promotion);
  else plane = DIRS.indexOf(Math.sign(dx) + "," + Math.sign(dy)) * 7 + Math.max(Math.abs(dx), Math.abs(dy)) - 1;
  return plane * 64 + from;
}

const nets = new Map();  // rating -> Promise of a net

function loadNet(rating) {
  if (!nets.has(rating)) {
    nets.set(rating, fetch(new URL(`../human/maia-${rating}.bin`, import.meta.url)).then(async (r) => {
      if (!r.ok) throw new Error(`Couldn't load the ${rating} player`);
      return unpack(await r.arrayBuffer());
    }).catch((e) => { nets.delete(rating); throw e; }));
  }
  return nets.get(rating);
}

// File: "MAIA", three uint32 (filters, blocks, squeeze), all float32 values, then
// all convolution weights as signed 12-bit integers, two packed in three bytes.
// Each output channel has one scale that turns its integers back into weights.
function unpack(buf) {
  const [F, B, S] = new Uint32Array(buf, 4, 3);
  let at = 16;
  const floats = (n) => { const a = new Float32Array(buf, at, n); at += 4 * n; return a; };
  const conv = (inC, outC) => ({ inC, outC, scale: floats(outC), bias: floats(outC) });
  const net = { F, S, first: conv(112, F), blocks: [] };
  for (let i = 0; i < B; i++) {
    net.blocks.push({ c1: conv(F, F), c2: conv(F, F), w1: floats(F * S), b1: floats(S), w2: floats(2 * F * S), b2: floats(2 * F) });
  }
  net.head = conv(F, F);
  net.policy = conv(F, 80);
  for (const c of [net.first, ...net.blocks.flatMap((b) => [b.c1, b.c2]), net.head, net.policy]) {
    const n = c.inC * 9;
    const raw = new Uint8Array(buf, at, n * c.outC * 1.5);
    at += raw.length;
    c.w = new Float32Array(n * c.outC);
    for (let i = 0, j = 0; i < c.w.length; i += 2, j += 3) {
      const two = raw[j] | raw[j + 1] << 8 | raw[j + 2] << 16;
      const scale = c.scale[Math.floor(i / n)];  // n is even, so a pair never straddles outputs
      c.w[i] = (two << 20 >> 20) * scale;
      c.w[i + 1] = (two << 8 >> 20) * scale;
    }
  }
  return net;
}

// 3x3 convolution on the 8x8 board, zero padded.
function conv3(x, { inC, outC, w, bias }) {
  const n = inC * 9;
  const y = new Float32Array(outC * 64);
  const v = new Float32Array(n);     // the non-zero inputs around one square...
  const at = new Int32Array(n);      // ...and where they belong
  for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3, f = sq & 7;
    let k = 0;
    for (let c = 0; c < inC; c++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (r + dr < 0 || r + dr > 7) continue;
        for (let df = -1; df <= 1; df++) {
          if (f + df < 0 || f + df > 7) continue;
          const val = x[c * 64 + sq + dr * 8 + df];
          if (val !== 0) { v[k] = val; at[k++] = c * 9 + dr * 3 + df + 4; }
        }
      }
    }
    for (let o = 0; o < outC; o += 4) {
      const w0 = o * n, w1 = w0 + n, w2 = w1 + n, w3 = w2 + n;
      let a = bias[o], b = bias[o + 1], c = bias[o + 2], d = bias[o + 3];
      for (let i = 0; i < k; i++) {
        const j = at[i], val = v[i];
        a += w[w0 + j] * val;
        b += w[w1 + j] * val;
        c += w[w2 + j] * val;
        d += w[w3 + j] * val;
      }
      y[o * 64 + sq] = a;
      y[o * 64 + 64 + sq] = b;
      y[o * 64 + 128 + sq] = c;
      y[o * 64 + 192 + sq] = d;
    }
  }
  return y;
}

const relu = (x) => { for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0; return x; };

// Squeeze and excitation: scale and shift each channel by what the whole board looks like.
function squeeze(x, { w1, b1, w2, b2 }, F, S) {
  const h = new Float32Array(S);
  for (let c = 0; c < F; c++) {
    let mean = 0;
    for (let i = c * 64; i < c * 64 + 64; i++) mean += x[i];
    mean /= 64;
    for (let s = 0; s < S; s++) h[s] += mean * w1[s * F + c];
  }
  for (let s = 0; s < S; s++) h[s] = Math.max(0, h[s] + b1[s]);
  for (let c = 0; c < F; c++) {
    let mul = b2[c], add = b2[F + c];
    for (let s = 0; s < S; s++) { mul += h[s] * w2[c * S + s]; add += h[s] * w2[(F + c) * S + s]; }
    mul = 1 / (1 + Math.exp(-mul));
    for (let i = c * 64; i < c * 64 + 64; i++) x[i] = x[i] * mul + add;
  }
  return x;
}

// About 40 million multiplications. On a slow machine it steps aside between
// blocks so the page stays responsive.
async function forward(net, input) {
  let since = performance.now();
  const breathe = async () => {
    if (performance.now() - since < 30) return;
    await new Promise((done) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => { ch.port1.close(); done(); };
      ch.port2.postMessage(0);
    });
    since = performance.now();
  };
  let x = relu(conv3(input, net.first));
  for (const b of net.blocks) {
    await breathe();
    const y = squeeze(conv3(relu(conv3(x, b.c1)), b.c2), b, net.F, net.S);
    for (let i = 0; i < y.length; i++) y[i] += x[i];
    x = relu(y);
  }
  await breathe();
  return conv3(relu(conv3(x, net.head)), net.policy);
}
