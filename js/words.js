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

// The same, but short enough for a small button. exact: say where it comes from too
export function shortWords(m, exact) {
  if (exact) return `${cap(NAMES[m.piece])} ${m.from} to ${m.to}`;
  if (m.promotion) return `New ${NAMES[m.promotion]} on ${m.to}`;
  return moveWords(m);
}

// How a move compares with the best one. loss: win chance given up, 0-100
export function lossWords(loss) {
  if (loss < 1.5) return "Just as good";
  if (loss < 6) return "A bit worse";
  if (loss < 14) return "Worse";
  return loss < 28 ? "Mistake" : "Big mistake";
}

// How a different move compares with the one that was played. gain: win chance, -100 to 100
export function gainWords(gain) {
  if (gain >= 20) return ["up", "Much better"];
  if (gain >= 4) return ["up", "Better"];
  if (gain > -4) return ["same", "About the same"];
  return gain > -20 ? ["down", "Worse"] : ["down", "Much worse"];
}
