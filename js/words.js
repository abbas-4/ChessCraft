// Turns moves and engine scores into plain words.
export const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const low = (s) => s[0].toLowerCase() + s.slice(1);
export const side = (c) => (c === "w" ? "White" : "Black");

// m is a verbose chess.js move
export function moveWords(m) {
  if (m.san.startsWith("O-O")) return "Castle";
  const who = cap(NAMES[m.piece]);
  let s = m.captured ? `${who} takes ${NAMES[m.captured]}` : `${who} to ${m.to}`;
  if (m.promotion) s += `, new ${NAMES[m.promotion]}`;
  return s;
}

// cp and mate are from White's side
export function scoreWords(cp, mate, turn) {
  if (mate !== null && mate !== undefined && mate !== 0) {
    const winner = mate > 0 ? "w" : "b";
    const n = Math.abs(mate);
    return winner === turn ? `Checkmate in ${n}` : `${side(winner)} is about to win`;
  }
  const a = Math.abs(cp ?? 0), who = side((cp ?? 0) > 0 ? "w" : "b");
  if (a < 60) return "Even game";
  if (a < 150) return `${who} is a bit ahead`;
  if (a < 400) return `${who} is ahead`;
  return `${who} is winning`;
}
