// Gives every move in a game a rating: brilliant, great, best … blunder.
// A move is judged by how much of your chance to win it gave away (0-100), so a small
// slip in an even game counts for more than a big one when you're already winning.
import { Chess } from "../lib/chess.js";
import { winPercent } from "./engine.js";
import { netGain, loose, VALUE } from "./tactics.js";

// best first. bad: worth going back to. say: what it means, for the results screen
export const RATINGS = [
  { id: "brilliant", name: "Brilliant", say: "Gave up a piece, and it works" },
  { id: "great", name: "Great", say: "The only good move, and you found it" },
  { id: "best", name: "Best", say: "Nothing was stronger" },
  { id: "excellent", name: "Excellent", say: "Almost as good as the best" },
  { id: "good", name: "Good", say: "Fine, but there was better" },
  { id: "book", name: "Book", say: "A known way to start a game" },
  { id: "forced", name: "Forced", say: "The only move allowed" },
  { id: "inaccuracy", name: "Inaccuracy", say: "A little slip" },
  { id: "mistake", name: "Mistake", say: "Made things worse", bad: true },
  { id: "miss", name: "Miss", say: "Missed a chance to punish a mistake", bad: true },
  { id: "blunder", name: "Blunder", say: "A really bad move", bad: true },
];
const BY = Object.fromEntries(RATINGS.map((r) => [r.id, r]));
export const rating = (id) => BY[id];

const ICONS = {
  best: '<path d="M12 4.600l2.250 4.700 5.150.700-3.750 3.600.900 5.100L12 16.200l-4.550 2.500.900-5.100L4.600 10l5.150-.700z" fill="#fff"/>',
  excellent: '<path d="M4.800 12.600l3.200 3.200 6-6.800M11.800 15.200l.800.700 6.200-7"/>',
  good: '<path d="M6.500 12.600l3.800 3.800 7.200-8.600"/>',
  book: '<path d="M12 7.600C10.200 6.300 7.700 6 5 6.300v10.400c2.700-.300 5.200 0 7 1.300 1.800-1.300 4.300-1.600 7-1.300V6.300c-2.700-.300-5.200 0-7 1.300zM12 7.600V18" stroke-width="1.900"/>',
  forced: '<path d="M5.500 12h12M12.500 7l5 5-5 5"/>',
  miss: '<path d="M7.600 7.600l8.800 8.800M16.400 7.600l-8.800 8.800"/>',
};
const SIGNS = { brilliant: "!!", great: "!", inaccuracy: "?!", mistake: "?", blunder: "??" };
export function badge(id) {
  const inside = SIGNS[id] ? `<text x="12" y="17.300" text-anchor="middle">${SIGNS[id]}</text>` : `<g>${ICONS[id]}</g>`;
  return `<svg class="rate r-${id}" viewBox="0 0 24 25" role="img" aria-label="${BY[id].name}"><circle class="edge" cx="12" cy="13" r="11.500"/><circle class="face" cx="12" cy="12" r="11.500"/>${inside}</svg>`;
}

export const winFor = (c, e) => { const w = winPercent(e.cp ?? 0, e.mate); return c === "w" ? w : 100 - w; };
// how much was given away by move k
export function lossAt(moves, ev, k) {
  const m = moves[k];
  return m.lan === ev[k].best ? 0 : Math.max(0, winFor(m.color, ev[k]) - winFor(m.color, ev[k + 1]));
}

// Did this move leave a piece to be taken, on purpose? A knight or more, and more than it won.
export function isSacrifice(m) {
  if (m.san.includes("#")) return false;
  const got = VALUE[m.captured] || 0;
  const left = loose(m.after, m.color).filter((x) => x.piece !== "p" && x.gain >= 2);
  if (!left.length || left[0].gain - got < 2) return false;
  // a piece that was being lost anyway isn't a sacrifice
  const x = left[0], moved = x.sq === m.to;
  return netGain(m.before, moved ? m.from : x.sq) < x.gain - 1;
}

function rate(moves, ev, k, book) {
  const m = moves[k], e = ev[k], last = moves[k - 1];
  const now = winFor(m.color, e), then = winFor(m.color, ev[k + 1]), loss = lossAt(moves, ev, k);
  if (k < book && loss < 10 && !m.san.includes("#")) return "book";
  const legal = new Chess(m.before, { skipValidation: true }).moves().length;
  if (legal === 1) return "forced";
  const next = e.second ? winFor(m.color, e.second) : null; // how good the second best move is
  if (loss < 2 && then >= 45 && (next === null || next < 92) && isSacrifice(m)) return "brilliant";
  if (m.lan === e.best) {
    const easy = m.captured && (last?.to === m.to || netGain(m.before, m.to) >= 3); // taking back, or taking something free
    if (next !== null && now - next >= 14 && then >= 40 && next < 90 && !easy && !m.san.includes("#")) return "great";
    return "best";
  }
  if (loss < 2) return "excellent";
  if (loss < 5) return "good";
  if (loss < 10) return "inaccuracy";
  // They slipped and it went unpunished, and you’re still in the game
  if (last && lossAt(moves, ev, k - 1) >= 10 && then >= 35 && then >= winFor(m.color, ev[k - 1]) - 6) return "miss";
  return loss < 20 ? "mistake" : "blunder";
}

// ev[k]: the engine's view before move k. book: how many moves are a known opening.
export function rateGame(moves, ev, book) {
  const cls = moves.map((_, k) => rate(moves, ev, k, book));
  return { cls, acc: { w: accuracy(moves, ev, "w"), b: accuracy(moves, ev, "b") } };
}

// One number for the whole game, 0-100. Same maths as lichess: moves count for more
// when the game is swinging, and one terrible move pulls it down.
function accuracy(moves, ev, color) {
  const win = ev.map((e) => winFor("w", e)), size = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  let sum = 0, weights = 0, inverse = 0, n = 0;
  moves.forEach((m, k) => {
    if (m.color !== color) return;
    const a = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * lossAt(moves, ev, k)) - 3.1669 + 1));
    const near = win.slice(Math.max(0, k + 2 - size), k + 2), mean = near.reduce((s, x) => s + x, 0) / near.length;
    const swing = Math.max(0.5, Math.min(12, Math.sqrt(near.reduce((s, x) => s + (x - mean) ** 2, 0) / near.length)));
    sum += a * swing; weights += swing; inverse += 1 / Math.max(1, a); n++;
  });
  const slipped = moves.some((m, k) => m.color === color && lossAt(moves, ev, k) >= 2);
  return n ? Math.min(slipped ? 99 : 100, Math.round((sum / weights + n / inverse) / 2)) : null; // 100% is only for perfect
}
