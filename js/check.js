// Checks a whole game: a quick look at every position, then a longer one at each move we're about to call bad
// or brilliant. The review screen uses it (app.js), and so does the background, right after a game (offscreen.js).
import { Chess } from "../lib/chess.js";
import { rating, rateGame, lossAt, isSacrifice } from "./rate.js";
import { findOpening } from "./book.js";

export const FOUND = 3; // goes up when games need checking again, because we look for more than we used to

// the board before game move j, with the whole game behind it so repeated positions count
export function boardAt(moves, j) {
  const c = new Chess(moves[0].before, { skipValidation: true });
  moves.slice(0, j).forEach((m) => c.move({ from: m.from, to: m.to, promotion: m.promotion }));
  return c;
}

// ask(fen, opts): one search. No answer means stop, and then this gives null too.
// tell(part, k, e): how far we are, 0 to 1. On the first look also which position, and what was found there.
export async function checkGame(moves, color, ask, tell = () => {}) {
  const ev = [], n = moves.length, opening = findOpening(moves);
  // the two best moves in the position before move k: the second one tells us if there was only one good move
  const look = async (k, how) => {
    const x = k < n ? new Chess(moves[k].before, { skipValidation: true }) : boardAt(moves, n);
    if (x.isCheckmate()) return { mate: x.turn() === "w" ? -1 : 1, cp: 0 };
    if (x.isGameOver()) return { cp: 0, mate: null };
    const r = await ask(x.fen(), { multipv: 2, keep: true, ...how });
    if (!r) return null;
    const [a, b] = r.lines, pv = a?.pv.slice(0, 10) || [];
    return { cp: a?.cp ?? 0, mate: a?.mate ?? null, best: pv[0] || r.bestmove, pv, ...(b && { second: { cp: b.cp ?? 0, mate: b.mate ?? null } }) };
  };
  for (let k = 0; k <= n; k++) {
    const e = await look(k, { depth: 13, movetime: 400 });
    if (!e) return null;
    ev.push(e);
    tell((0.75 * (k + 1)) / (n + 1), k, e);
  }
  // look harder at everything we're about to call bad or brilliant before saying so
  const { count, name } = await opening, first = rateGame(moves, ev, count), again = new Set();
  first.cls.forEach((c, k) => {
    // a quick look often misjudges a sacrifice, so every one that might be good is looked at again
    if (["brilliant", "great"].includes(c) || (lossAt(moves, ev, k) < 10 && isSacrifice(moves[k], true)) || (lossAt(moves, ev, k) >= (moves[k].color === color ? 5 : 8) && c !== "book")) again.add(k).add(k + 1);
  });
  let done = 0;
  for (const k of again) {
    const e = await look(k, { depth: 18, movetime: k < n && moves[k].color === color ? 1000 : 700 });
    if (!e) return null;
    ev[k] = e;
    tell(0.75 + (0.25 * ++done) / again.size);
  }
  const { cls, acc } = rateGame(moves, ev, count);
  return { v: FOUND, ev, miss: cls.flatMap((c, k) => (moves[k].color === color && rating(c).bad ? [k] : [])), cls, acc, opening: name };
}
