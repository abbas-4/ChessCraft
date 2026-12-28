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

// what's on the shield, same signs as chess.com: text, or a little drawing of our own. Its colours are in rate.css
const SIGNS = { brilliant: "!!", great: "!", inaccuracy: "?!", mistake: "?", blunder: "??" };
const DRAWN = {
  best: '<path d="M12 4.800l2 4.200 4.600.600-3.400 3.200.9 4.600-4.100-2.300-4.100 2.300.9-4.600-3.400-3.200 4.600-.600z"/>', // a star
  excellent: '<path d="M6.200 10.800h2.300v6.200H6.200zM9.500 10.800l2.400-5.600c1.300 0 2.100.9 1.900 2.100l-.4 2.300h3.200c1.100 0 1.900 1 1.600 2.100l-.9 3.800c-.2.900-1 1.500-1.900 1.500H9.500z"/>', // thumbs up
  good: '<path class="ln" d="M7.200 12l3.300 3.300 6.300-6.800"/>', // a tick
  book: '<path d="M11.400 7.900C10 6.800 7.900 6.400 5.800 6.600v8.900c2.100-.2 4.200.2 5.600 1.400zM12.600 7.900c1.400-1.100 3.500-1.500 5.600-1.300v8.900c-2.100-.2-4.200.2-5.600 1.400z"/>', // an open book
  forced: '<path class="ln" d="M6.800 11.800h9.600M12.600 7.800l4 4-4 4"/>', // an arrow
  miss: '<path class="ln" d="M8.300 8.100l7.400 7.400M15.700 8.100l-7.400 7.400"/>', // a cross
};
export const badge = (id) => shield(SIGNS[id] ? `<text x="12" y="17" text-anchor="middle">${SIGNS[id]}</text>` : DRAWN[id], BY[id].name, "r-" + id);
export const TICK = shield(DRAWN.good, "Correct", "yes"), CROSS = shield(DRAWN.miss, "Incorrect", "no"); // for puzzles
export function shield(inside, name, cls) {
  return `<svg class="rate ${cls}" viewBox="0 0 24 24" role="img" aria-label="${name}"><path d="M12 .800L21.500 3.500V12C21.500 17.800 17.500 21.500 12 23.400C6.500 21.500 2.500 17.800 2.500 12V3.500Z"/>${inside}</svg>`;
}

export const winFor = (c, e) => { const w = winPercent(e.cp ?? 0, e.mate); return c === "w" ? w : 100 - w; };
// how much was given away by move k
export function lossAt(moves, ev, k) {
  const m = moves[k];
  return m.lan === ev[k].best ? 0 : Math.max(0, winFor(m.color, ev[k]) - winFor(m.color, ev[k + 1]));
}

// Did this move leave a piece to be taken, on purpose? A knight or more, and more than it won (a rook for a knight counts).
// only: every other move was much worse. Then leaving a piece that was already in danger is on purpose too.
export function isSacrifice(m, only = false) {
  if (m.promotion || m.san.includes("#")) return false; // a pawn that became a queen and got taken only cost a pawn
  const got = VALUE[m.captured] || 0;
  const left = loose(m.after, m.color).filter((x) => x.piece !== "p" && x.gain >= 2);
  if (!left.length || left[0].gain - got < 1) return false;
  // a piece that was being lost anyway isn't a sacrifice
  const x = left[0], moved = x.sq === m.to;
  return only || netGain(m.before, moved ? m.from : x.sq) < x.gain - 1;
}

// The score for one side, in hundredths of a pawn. Far ahead, every move wins about 98% of the time,
// so only this can still tell a good move from a sloppy one.
const scoreFor = (c, e) => (c === "w" ? 1 : -1) * (e.mate ? Math.sign(e.mate) * 1e4 : e.cp ?? 0);
// Winning so easily that nothing is brilliant any more. chess.com gives !! at +10 to +13, and doesn't publish its limit.
const EASY_WIN = 1500;

function rate(moves, ev, k, book) {
  const m = moves[k], e = ev[k], last = moves[k - 1];
  const now = winFor(m.color, e), then = winFor(m.color, ev[k + 1]), loss = lossAt(moves, ev, k);
  if (k < book && loss < 10 && !m.san.includes("#")) return "book";
  const legal = new Chess(m.before, { skipValidation: true }).moves().length;
  if (legal === 1) return "forced";
  const next = e.second ? winFor(m.color, e.second) : null; // how good the second best move is
  // chess.com's rule: a good piece sacrifice, (nearly) the best move, not in a bad position after it, and not winning easily without it
  const nearBest = m.lan === e.best || (loss < 2 && scoreFor(m.color, e) - scoreFor(m.color, ev[k + 1]) <= 100);
  if (nearBest && then >= 45 && (next === null || scoreFor(m.color, e.second) < EASY_WIN) && isSacrifice(m, next !== null && now - next >= 10)) return "brilliant";
  if (m.lan === e.best) {
    const easy = m.captured && (last?.to === m.to || netGain(m.before, m.to) >= 2); // taking back, or just winning a piece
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
