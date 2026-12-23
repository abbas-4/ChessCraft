// Finds a flat, digital chess board in a picture. No libraries, no network.
//
//   findBoard(canvas)          -> [{ x, y, size, score }]   best first, at most 3, [] when there's no board
//   findBoardIn({data,width,height})  the same, for ImageData-like RGBA pixels
//
// x, y, size are in the picture's own pixels (fractions allowed; x = 0 is the left edge of the first pixel).
// When a screenshot cuts a few pixels off the board, the box is the whole board: x or y can be a little below 0,
// and x + size a little past the edge. score is 0..1.
//
// How it works. Where four squares meet, the colours cross: light/dark over dark/light. Pieces almost never cover that
// spot. So: shrink the picture, mark every "crossing", grow a grid from crossings that sit at equal steps and flip
// sign at each step, take the 7x7 inner crossings, check the 64 squares (and that the pattern stops there), then line
// the grid up with the real edges at full size.

const MIN_SQUARE = 11;       // px: smaller boards can't be read anyway

export function findBoard(canvas) {
  const w = canvas.width, h = canvas.height;
  if (!w || !h) return [];
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return findBoardIn(ctx.getImageData(0, 0, w, h));
}

export function findBoardIn(img) {
  const { width: w, height: h } = img;
  if (Math.min(w, h) < MIN_SQUARE * 7) return [];
  let out = search(img, LUMA);
  // Two colours of the same brightness (rare): look again at the colour differences alone.
  if (!out.length) out = search(img, WARMTH);
  if (!out.length) return [];
  return out.sort((a, b) => b.rank - a.rank).slice(0, 3).map(({ x, y, size, score }) => ({ x, y, size, score }));
}

// ---- planes ----

const LUMA = 0, WARMTH = 1;

function plane(img, kind) {
  const { data, width, height } = img, n = width * height, p = new Uint8Array(n);
  if (kind === LUMA) for (let i = 0, j = 0; i < n; i++, j += 4) p[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  else for (let i = 0, j = 0; i < n; i++, j += 4) p[i] = 128 + ((data[j] * 2 - data[j + 1] - data[j + 2]) >> 2);
  return { p, w: width, h: height };
}

// Half size, averaging 2x2 blocks. Values keep 0..255 scale but as floats, so soft contrast survives.
function half({ p, w, h }) {
  const W = w >> 1, H = h >> 1, q = new Float32Array(W * H);
  for (let y = 0, k = 0; y < H; y++) {
    let a = y * 2 * w, b = a + w;
    for (let x = 0; x < W; x++, a += 2, b += 2) q[k++] = (p[a] + p[a + 1] + p[b] + p[b + 1]) * 0.25;
  }
  return { p: q, w: W, h: H };
}

// ---- search ----

function search(img, kind) {
  let full = plane(img, kind), scale = 1;
  while (full.w * full.h > 9e6) { full = half(full); scale *= 2; }     // bigger than 4K: a camera photo, no need for every pixel
  const found = [], cloth = [];         // cloth: check patterns that go on past 8x8
  let level = full, finer = full, f = 1;
  // At each level squares of about 8..22 px are looked for; every level halves the picture.
  while (Math.min(level.w, level.h) >= 54) {
    if (f > 1 || Math.max(level.w, level.h) <= 1100) {
      const tried = [];
      for (const g of grids(level, f).sort((a, b) => b.n - a.n)) {
        if (g.s * f < MIN_SQUARE) continue;
        const near = t => Math.abs(t.s - g.s) < 0.03 * g.s && Math.abs(t.x - g.x) < 0.3 * g.s && Math.abs(t.y - g.y) < 0.3 * g.s;
        if (tried.length >= 40) break;
        if (tried.some(near)) continue;
        tried.push(g);
        const b = check(full, finer, { x: g.x * f, y: g.y * f, s: g.s * f }, f);
        if (!b) continue;
        if (b.cloth) cloth.push(b);
        // seen from far away, fine checks can look like bigger ones
        else if (!cloth.some(c => b.size > 1.2 * c.size && overlap(b, c) > 0.5)) found.push(b);
      }
    }
    finer = level; level = half(level); f *= 2;
  }
  found.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const b of found) if (!keep.some(k => overlap(k, b) > 0.15)) keep.push(b);
  return keep.map(b => ({ x: b.x * scale, y: b.y * scale, size: b.size * scale, score: b.score, rank: b.rank }));
}

function overlap(a, b) {
  const w = Math.min(a.x + a.size, b.x + b.size) - Math.max(a.x, b.x), h = Math.min(a.y + a.size, b.y + b.size) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h / Math.min(a.size * a.size, b.size * b.size) : 0;
}

const FLOOR = 2.2;           // the weakest crossing worth marking, in grey levels

// Signed crossing strength at every pixel corner: + when up-left and down-right are the light ones.
function crossings({ p, w, h }) {
  const r = new Float32Array(w * h), box = new Float32Array(w * h);
  // box[y*w+x] = sum of the 2x2 block starting at x,y
  for (let y = 0; y < h - 1; y++) for (let x = 0, i = y * w; x < w - 1; x++, i++) box[i] = p[i] + p[i + 1] + p[i + w] + p[i + w + 1];
  const F = FLOOR * 4;
  for (let y = 3; y < h - 3; y++) {
    const up = (y - 3) * w, dn = (y + 1) * w;
    for (let x = 3; x < w - 3; x++) {
      const a = box[up + x - 3], b = box[up + x + 1], d = box[dn + x - 3], c = box[dn + x + 1];
      let v = 0;
      if (a > b) { if (c > b && a > d && c > d) { v = (a < c ? a : c) - (b > d ? b : d); if (v < F) v = 0; } }
      else if (b > c && d > a && d > c) { v = (b < d ? b : d) - (a > c ? a : c); v = v < F ? 0 : -v; }
      r[y * w + x] = v * 0.25;
    }
  }
  return r;
}

function grids(level, f) {
  const { w, h } = level, r = crossings(level), pts = [], out = [];
  for (let y = 3; y < h - 3; y++) for (let x = 3, i = y * w + 3; x < w - 3; x++, i++) {
    const v = r[i]; if (!v) continue;
    const m = v < 0 ? -v : v, s = v < 0 ? -1 : 1;
    if (r[i - 1] * s >= m || r[i + 1] * s > m || r[i - w] * s >= m || r[i + w] * s > m
      || r[i - w - 1] * s >= m || r[i - w + 1] * s >= m || r[i + w - 1] * s > m || r[i + w + 1] * s > m) continue;
    pts.push(i);
  }
  const used = new Uint8Array(w * h);
  // Strongest crossing with sign `sg` within 1 px of x,y. Position comes back in hit.
  const hit = { x: 0, y: 0, v: 0 };
  const near = (x, y, sg, k) => {
    const X = Math.round(x), Y = Math.round(y);
    hit.v = 0;
    if (X < 4 || Y < 4 || X >= w - 4 || Y >= h - 4) return false;
    for (let v = Y - k; v <= Y + k; v++) for (let u = X - k; u <= X + k; u++) {
      const q = r[v * w + u] * sg;
      if (q > hit.v) { hit.v = q; hit.x = u; hit.y = v; }
    }
    return hit.v > 0;
  };
  let budget = 8000;          // a busy photo has thousands of chance crossings; a board needs only a few tries
  for (const i of pts) {
    if (used[i]) continue;
    const x = i % w, y = (i / w) | 0, sg = r[i] < 0 ? -1 : 1, m = Math.abs(r[i]);
    for (let s = 8; s <= 22; s++) {
      const e = r[i + s] * -sg;
      if (x + s >= w - 3 || y + s >= h - 3 || !(e > m * 0.35) || e * 0.35 > m) continue;
      if (r[i + s - 1] * -sg > e || r[i + s + 1] * -sg > e) continue;
      if (!near(x, y + s, -sg, 1) || hit.v < m * 0.35) continue;
      if (!near(x + s, y + s, sg, 1) || hit.v < m * 0.35) continue;
      if (--budget < 0) return out;
      const g = grow(x, y, s, sg, m, near, hit, used, w);
      if (g) out.push(g);
    }
  }
  return out;
}

// Grow outward from one crossing, refitting step and origin as it goes. Returns the best 7x7 block of crossings.
function grow(x0, y0, s0, sg, m, near, hit, used, w) {
  let ox = x0, oy = y0, sx = s0, sy = s0;
  const R = 7, N = 2 * R + 1, got = new Uint8Array(N * N), P = [];
  for (let ring = 1; ring <= R; ring++) {
    for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
      const k = (j + R) * N + i + R;
      if (got[k]) continue;
      if (near(ox + i * sx, oy + j * sy, (i + j) & 1 ? -sg : sg, 1) && hit.v > m * 0.25) { got[k] = 1; P.push(i, j, hit.x, hit.y); }
    }
    // straight-line fit of position against index, both ways
    let n = 0, si = 0, sj = 0, X = 0, Y = 0, ii = 0, jj = 0, ix = 0, jy = 0;
    for (let q = 0; q < P.length; q += 4) { const i = P[q], j = P[q + 1], u = P[q + 2], v = P[q + 3]; n++; si += i; sj += j; X += u; Y += v; ii += i * i; jj += j * j; ix += i * u; jy += j * v; }
    const di = n * ii - si * si, dj = n * jj - sj * sj;
    if (n < 5 || !di || !dj) return null;
    sx = (n * ix - si * X) / di; sy = (n * jy - sj * Y) / dj; ox = (X - sx * si) / n; oy = (Y - sy * sj) / n;
    if (Math.abs(sx - sy) > 0.09 * (sx + sy) / 2 || sx < 7 || sx > 24) return null;
    if (ring === 2 && n < 12) return null;
    if (ring === 3 && n < 20) return null;
  }
  // which 7x7 window holds the most?
  let best = 0, bi = 0, bj = 0;
  for (let j = 0; j + 7 <= N; j++) for (let i = 0; i + 7 <= N; i++) {
    let n = 0;
    for (let v = 0; v < 7; v++) for (let u = 0; u < 7; u++) n += got[(j + v) * N + i + u];
    if (n > best) { best = n; bi = i; bj = j; }
  }
  if (best < 26) return null;
  for (let q = 0; q < P.length; q += 4) used[P[q + 3] * w + P[q + 2]] = 1;
  const s = (sx + sy) / 2;
  return { x: ox + (bi - R - 1) * sx, y: oy + (bj - R - 1) * sy, s, n: best };
}

// ---- line up with the real edges ----

// How strongly the light/dark step shows at each offset from the guessed line, over the seven inner lines.
// Offsets run in steps of `st` px from -reach..reach. `along` = 1 for vertical lines (walk down the rows).
function lineUp(full, g, vertical, reach) {
  const { p, w, h } = full, S = g.s, L = vertical ? w : h, T = vertical ? h : w;
  const a0 = vertical ? g.x : g.y, t0 = vertical ? g.y : g.x;
  const n = Math.ceil(reach) * 2 + 1, c = (n - 1) / 2, prof = [];
  const dA = vertical ? 1 : w, dT = vertical ? w : 1, step = Math.max(1, S / 24);
  for (let k = 1; k <= 7; k++) {
    const base = Math.round(a0 + k * S), P = new Float32Array(n);
    for (let c8 = 0; c8 < 8; c8++) {
      const sg = (k + c8) & 1 ? 1 : -1;
      for (let t = t0 + (c8 + 0.06) * S; t < t0 + (c8 + 0.94) * S; t += step) {
        const T0 = Math.round(t); if (T0 < 0 || T0 >= T) continue;
        for (let o = 0; o < n; o++) {
          const e = base + o - c;           // the edge between pixel e-1 and e
          if (e < 1 || e >= L) continue;
          let d = (p[e * dA + T0 * dT] - p[(e - 1) * dA + T0 * dT]) * sg;
          P[o] += d > 40 ? 40 : d < -40 ? -40 : d;
        }
      }
    }
    prof.push({ base, P });
  }
  return { prof, n, c };
}

// flip: -1 when the even squares (top-left's colour) are the light ones.
function fit(full, g, reach, flip) {
  const V = lineUp(full, g, true, reach), H = lineUp(full, g, false, reach);
  const ax = axis(V, g.x, g.s, flip), ay = axis(H, g.y, g.s, flip);
  if (!ax || !ay) return null;
  return { x: ax.a, y: ay.a, sx: ax.s, sy: ay.s, crisp: Math.min(ax.crisp, ay.crisp) };
}

function axis({ prof, n, c }, a0, s0, flip) {
  // best straight line through the seven profiles: try step and origin together
  const at = (q, e) => { const o = e - q.base + c, i = Math.floor(o), t = o - i; return i < 0 || i + 1 >= n ? 0 : (q.P[i] * (1 - t) + q.P[i + 1] * t) * flip; };
  let best = -1, A = a0, S = s0;
  let ra = c, rs = c / 4;
  // the middle line is the steadiest anchor: search on (middle position, step)
  let mid = a0 + 4 * s0;
  for (let pass = 0; pass < 4; pass++) {
    const da = Math.max(ra / 10, 0.02), ds = Math.max(rs / 8, 0.005), M = mid, S0 = S;
    best = -1;
    for (let u = -ra; u <= ra + 1e-9; u += da) for (let v = -rs; v <= rs + 1e-9; v += ds) {
      let t = 0;
      for (let k = 0; k < 7; k++) { const z = at(prof[k], M + u + (k - 3) * (S0 + v)); if (z > 0) t += z; }
      if (t > best) { best = t; mid = M + u; S = S0 + v; }
    }
    ra = da * 1.5; rs = ds * 1.5;
  }
  if (best <= 0) return null;
  // the seven profiles added up, `o` px away from the line
  const all = o => { let t = 0; for (let k = 0; k < 7; k++) t += Math.max(0, at(prof[k], mid + (k - 3) * S + o)); return t; };
  // then the centre of each step, and a least-squares line through them
  const pts = [];
  for (let k = 0; k < 7; k++) {
    const e = mid + (k - 3) * S, q = prof[k], o = Math.round(e - q.base + c);
    let m = 0, mx = 0;
    for (let i = Math.max(0, o - 2); i <= Math.min(n - 1, o + 2); i++) { const z = Math.max(0, q.P[i] * flip); m += z; mx += z * (i - c + q.base); }
    if (m > 0) pts.push([k - 3, mx / m, m]);
  }
  let W = 0, si = 0, X = 0, ii = 0, ix = 0;
  for (const [i, u, m] of pts) { if (Math.abs(u - (mid + i * S)) > 2) continue; W += m; si += m * i; X += m * u; ii += m * i * i; ix += m * i * u; }
  const d = W * ii - si * si;
  if (d > 1e-6) { const s = (W * ix - si * X) / d, a = (X - s * si) / W; if (Math.abs(s - S) < 0.6 && Math.abs(a - mid) < 2) { S = s; mid = a; } }
  // Squares with a gap between them show two equal steps side by side: the true line is halfway.
  const top = all(0);
  let two = 0, tv = top * 0.75;
  for (let o = -Math.min(c, S * 0.13); o <= Math.min(c, S * 0.13); o += 0.5) if (Math.abs(o) >= Math.max(1.5, S * 0.045)) { const t = all(o); if (t > tv) { tv = t; two = o; } }
  // a real edge is a sharp step; soft stripes and shading are not
  const crisp = (Math.max(top, tv) + 1) / ((all(0.75 - c) + all(c - 0.75)) / 2 + 1);
  return { a: mid - 4 * S + two / 2, s: S, crisp };
}

// ---- is it really a board? ----

// Typical brightness near the four corners of a square (pieces, dots and letters mostly keep clear of them).
// `spread` is small when those spots agree, i.e. the square is one plain colour.
const SPOTS = [];
for (const a of [0.09, 0.16]) for (const b of [0.09, 0.16]) SPOTS.push([a, b], [1 - a, b], [a, 1 - b], [1 - a, 1 - b]);

function cell({ p, w, h }, x, y, sx, sy) {
  const v = [], raw = [], big = sx >= 15;       // with room to spare, average 3x3 so grain and hatching even out
  for (const [u, t] of SPOTS) {
    const X = Math.floor(x + u * sx), Y = Math.floor(y + t * sy), i = Y * w + X;
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    raw.push(p[i]);
    v.push(!big || X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1 ? p[i]
      : (p[i - w - 1] + p[i - w] + p[i - w + 1] + p[i - 1] + p[i] + p[i + 1] + p[i + w - 1] + p[i + w] + p[i + w + 1]) / 9);
  }
  if (v.length < SPOTS.length / 3) return null;
  const up = (a, b) => a - b;
  v.sort(up); raw.sort(up);
  return { v: v[v.length >> 1], spread: raw[(raw.length * 3) >> 2] - raw[raw.length >> 2] };
}

// How each square differs from the squares beside it, signed so that a proper light/dark order gives numbers of one sign.
// Comparing with neighbours, not with the whole board, forgives shadows and uneven light.
function steps(at, i0, j0) {
  const d = [];
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const c = at(i0 + i, j0 + j);
    if (!c) { d.push(null); continue; }
    const near = [];
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (i + a < 0 || i + a > 7 || j + b < 0 || j + b > 7) continue;
      const q = at(i0 + i + a, j0 + j + b);
      if (q) near.push(q.v);
    }
    near.sort((a, b) => a - b);       // middle of the neighbours: one highlighted square shouldn't upset the rest
    const n = near.length, mid = n && (near[n >> 1] + near[(n - 1) >> 1]) / 2;
    d.push(n ? ((i0 + j0 + i + j) & 1 ? -1 : 1) * (c.v - mid) : null);
  }
  const s = d.filter(v => v !== null).sort((a, b) => a - b), n = s.length;
  const gap = n ? s[n >> 1] : 0, sg = gap < 0 ? -1 : 1;
  let good = 0, clean = 0;
  for (const v of s) {
    if (v * sg > Math.abs(gap) * 0.12) good++;
    if (Math.abs(v - gap) < Math.max(6, Math.abs(gap) * 0.35)) clean++;
  }
  return { n, gap: Math.abs(gap), sg, good: good / n, clean: clean / n };
}

const cells = (pic, x, y, sx, sy) => {
  const seen = new Map();
  return (i, j) => {
    const k = i * 32 + j;
    if (!seen.has(k)) seen.set(k, cell(pic, x + i * sx, y + j * sy, sx, sy));
    return seen.get(k);
  };
};

// `finer` is the picture one level sharper than where the grid was seen.
function check(full, finer, g, f) {
  const q = f > 1 ? f / 2 : 1, down = 1 / q;
  // cheap look first: is there any light/dark order where the grid says?
  const first = steps(cells(finer, g.x * down, g.y * down, g.s * down, g.s * down), 0, 0);
  if (first.n < 48 || first.gap < 3 || first.good < 0.7) return null;
  // line up on the sharper picture, then (when that was still a shrunk one) on the real pixels
  let r = fit(finer, { x: g.x * down, y: g.y * down, s: g.s * down }, f > 1 ? 4 : 3, -first.sg);
  if (!r) return null;
  const crisp = r.crisp;
  if (q > 1) r = fit(full, { x: r.x * q, y: r.y * q, s: (r.sx + r.sy) / 2 * q }, Math.min(q * 0.9 + 1.5, 9), -first.sg)
    || { x: r.x * q, y: r.y * q, sx: r.sx * q, sy: r.sy * q };
  // drawn lines between the squares can pull the fit off: then the rough grid was better
  if (steps(cells(finer, r.x * down, r.y * down, r.sx * down, r.sy * down), 0, 0).good < first.good - 0.1) r = { x: g.x, y: g.y, sx: g.s, sy: g.s };
  const { sx, sy } = r;
  let { x, y } = r;
  if (Math.abs(sx - sy) > 0.05 * (sx + sy) / 2) return null;
  // The grid may sit one row or column off when crossings were hidden: keep the shift with the best order.
  const at = cells(finer, x * down, y * down, sx * down, sy * down);
  let best = null, bi = 0, bj = 0;
  for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    // a few pixels may be cut off, not half a square
    if (x + i * sx < -0.5 * sx || y + j * sy < -0.5 * sy || x + (i + 7.5) * sx > full.w || y + (j + 7.5) * sy > full.h) continue;
    const t = steps(at, i, j);
    if (t.n >= 48 && (!best || t.good + t.clean * 0.3 > best.good + best.clean * 0.3 + 0.01)) { best = t; bi = i; bj = j; }
  }
  if (!best) return null;
  const { gap, good, clean } = best;
  x += bi * sx; y += bj * sy;
  const flat = [0, 0];                // squares of each colour that are one plain colour (hatched ones aren't)
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const c = at(bi + i, bj + j); if (c && c.spread < Math.max(8, gap * 0.4)) flat[(i + j) & 1]++; }
  const even = Math.max(flat[0], flat[1]) / 32;
  if (gap < 5 || good < 0.82 || clean < 0.5 || even < 0.5 || crisp < 1.6) return null;
  if (crisp < 8 && even < 0.7 && gap < 60 || crisp < 3 && clean < 0.7) return null;     // soft stripes, chance patterns
  // Does the pattern carry on past an edge? Then it's a tablecloth, not a chess board.
  // (An outside square should look like the inside square two steps in, and unlike the one next to it.)
  for (const [di, dj, oi, oj, ni, nj] of [[1, 0, 0, -1, 0, 1], [1, 0, 0, 8, 0, -1], [0, 1, -1, 0, 1, 0], [0, 1, 8, 0, -1, 0]]) {
    const ok = [0, 0];
    let m = 0, same = 0;
    for (let k = 0; k < 8; k++) {
      const i = bi + oi + di * k, j = bj + oj + dj * k, o = at(i, j), a = at(i + ni, j + nj), b = at(i + 2 * ni, j + 2 * nj);
      if (!o || !a || !b) continue;
      m++;
      if (Math.abs(o.v - b.v) < Math.max(3, gap * 0.25) && Math.abs(o.v - a.v) > gap * 0.4) { ok[k & 1]++; if (Math.abs(o.v - b.v) < Math.max(3, gap * 0.08)) same++; }
    }
    const n = ok[0] + ok[1];
    // both colours must turn up: a plain border may well match one of them
    if (Math.min(ok[0], ok[1]) >= 2 && (n >= m * 0.74 || same >= 4 && same >= m * 0.6)) return { cloth: true, x, y, size: 4 * (sx + sy) };
  }
  const size = 4 * (sx + sy), score = Math.max(0, Math.min(1, (good - 0.75) * 4)) * (0.6 + 0.4 * clean) * Math.min(1, 0.6 + gap / 60);
  if (score < 0.36) return null;
  return { x: x + 2 * (sx - sy), y: y + 2 * (sy - sx), size, score, rank: score * Math.sqrt(size) };
}
