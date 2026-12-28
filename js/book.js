// Known openings: which positions are "book", and what the opening is called.
// assets/openings.txt is built from lichess-org/chess-openings (public domain, CC0):
// one opening per line, its name and then a short code for each position on the way there.
export function hash(fen) { // only the pieces and whose turn it is, so any move order counts
  const s = fen.split(" ", 2).join(" ");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

let loading = null;
const load = () => (loading ||= fetch("assets/openings.txt").then((r) => r.text()).then((t) => {
  const all = new Map();
  for (const l of t.split(/\r?\n/)) { const [name, codes] = l.split("\t"); for (const c of codes.split(" ")) all.set(c, name); }
  return all;
}).catch(() => { loading = null; return new Map(); }));

// moves: verbose chess.js moves. -> { count: how many moves from the start are book, name }
export async function findOpening(moves) {
  const all = await load();
  let count = 0, name = "";
  for (const m of moves) {
    const n = all.get(hash(m.after));
    if (n === undefined) break;
    count++; name = n || name;
  }
  return { count, name };
}
