// Puzzles from real games. assets/puzzles.txt is a small part of the Lichess puzzle database (public domain, CC0),
// easiest first, one per line: trick,id,rating,position,moves,piece. The first move is the other side's, the second is yours, and so on.
// piece: the one a fork wins. An opening (lines.js) is written the same way: its name is the id, and piece is your side. A mistake from your own games is written the same way.

// go and won: two lines in big letters, then what the pawn says. x is that piece's name
export const TRICKS = {
  mate: { name: "Checkmate in 1", note: "End the game now", pic: "wr", go: ["Mate", "in 1.", () => "One move and it’s over. Can you find it?"], won: ["Check", "mate!", () => "Checkmate! Nice one."] },
  fork: { name: "Fork", note: "Attack two at once", pic: "wn", go: ["Fork", "them.", () => "Hit two pieces at once. Can you find it?"], won: ["Good", "fork.", (x) => `The ${x} is yours next.`] },
  open: { name: "Openings", note: "Learn the first moves", pic: "wp", go: ["Your", "move.", () => "What comes next?"], won: ["Nailed", "it.", () => "That’s the whole line."] },
  trap: { name: "Trap the queen", note: "Leave her no way out", pic: "wq", go: ["Trap the", "queen.", () => "Leave her no way out."], then: "Now take her.", won: ["Got", "her.", () => "She had no way out."] },
  yours: { name: "From your games", note: "Moves you missed", go: ["Your", "game.", () => "You had something better here. Find it."], won: ["Got", "it."] },
  clock: { name: "Beat the clock", note: "3 lives. Go fast." },
};
export function parse(line) {
  const [trick, id, rating, fen, moves, piece] = line.split(",");
  return { trick, id, rating: +rating, fen, moves: moves.split(" "), piece, color: trick === "open" ? piece : fen.split(" ")[1] === "w" ? "b" : "w" };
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
// So does any way to take a trapped queen.
export const isRight = (m, c, want, trick) => m.lan === want || c.isCheckmate() || (trick === "trap" && m.captured === "q");

// The mistakes in a checked game, as puzzles: the position before the move that led there, that move, and what was better.
export const fromGame = (moves, ev, miss) => miss.filter((k) => k && ev[k].best && ev[k].best !== moves[k].lan).map((k) => `yours,,,${moves[k - 1].before},${moves[k - 1].lan} ${ev[k].best},`);
