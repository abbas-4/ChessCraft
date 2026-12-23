// Reads a flat, digital chess board from a picture: which piece stands where. Runs on this computer only.
//
//   readBoard(canvas) -> null | { map, fen, white, turn, box, sure, doubts }
//
// js/findboard.js finds the board. The board is shrunk to 28 pixels a square, and a small neural net looks at each
// square and says "empty" or one of the 12 pieces. It was trained on drawn boards only, see vision/README.txt.
// Chess sense comes last, and only where the net itself was unsure.

import { findBoard } from "./findboard.js";

const CELL = 28, EDGE = 2, SIDE = 8 * CELL + 2 * EDGE, CROP = 32;
const KIND = [null, "wp", "wn", "wb", "wr", "wq", "wk", "bp", "bn", "bb", "br", "bq", "bk"];
const WP = 1, WK = 6, BP = 7, BK = 12;

export async function readBoard(canvas, { onStep } = {}) {
  onStep?.("find");
  const boxes = findBoard(canvas);
  if (!boxes.length) return null;
  onStep?.("read");
  const net = await load();
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let best = null;
  for (const { x, y, size } of boxes.slice(0, 3)) {
    // Only the board itself is copied out of the canvas, with a little room round it.
    const pad = Math.ceil(size / 100) + 2;
    const x0 = Math.max(0, Math.floor(x) - pad), y0 = Math.max(0, Math.floor(y) - pad);
    const w = Math.min(canvas.width, Math.ceil(x + size) + pad) - x0, h = Math.min(canvas.height, Math.ceil(y + size) + pad) - y0;
    if (w < 80 || h < 80) continue;
    const found = await readSquares(ctx.getImageData(x0, y0, w, h), { x: x - x0, y: y - y0, size }, net);
    if (!found) continue;
    found.box = { x, y, size };
    if (!best || found.sure > best.sure) best = found;
    if (best.sure > 0.8) break;
  }
  return best;
}

// The same for plain RGBA pixels and a known box. Used by readBoard and by the tests.
export async function readSquares(img, box, net) {
  net ||= await load();
  const board = shrink(img, box);
  const chance = [];
  for (let i = 0; i < 64; i++) {
    if (i && i % 16 === 0) await new Promise((r) => setTimeout(r));   // let the page breathe
    chance.push(look(net, board, i));
  }
  return judge(chance, board, await letters(img, box));
}

// ---------------------------------------------------------------- picture

// Weights for shrinking one axis: every output pixel is the average of the stretch of input it covers.
function axis(from, step, length, n = SIDE) {
  const wide = Math.max(step, 1), out = [];
  for (let i = 0; i < n; i++) {
    const c = from + (i + 0.5) * step, a = c - wide / 2, b = c + wide / 2, at = [], w = [];
    for (let j = Math.floor(a); j < b; j++) {
      const part = Math.min(b, j + 1) - Math.max(a, j);
      if (part > 0) { at.push(Math.max(0, Math.min(length - 1, j))); w.push(part / wide); }
    }
    out.push({ at, w });
  }
  return out;
}

// The board as SIDE x SIDE RGB, stretched so that its darkest and lightest parts are -1 and 1.
function shrink({ data, width, height }, { x, y, size }) {
  const step = size / (8 * CELL), xs = axis(x - EDGE * step, step, width), ys = axis(y - EDGE * step, step, height);
  const rows = new Map();
  const row = (j) => {
    let r = rows.get(j);
    if (r) return r;
    r = new Float32Array(SIDE * 3);
    for (let i = 0, k = 0; i < SIDE; i++, k += 3) {
      const { at, w } = xs[i];
      let R = 0, G = 0, B = 0;
      for (let n = 0; n < at.length; n++) { const p = (j * width + at[n]) * 4, f = w[n]; R += data[p] * f; G += data[p + 1] * f; B += data[p + 2] * f; }
      r[k] = R; r[k + 1] = G; r[k + 2] = B;
    }
    rows.set(j, r);
    return r;
  };
  const out = new Float32Array(SIDE * SIDE * 3), count = new Uint32Array(256);
  for (let j = 0; j < SIDE; j++) {
    const { at, w } = ys[j], o = j * SIDE * 3;
    for (let n = 0; n < at.length; n++) { const r = row(at[n]), f = w[n]; for (let k = 0; k < r.length; k++) out[o + k] += r[k] * f; }
    for (const k of rows.keys()) if (k < at[0]) rows.delete(k);
    for (let i = 0, k = o; i < SIDE; i++, k += 3) count[Math.max(0, Math.min(255, Math.floor(out[k] * 0.299 + out[k + 1] * 0.587 + out[k + 2] * 0.114)))]++;
  }
  const all = SIDE * SIDE;
  let lo = 0, hi = 0, sum = 0;
  for (let v = 0, l = false, h = false; v < 256; v++) {
    sum += count[v];
    if (!l && sum >= all * 0.01) { lo = v; l = true; }
    if (!h && sum >= all * 0.99) { hi = v; h = true; }
  }
  if (hi - lo < 40) { const m = (hi + lo) / 2; lo = m - 20; hi = m + 20; }
  for (let k = 0; k < out.length; k++) out[k] = Math.max(0, Math.min(1, (out[k] - lo) / (hi - lo))) * 2 - 1;
  return out;
}

// ---------------------------------------------------------------- net

const nets = {};
export function load(name = "pieces", side = CROP) {
  if (!nets[name]) {
    nets[name] = fetch(new URL(`../vision/${name}.bin`, import.meta.url))
      .then((r) => { if (!r.ok) throw new Error("no weights"); return r.arrayBuffer(); }).then((b) => unpack(b, side));
    nets[name].catch(() => { delete nets[name]; });
  }
  return nets[name];
}

// File: "CCV1", layer count, per layer { kind, size, step, in, out } as uint16, then all weights as 16-bit floats:
// for each layer the weights, four outputs side by side, and one bias per output. Last: sharpness of the answers.
export function unpack(buffer, side = CROP) {
  const head = new Uint16Array(buffer, 0, 3), n = head[2];
  if (head[0] !== 0x4343 || head[1] !== 0x3156) throw new Error("bad weights");
  const shape = new Uint16Array(buffer, 6, n * 5), raw = new Uint16Array(buffer, 6 + n * 10);
  const f = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) f[i] = half(raw[i]);
  const net = { layers: [], sharp: f[f.length - 1] };
  let at = 0;
  for (let i = 0; i < n; i++) {
    const [kind, k, step, cin, cout] = shape.subarray(i * 5, i * 5 + 5);
    const span = kind ? cin : k * k * cin, rows = Math.ceil(cout / 4) * 4;
    const w = f.subarray(at, at += span * rows), b = f.subarray(at, at += rows);
    const to = kind ? 1 : Math.ceil(side / step);
    net.layers.push({ kind, k, step, cin, cout, rows, span, w, b, from: side, to, out: new Float32Array(to * to * cout) });
    side = to;
  }
  net.value = new Float32Array(4096); net.place = new Int32Array(4096);
  return net;
}

function half(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  return e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * (m / 1024);
}

// Chances of the 13 answers for square i (0 = top left, row by row). When the net hesitates it gets four more looks,
// each a pixel off, and the answers are averaged.
function look(net, board, i) {
  const x = view(board, i, 0, 0);
  let lo = 9, hi = -9;
  for (let r = 4; r < 28; r++) for (let c = 4; c < 28; c++) { const v = x[(r * CROP + c) * 3 + 1]; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 0.035) return new Float64Array(13).map((_, k) => (k ? 1e-5 : 1));   // one flat colour: nothing there
  const p = ask(net, x);
  if (Math.max(...p) > 0.97) return p;
  const all = [p, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ask(net, view(board, i, a, b)))];
  const mean = p.map((_, k) => Math.exp(all.reduce((t, q) => t + Math.log(q[k] + 1e-9), 0) / 5));
  const sum = mean.reduce((a, b) => a + b);
  return mean.map((v) => v / sum);
}

function view(board, i, dx, dy) {
  const top = (i >> 3) * CELL + dy, left = (i & 7) * CELL + dx, x = new Float32Array(CROP * CROP * 3), keep = (v) => Math.max(0, Math.min(SIDE - 1, v));
  for (let r = 0, k = 0; r < CROP; r++) for (let c = 0; c < CROP; c++) {
    const p = (keep(top + r) * SIDE + keep(left + c)) * 3;
    x[k++] = board[p]; x[k++] = board[p + 1]; x[k++] = board[p + 2];
  }
  return x;
}

function ask(net, a) {
  const last = net.layers.length - 1;
  net.layers.forEach((L, l) => { a = L.kind ? dense(net, L, a, l === last) : conv(net, L, a); });
  const most = Math.max(...a), p = Float64Array.from(a, (v) => Math.exp((v - most) * net.sharp)), sum = p.reduce((x, y) => x + y);
  return p.map((v) => v / sum);
}

// Half the numbers inside the net are zero, so each window first lists the ones that aren't.
function conv(net, L, x) {
  const { k, step, cin, from, to, out, cout } = L, r = k >> 1, { value, place } = net, line = k * cin;
  for (let oy = 0, o = 0; oy < to; oy++) for (let ox = 0; ox < to; ox++, o += cout) {
    let n = 0;
    for (let ky = 0; ky < k; ky++) {
      const iy = oy * step + ky - r;
      if (iy < 0 || iy >= from) continue;
      const a = Math.max(0, r - ox * step), b = Math.min(k, from - ox * step + r);
      let s = (iy * from + ox * step + a - r) * cin;
      for (let j = ky * line + a * cin, end = ky * line + b * cin; j < end; j++, s++) { const v = x[s]; if (v !== 0) { value[n] = v; place[n++] = j * 4; } }
    }
    mul(L, value, place, n, out, o, false);
  }
  return out;
}

function dense(net, L, x, last) {
  const { value, place } = net;
  let n = 0;
  for (let j = 0; j < L.span; j++) if (x[j] !== 0) { value[n] = x[j]; place[n++] = j * 4; }
  mul(L, value, place, n, L.out, 0, last);
  return L.out;
}

function mul({ w, b, span, rows, cout }, value, place, n, out, o, keep) {
  for (let q = 0; q < rows; q += 4) {
    const base = q * span;
    let s0 = b[q], s1 = b[q + 1], s2 = b[q + 2], s3 = b[q + 3];
    for (let i = 0; i < n; i++) {
      const v = value[i], p = base + place[i];
      s0 += v * w[p]; s1 += v * w[p + 1]; s2 += v * w[p + 2]; s3 += v * w[p + 3];
    }
    out[o + q] = keep || s0 > 0 ? s0 : 0;
    if (q + 1 < cout) out[o + q + 1] = keep || s1 > 0 ? s1 : 0;
    if (q + 2 < cout) out[o + q + 2] = keep || s2 > 0 ? s2 : 0;
    if (q + 3 < cout) out[o + q + 3] = keep || s3 > 0 ? s3 : 0;
  }
}

// ---------------------------------------------------------------- 1 to 8 and a to h

// Many boards have their numbers and letters printed on the edge squares or just outside. A second, tiny net reads
// them. Above 0: White is at the bottom. Below 0: at the top. Near 0: nothing to read. In nats.
const NOTE = 16;
async function letters(img, { x, y, size }) {
  const net = await load("coords", NOTE), s = size / 8, grey = new Float32Array(NOTE * NOTE);
  if (s < 16) return 0;
  const read = (left, top, wide) => {
    if (left < -wide / 3 || top < -wide / 3 || left + wide > img.width + wide / 3 || top + wide > img.height + wide / 3) return null;
    const xs = axis(left, wide / NOTE, img.width, NOTE), ys = axis(top, wide / NOTE, img.height, NOTE);
    for (let j = 0; j < NOTE; j++) for (let i = 0; i < NOTE; i++) {
      let v = 0;
      ys[j].at.forEach((r, a) => xs[i].at.forEach((c, b) => {
        const p = (r * img.width + c) * 4;
        v += (img.data[p] * 0.299 + img.data[p + 1] * 0.587 + img.data[p + 2] * 0.114) * ys[j].w[a] * xs[i].w[b];
      }));
      grey[j * NOTE + i] = v;
    }
    const mid = [...grey].sort((a, b) => a - b)[grey.length / 2];
    let far = 12;
    for (const v of grey) far = Math.max(far, Math.abs(v - mid));
    return ask(net, grey.map((v) => (v - mid) / far));
  };
  const small = 0.34 * s, big = 0.44 * s;
  const places = [   // n = 0..7 down or across; first = what the first one says when White is at the bottom
    ...[-0.02 * s, size - 0.32 * s].map((l) => [(n) => read(x + l, y + (n - 0.02) * s, small), 7, 0]),
    ...[-0.48 * s, size + 0.04 * s].map((l) => [(n) => read(x + l, y + (n + 0.28) * s, big), 7, 0]),
    ...[-0.02 * s, 0.68 * s].map((l) => [(n) => read(x + n * s + l, y + size - 0.32 * s, small), 8, 15]),
    ...[-0.48 * s, size + 0.04 * s].map((t) => [(n) => read(x + (n + 0.28) * s, y + t, big), 8, 15]),
  ];
  let sum = 0;
  for (const [at, first, last] of places) {
    const way = Math.sign(last - first);
    for (let n = 0; n < 8; n++) { const p = at(n); if (p) sum += Math.log((p[first + way * n] + 0.03) / (p[last - way * n] + 0.03)); }
  }
  return sum;
}

// ---------------------------------------------------------------- chess sense

const UNSURE = 0.9;
const at = (i, flip) => "abcdefgh"[flip ? 7 - (i & 7) : i & 7] + (flip ? (i >> 3) + 1 : 8 - (i >> 3));

// chance: 64 lists of 13. Gives the finished reading, or null when this is no chess position.
export function judge(chance, board = null, edge = 0) {
  const kind = chance.map(top), sureness = chance.map((p, i) => p[kind[i]]);
  const put = (i, k) => { kind[i] = k; sureness[i] = Math.min(0.5, chance[i][k]); };
  const squares = (k) => [...kind.keys()].filter((i) => kind[i] === k);
  const next = (i, no) => { let b = 0, v = -1; chance[i].forEach((p, k) => { if (!no(k) && p > v) { v = p; b = k; } }); return b; };

  // No pawns on the first or last row, at most 8 a side, one king a side. A square the net is sure of stays as it is.
  const pawn = (k) => k === WP || k === BP;
  for (let i = 0; i < 64; i++) if ((i < 8 || i > 55) && pawn(kind[i]) && sureness[i] < UNSURE) put(i, next(i, pawn));
  for (const [p, k] of [[WP, WK], [BP, BK]]) {
    const pawns = squares(p).sort((a, b) => chance[a][p] - chance[b][p]);
    while (pawns.length > 8 && chance[pawns[0]][p] < UNSURE) { const i = pawns.shift(); put(i, next(i, (x) => x === p)); }
    const kings = squares(k).sort((a, b) => chance[a][k] - chance[b][k]);
    while (kings.length > 1 && chance[kings[0]][k] < UNSURE) { const i = kings.shift(); put(i, next(i, (x) => x === k)); }
    if (!kings.length) {
      let b = -1;
      for (let i = 0; i < 64; i++) if (kind[i] !== WK && kind[i] !== BK && sureness[i] < UNSURE && (b < 0 || chance[i][k] > chance[b][k])) b = i;
      if (b >= 0 && chance[b][k] > 0.03) put(b, k);
    }
  }

  const men = kind.filter(Boolean).length, wk = squares(WK), bk = squares(BK);
  if (men < 2) return null;
  // Something else drawn on squares (draughts, a pattern): the net has no clear opinion on most of it.
  let clear = 0;
  for (let i = 0; i < 64; i++) if (kind[i] && sureness[i] > 0.7) clear++;
  if (clear < men * (wk.length + bk.length ? 0.5 : 0.95)) return null;

  const flip = whiteBelow(kind) + edge * 0.6 < -2;
  const map = {}, rows = [];
  for (let r = 0; r < 8; r++) {
    let line = "", gap = 0;
    for (let c = 0; c < 8; c++) {
      const i = flip ? 63 - (r * 8 + c) : r * 8 + c, k = KIND[kind[i]];
      if (!k) { gap++; continue; }
      map[at(i, flip)] = k;
      line += (gap || "") + (k[0] === "w" ? k[1].toUpperCase() : k[1]);
      gap = 0;
    }
    rows.push(line + (gap || ""));
  }
  const legal = wk.length === 1 && bk.length === 1 && squares(WP).length < 9 && squares(BP).length < 9
    && ![...kind.keys()].some((i) => (i < 8 || i > 55) && pawn(kind[i])) && men <= 32;
  return {
    map, fen: rows.join("/"), white: flip ? "top" : "bottom", turn: whoseTurn(kind, flip, board), box: null,
    sure: chanceAllRight(sureness, legal),
    doubts: [...kind.keys()].filter((i) => sureness[i] < UNSURE).sort((a, b) => sureness[a] - sureness[b]).slice(0, 12).map((i) => at(i, flip)),
  };
}

const top = (p) => { let b = 0; for (let k = 1; k < p.length; k++) if (p[k] > p[b]) b = k; return b; };

// Chance that all 64 squares are right. The product of the squares' own chances is too gloomy: the power was fitted on
// 500 drawn boards with known answers, half of them in piece styles the net had never seen.
function chanceAllRight(sureness, legal) {
  const v = Math.exp(0.4 * sureness.reduce((t, p) => t + Math.log(Math.max(1e-6, p)), 0));
  return legal ? v : v * 0.3;
}

// Pawns stand nearer their own side, and so do kings. White is at the bottom unless the pieces clearly say otherwise.
const PAWN_ROW = [0, 0.001, 0.4, 0.21, 0.19, 0.12, 0.055, 0.025, 0.001];   // chance of a pawn on its 1st..8th row
const KING_ROW = [0, 0.5, 0.17, 0.1, 0.07, 0.06, 0.05, 0.03, 0.02];
function whiteBelow(kind) {   // above 0: White at the bottom, in nats
  let up = 0;
  kind.forEach((k, i) => {
    const row = 8 - (i >> 3), white = k < 7;
    const own = white ? row : 9 - row;
    if (k === WP || k === BP) up += 0.6 * Math.log(PAWN_ROW[own] / PAWN_ROW[9 - own]);
    else if (k === WK || k === BK) up += 0.8 * Math.log(KING_ROW[own] / KING_ROW[9 - own]);
    else if (k) up += own === 1 ? 0.25 : own === 8 ? -0.25 : 0;
  });
  return up;
}

// ---- whose turn ----

// A side in check has to move. Otherwise: two coloured squares, one empty and one with a piece that can have come
// from there, are the last move, so it's the other side's turn. Anything less clear is null.
function whoseTurn(kind, flip, board) {
  const wk = kind.indexOf(WK), bk = kind.indexOf(BK);
  const white = wk >= 0 && attacked(kind, wk, 1, flip), black = bk >= 0 && attacked(kind, bk, 0, flip);
  if (white !== black) return white ? "w" : "b";
  if (white || !board) return null;
  const lit = coloured(board);
  if (lit.length !== 2) return null;
  const [a, b] = kind[lit[0]] ? lit : [lit[1], lit[0]];   // a: where it stands, b: where it came from
  if (!kind[a] || kind[b]) return null;
  const k = kind[a], w = k < 7, t = (k - 1) % 6, dx = Math.abs((a & 7) - (b & 7)), dy = (b >> 3) - (a >> 3), ady = Math.abs(dy);
  const fwd = (w !== flip) ? dy : -dy;                    // steps towards the other side
  const home = 9 - (w !== flip ? 8 - (a >> 3) : (a >> 3) + 1);   // 1 = the far row
  const ok = t === 0 ? (dx === 0 && (fwd === 1 || fwd === 2)) || (dx === 1 && fwd === 1)
    : t === 1 ? dx * ady === 2 : t === 2 ? dx === ady : t === 3 ? !dx || !dy : t === 4 ? dx === ady || !dx || !dy : Math.max(dx, ady) === 1 || (dx === 2 && !dy);
  if (!ok && !(home === 1 && fwd === 1 && dx < 2 && t !== 5)) return null;
  return w ? "b" : "w";
}

function attacked(kind, sq, by, flip) {   // by: 0 White, 1 Black
  const x = sq & 7, y = sq >> 3, get = (c, r) => (c < 0 || r < 0 || c > 7 || r > 7 ? -1 : kind[r * 8 + c]), o = by * 6;
  const d = (by === 0) !== flip ? 1 : -1;  // where the attacker's pawns stand
  if (get(x - 1, y + d) === 1 + o || get(x + 1, y + d) === 1 + o) return true;
  for (const [a, b] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) if (get(x + a, y + b) === 2 + o) return true;
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]])
    for (let n = 1; ; n++) {
      const p = get(x + a * n, y + b * n);
      if (p === 0) continue;
      if (p === 5 + o || p === (a && b ? 3 : 4) + o) return true;
      break;
    }
  return false;
}

// Squares whose own colour is off, compared with the other squares of the same shade. Read near the corners, where
// pieces don't reach, and as the middle value so that letters and arrows don't count.
function coloured(board) {
  const own = [];
  for (let i = 0; i < 64; i++) {
    const top = EDGE + (i >> 3) * CELL, left = EDGE + (i & 7) * CELL, c = [[], [], []];
    for (const [r0, c0] of [[2, 2], [2, 20], [20, 2], [20, 20]]) for (let r = 0; r < 6; r += 2) for (let q = 0; q < 6; q += 2) {
      const p = ((top + r0 + r) * SIDE + left + c0 + q) * 3;
      c[0].push(board[p]); c[1].push(board[p + 1]); c[2].push(board[p + 2]);
    }
    own.push(c.map(middle));
  }
  const far = [];
  for (let s = 0; s < 2; s++) {
    const same = own.map((v, i) => [v, i]).filter(([, i]) => (((i >> 3) + i) & 1) === s);
    const mid = [0, 1, 2].map((k) => middle(same.map(([v]) => v[k])));
    const off = same.map(([v, i]) => [Math.hypot(v[0] - mid[0], v[1] - mid[1], v[2] - mid[2]), i]);
    const usual = middle(off.map(([d]) => d));
    for (const [d, i] of off) far.push([d / Math.max(0.05, usual), d, i]);
  }
  return far.filter(([rel, d]) => d > 0.16 && rel > 3.2).map(([, , i]) => i);
}

const middle = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
