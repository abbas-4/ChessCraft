// Small facts about a position: what can be taken for free, and what a trade is worth.
import { Chess } from "../lib/chess.js";

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

let tries = 0; // keeps a silly position with ten queens a side from taking forever
// The side to move starts taking on sq, cheapest piece first; either side may stop.
function trade(c, sq) {
  const target = c.get(sq);
  if (!target) return 0;
  const by = c.attackers(sq, c.turn()).map((s) => ({ s, v: c.get(s).type === "k" ? 99 : VALUE[c.get(s).type] })).sort((a, b) => a.v - b.v);
  let best = 0, tried = 0;
  for (const { s, v } of by) {
    if (tried && (v > tried || --tries < 0)) break; // between equal pieces it can matter which one goes first
    let m;
    try { m = c.move({ from: s, to: sq, promotion: "q" }); } catch { continue; } // pinned, or the king would be in check
    const won = VALUE[target.type] + (m.promotion ? 8 : 0) - trade(c, sq);
    c.undo();
    tried = v; best = Math.max(best, won);
  }
  return best;
}
export const turned = (fen, color) => {
  const [map, turn, castle] = fen.split(" ");
  return new Chess(turn === color ? fen : `${map} ${color} ${castle} - 0 1`, { skipValidation: true });
};

// What the other side wins by taking the piece on sq, in pawns. 0 if it isn't worth it.
export function netGain(fen, sq) {
  const p = new Chess(fen, { skipValidation: true }).get(sq);
  tries = 2000;
  return p ? trade(turned(fen, p.color === "w" ? "b" : "w"), sq) : 0;
}

// Every piece of this color that can be taken at a profit, most costly first.
export function loose(fen, color) {
  const c = turned(fen, color === "w" ? "b" : "w"), out = [];
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === "k" || !c.isAttacked(p.square, c.turn())) continue;
    tries = 2000;
    const gain = trade(c, p.square);
    if (gain > 0) out.push({ sq: p.square, piece: p.type, gain });
  }
  return out.sort((a, b) => b.gain - a.gain);
}
