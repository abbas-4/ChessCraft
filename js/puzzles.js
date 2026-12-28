// Puzzles from real games. assets/puzzles.txt is a small part of the Lichess puzzle database (public domain, CC0),
// easiest first, one per line: trick,id,rating,position,moves,piece. The first move is the other side's, the second is yours.
// piece: the one a fork wins, or the one that gets pinned. A mistake from your own games is written the same way.

// go and won: two lines in big letters, then what the pawn says. x is that piece's name
export const TRICKS = {
  mate: { name: "Checkmate in 1", note: "End the game now", pic: "wr", go: ["Mate", "in 1.", () => "One move and it’s over. Can you find it?"], won: ["Check", "mate!", () => "Checkmate! Nice one."] },
  fork: { name: "Fork", note: "Attack two at once", pic: "wn", go: ["Fork", "them.", () => "Hit two pieces at once. Can you find it?"], won: ["Good", "fork.", (x) => `The ${x} is yours next.`] },
  pin: { name: "Pin", note: "Freeze a piece", pic: "wb", go: ["Pin", "it.", (x) => `Freeze that ${x} where it stands.`], won: ["Nice", "pin.", () => "If it moves, the king is in check."] },
  trap: { name: "Trap the queen", note: "Leave her no way out", pic: "wq", go: ["Trap the", "queen.", () => "Leave her no way out."], won: ["Got", "her.", () => "She can’t get away now."] },
  yours: { name: "From your games", note: "Moves you missed", go: ["Your", "game.", () => "You had something better here. Find it."], won: ["Got", "it."] },
  clock: { name: "Beat the clock", note: "3 lives. Go fast." },
};
export function parse(line) {
  const [trick, , rating, fen, moves, piece] = line.split(",");
  return { trick, rating: +rating, fen, moves: moves.split(" "), piece, color: fen.split(" ")[1] === "w" ? "b" : "w" };
}
export const split = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

let loading = null;
export const allPuzzles = () => (loading ||= fetch("assets/puzzles.txt").then((r) => r.text()).then((t) => t.trim().split(/\r?\n/)).catch((e) => { loading = null; throw e; }));

// Beat the clock gets harder as you go. seen: the ones this run already had
export function clockPuzzle(all, solved, seen) {
  const level = Math.min(1800, 700 + 40 * solved), near = all.filter((l) => Math.abs(parse(l).rating - level) < 150 && !seen.has(l));
  return near[Math.floor(Math.random() * near.length)];
}

// Was that the answer? m: the chess.js move that was just made on c. Any checkmate counts, there can be more than one.
export const isRight = (m, c, want) => m.lan === want || c.isCheckmate();

// The mistakes in a checked game, as puzzles: the position before the move that led there, that move, and what was better.
export const fromGame = (moves, ev, miss) => miss.filter((k) => k && ev[k].best && ev[k].best !== moves[k].lan).map((k) => `yours,,,${moves[k - 1].before},${moves[k - 1].lan} ${ev[k].best},`);
