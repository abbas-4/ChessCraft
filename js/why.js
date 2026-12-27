// Says in plain words what a move did, and what would have been better.
// Every reason is checked on the board or by playing the engine's own line. If
// nothing concrete turns up, it only says how the game changed.
import { Chess } from "../lib/chess.js";
import { NAMES, moveWords, shortWords, low } from "./words.js";
import { VALUE, netGain, loose, turned } from "./tactics.js";
import { winPercent } from "./engine.js";

const at = (fen) => new Chess(fen, { skipValidation: true });
const flip = (c) => (c === "w" ? "b" : "w");
const worth = (t) => (t === "k" ? 100 : VALUE[t]);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const list = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.at(-1) : a[0]);
const castled = (m) => m.san.startsWith("O-O");
// "knight to c7", as something a side "can" do: "play knight to c7", "take your rook with a knight"
const doing = (m) => (castled(m) ? "castling" : low(moveWords(m)));

// Plays a line of engine moves, up to n of them.
function play(fen, pv, n = 9) {
  const c = at(fen), out = [];
  for (const u of (pv || []).slice(0, n)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); } catch { break; }
  }
  return out;
}
// What `color` has won by the end of a line, counted where nothing is left hanging mid-trade.
function winnings(moves, color) {
  let sum = 0, best = 0;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i], v = (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0);
    sum += m.color === color ? v : -v;
    const next = moves[i + 1];
    if (next ? next.captured || next.promotion || m.san.includes("+") : false) continue;
    const back = m.captured && !next ? netGain(m.after, m.to) : 0;
    best = sum - (m.color === color ? back : -back);
  }
  return best;
}
// moves: the line in which `color` wins it
const prize = (n, moves, color) => (n >= 5 ? "a lot of material" : n >= 3 ? (moves.some((m) => m.color === color && m.captured && m.captured !== "p") ? "a piece" : "material") : n === 2 ? "more than they lose" : "a pawn");
const soon = (mate) => (Math.abs(mate) === 1 ? "on the next move" : `in ${Math.abs(mate)} moves`);
// Can the piece that just took on sq be taken back? If so, nothing was "free", even when it was a good deal.
const retaken = (fen, sq) => at(fen).moves({ verbose: true }).some((m) => m.to === sq);

const between = (a, b) => { // the squares between two squares on one line, or null
  const dx = b.charCodeAt(0) - a.charCodeAt(0), dy = b[1] - a[1];
  if (dx && dy && Math.abs(dx) !== Math.abs(dy)) return null;
  const n = Math.max(Math.abs(dx), Math.abs(dy)), out = [];
  for (let i = 1; i < n; i++) out.push(String.fromCharCode(a.charCodeAt(0) + (dx / n) * i) + (+a[1] + (dy / n) * i));
  return out;
};
const pieces = (c, color) => c.board().flat().filter((p) => p && p.color === color);
const kingOf = (c, color) => pieces(c, color).find((p) => p.type === "k")?.square;

// The squares the piece on sq could take on if it were its turn. A pinned piece attacks nothing.
const reach = (fen, sq, color) => new Set(turned(fen, color).moves({ square: sq, verbose: true }).map((m) => m.to));

// The pieces a piece on sq attacks that matter: the king, something bigger, or something free.
function hits(fen, sq) {
  const c = at(fen), me = c.get(sq);
  if (!me) return [];
  const can = reach(fen, sq, me.color);
  return pieces(c, flip(me.color)).filter((p) => p.type !== "p" && (p.type === "k" ? c.attackers(p.square, me.color).includes(sq) : can.has(p.square))
    && (p.type === "k" || (me.type !== "k" && VALUE[p.type] > VALUE[me.type]) || netGain(fen, p.square) > 0)).sort((a, b) => worth(b.type) - worth(a.type));
}

/* what a good move does, most important first: "takes a knight for free" */
function does(before, m, e, { own, their, last }) {
  const out = [], foe = flip(m.color), after = m.after, c = at(after);
  const mine = own === "your" ? "your" : "their", other = their;
  const say = (s) => out.push(s);
  if (e?.mate && (e.mate > 0) === (m.color === "w")) say(`${Math.abs(e.mate) === 1 ? "sets up" : "leads to"} checkmate ${soon(e.mate)}`);
  if (castled(m)) { say("tucks the king away safely"); say("brings a rook into the game"); }
  const risk = netGain(after, m.to);
  if (m.promotion) say(`makes a new ${NAMES[m.promotion]}`);
  if (m.captured) {
    const v = VALUE[m.captured], what = `${other} ${NAMES[m.captured]}`;
    if (last?.captured && last.to === m.to) say(`takes back on ${m.to}`);
    else if (!risk && !retaken(after, m.to)) say(`wins ${what} for free`);
    else if (v - risk > 0) say(`takes ${what} and comes out ahead`);
    else if (v === VALUE[m.piece]) say(`trades ${"bn".includes(m.piece) ? "pieces" : NAMES[m.piece] + "s"}`);
  }
  const free = !risk && after.split(" ")[3] === "-"; // a pawn that moved two squares can be taken in passing
  if (free) {
    const h = hits(after, m.to);
    if (h.length > 1) say(`attacks ${list(h.slice(0, 2).map((p) => `${other} ${NAMES[p.type]}`))} at the same time`);
    else if (c.inCheck()) say("gives check");
  }
  const was = loose(before, m.color), now = loose(after, m.color);
  if (was.some((x) => x.sq === m.from) && free && !m.captured && m.piece !== "p") say(`moves ${mine} ${NAMES[m.piece]} out of danger`);
  const saved = was.find((x) => x.sq !== m.from && at(after).get(x.sq) && !now.some((y) => y.sq === x.sq));
  if (saved && !c.inCheck()) say(`keeps ${mine} ${NAMES[saved.piece]} on ${saved.sq} safe`);
  if (free && !out.some((s) => s.startsWith("attacks"))) {
    const old = new Set(loose(before, foe).map((x) => x.sq)), can = reach(after, m.to, m.color);
    const t = loose(after, foe).find((x) => !old.has(x.sq) && can.has(x.sq));
    if (t) say(`attacks ${other} ${NAMES[t.piece]} on ${t.sq}`);
  }
  const home = m.color === "w" ? "1" : "8";
  if ("nb".includes(m.piece) && m.from[1] === home && m.to[1] !== home && !m.captured) say(`gets a ${NAMES[m.piece]} into the game`);
  if (m.piece === "p" && "de".includes(m.to[0]) && "45".includes(m.to[1]) && !m.captured) say("takes space in the middle");
  if (m.piece === "r" && !m.captured && !["w", "b"].some((x) => pieces(c, x).some((p) => p.type === "p" && p.square[0] === m.to[0]))
    && pieces(at(before), m.color).some((p) => p.type === "p" && p.square[0] === m.from[0])) say("puts the rook on an open column");
  if (m.piece === "p" && !m.captured && !m.promotion) {
    const up = m.color === "w" ? 1 : -1, f = m.to.charCodeAt(0);
    const passed = !pieces(c, foe).some((p) => p.type === "p" && Math.abs(p.square.charCodeAt(0) - f) < 2 && (p.square[1] - m.to[1]) * up > 0);
    const left = m.color === "w" ? 8 - m.to[1] : m.to[1] - 1;
    if (passed && left <= 4) say("moves the pawn closer to becoming a queen");
  }
  return out;
}

// how the game looks for one side: 0 losing, 1 behind, 2 even, 3 ahead, 4 winning
const band = (w) => (w < 22 ? 0 : w < 41 ? 1 : w <= 59 ? 2 : w <= 78 ? 3 : 4);

export function explain({ before, move: m, cls, best, e0 = {}, e1 = {}, me = true, last = null }) {
  const You = me ? "You" : "They", you = me ? "you" : "they", your = me ? "your" : "their", yourself = me ? "you" : "them";
  const They = me ? "They" : "You", they = me ? "they" : "you", their = me ? "their" : "your", were = `${You} were`;
  const color = m.color, foe = flip(color), after = m.after, words = { own: your, their, last };
  const win = (e) => { const w = winPercent(e.cp ?? 0, e.mate); return color === "w" ? w : 100 - w; };
  const forMe = (e) => !!e.mate && (e.mate > 0) === (color === "w"), forThem = (e) => !!e.mate && !forMe(e);
  const w0 = win(e0), w1 = win(e1), b0 = band(w0), b1 = band(w1);
  const wrong = ["inaccuracy", "mistake", "miss", "blunder"].includes(cls);
  const name = NAMES[m.piece];

  /* ---------------------------------------------------------------- good moves */
  if (!wrong) {
    if (m.san.endsWith("#")) return { why: `Checkmate! ${You} won the game.`, better: "" };
    const facts = does(before, m, e1, words);
    let why = "";
    if (forThem(e1) && cls !== "forced") why = forThem(e0) || cls === "best" ? `${They} can force checkmate now, and no move here stops it.` : `Careful: this lets ${they === "they" ? "them" : "you"} force checkmate ${soon(e1.mate)}.`;
    else if (cls === "forced") why = `It was the only move ${you} could make.`;
    else if (cls === "brilliant") why = gift();
    else if (cls === "book") why = facts.length ? `A well-known opening move. It ${facts[0].replace(/^(?:wins|takes) (.*) (?:for free|and comes out ahead)$/, "takes $1")}.` : "A well-known opening move that lots of players use.";
    if (!why) {
      const two = facts.slice(0, 2);
      if (two.length > 1 && (two[0].includes(" and ") || two[1].includes(" and "))) two.pop();
      why = two.length ? `It ${two.join(" and ")}.` : plain();
      const gap = e0.cp2 === undefined && e0.mate2 === undefined ? null : w0 - win({ cp: e0.cp2, mate: e0.mate2 });
      if (cls === "great" && gap >= 10) why = `${two.length ? `It ${two[0]}. ` : ""}Nothing else was nearly as good.`;
    }
    let better = "";
    if ((cls === "excellent" || cls === "good") && best && best.lan !== m.lan && w0 - w1 >= 2) better = instead(false);
    return { why, better };
  }

  /* ---------------------------------------------------------------- moves that went wrong */
  const line = play(after, e1.pv), reply = line[0], lost = winnings(line, foe) - (m.captured ? VALUE[m.captured] : 0) - (m.promotion ? VALUE[m.promotion] - 1 : 0);
  const good = best ? play(before, e0.pv?.[0] === best.lan ? e0.pv : [best.lan]) : [];
  let tip = "";
  const missed = () => {
    if (forMe(e0) && !forMe(e1)) {
      tip = "When their king is in trouble, look at every check.";
      if (Math.abs(e0.mate) === 1) return `${You} had checkmate right here and missed it.`;
      return `${You} could force checkmate ${soon(e0.mate)}, and ${at(after).isStalemate() ? "this is stalemate, so it’s a draw" : "this lets the king get away"}.`;
    }
    if (!best) return "";
    const g = best.captured ? netGain(before, best.to) : 0;
    const got = winnings(good, color);
    if (g >= 1 && got >= 1 && best.to !== m.to && (g > 1 || got - Math.max(0, -lost) >= 1)) {
      const n = `${their} ${NAMES[best.captured]} on ${best.to}`;
      tip = "Look for free pieces before every move.";
      return g >= VALUE[best.captured] && !retaken(best.after, best.to) ? `${cap(n)} was free to take, and ${you} left it there.` : `${You} could take ${n} and come out ahead, but didn’t.`;
    }
    if (!best.captured || !g) {
      const f = hits(best.after, best.to), hit = good[2];
      if (f.length > 1 && hit?.from === best.to && hit.captured && f.some((p) => p.square === hit.to) && got >= 2) {
        tip = "Look for moves that attack two things at once.";
        return `${You} missed a move that attacks ${list(f.slice(0, 2).map((p) => `${their} ${NAMES[p.type]}`))} at the same time.`;
      }
    }
    if (got >= 3 && got + lost >= 2 && b0 >= 3) return `${You} could win ${prize(got, good, color)} here, and this lets the chance go.`;
    return "";
  };
  const punished = () => {
    if (forThem(e1) && !forThem(e0)) {
      tip = "Check that your king is safe before you move.";
      return reply?.san.endsWith("#") ? `Now ${they} can checkmate ${yourself} right away with ${doing(reply)}.` : `This lets ${they === "they" ? "them" : "you"} force checkmate ${soon(e1.mate)}.`;
    }
    if (!reply) return "";
    const them = they === "they" ? "them" : "you";
    const after2 = line[2], twice = after2?.captured && after2.from === reply.to ? hits(reply.after, reply.to) : [];
    const fork = twice.length > 1 && twice.some((p) => p.square === after2.to) && VALUE[after2.captured] > VALUE[reply.captured || "p"];
    // something can be taken straight away
    if (reply.captured && lost >= 1 && !fork) {
      const sq = reply.to, x = reply.captured, thing = `${your} ${NAMES[x]}`, g = netGain(after, sq);
      const all = g >= VALUE[x] && !retaken(reply.after, sq); // nothing to take back with
      if (g > 0 && sq === m.to) {
        const tookBack = m.captured ? VALUE[m.captured] : 0;
        if (g - tookBack >= 1) {
          tip = "Before you let go of a piece, check what can take it.";
          if (m.captured) return `${You} took a ${NAMES[m.captured]}, but ${they} can take ${thing} back, and that’s worth more.`;
          return all ? `${You} put ${thing} on ${sq}, where ${they} can take it for free.` : `${You} put ${thing} on ${sq}, where ${they} can take it with a ${NAMES[reply.piece]}.`;
        }
      } else if (g > 0) {
        const old = loose(before, color).find((p) => p.sq === sq), here = at(before).get(sq);
        tip = "Before you move, check what they can take.";
        if (old && old.gain >= g) return `${cap(thing)} on ${sq} was in danger, and this move doesn’t save it.`;
        if (here && at(before).attackers(sq, color).includes(m.from) && !at(after).attackers(sq, color).includes(m.to)) {
          tip = "Before you move a piece, check what it’s guarding.";
          return `${cap(your)} ${name} was guarding the ${NAMES[x]} on ${sq}. Now ${they} can take it.`;
        }
        const guards = at(after).attackers(sq, color).length;
        if (all && !guards) return `It leaves ${thing} on ${sq} with nobody guarding it. ${They} can just take it.`;
        if (between(reply.from, sq)?.includes(m.from)) return `Moving ${your} ${name} opens the way for ${their} ${NAMES[reply.piece]} to take ${thing} on ${sq}.`;
        return `Now ${they} can take ${thing} on ${sq} and come out ahead.`;
      }
    }
    // a quiet move or a check first, then something falls
    const hit = line[2];
    if (hit?.captured && lost >= (VALUE[hit.captured] > 1 ? 2 : 1)) {
      const c = at(reply.after), prey = `${your} ${NAMES[hit.captured]}`, there = c.get(hit.to)?.color === color && c.get(hit.to).type === hit.captured;
      const f = twice, go = `${they} can play ${doing(reply)}`;
      if (fork) {
        tip = reply.piece === "n" ? "Watch where their knights can jump." : "Look out for moves that attack two things.";
        const both = [f.find((p) => p.square === hit.to), f.find((p) => p.square !== hit.to)].sort((a, b) => worth(b.type) - worth(a.type));
        return `Now ${go} and attack ${list(both.map((p) => (both[0].type === both[1].type ? `${your} ${NAMES[p.type]} on ${p.square}` : `${your} ${NAMES[p.type]}`)))} at the same time.`;
      }
      if (there && hit.from !== reply.to && between(hit.from, hit.to)?.includes(reply.from)) {
        tip = "Look at what’s hiding behind their pieces.";
        return `${cap(their)} ${NAMES[reply.piece]} can move out of the way, and then ${their} ${NAMES[hit.piece]} attacks ${prey}.`;
      }
      if (there && hit.captured !== "p" && c.attackers(hit.to, foe).includes(reply.to)) {
        const k = kingOf(c, color), path = k && "brq".includes(reply.piece) ? between(reply.to, k) : null;
        const stuck = path?.includes(hit.to) && path.every((s) => s === hit.to || !c.get(s));
        if (stuck && !at(m.after).attackers(k, foe).length) return `Now ${they} can pin ${prey} to ${your} king with ${doing(reply)}, and then win it.`;
        const ways = c.inCheck() ? null : c.moves({ square: hit.to, verbose: true });
        if (ways && ways.every((w) => netGain(w.after, w.to) > (w.captured ? VALUE[w.captured] : 0)))
          return `${cap(prey)} on ${hit.to} gets trapped. ${They} can attack it with ${doing(reply)} and it has nowhere safe to go.`;
        if (!reply.san.includes("+")) return `Now ${they} can attack ${prey} with ${doing(reply)} and win it.`;
      }
    }
    if (lost >= 1 && line.length > 1) {
      if (lost >= 2) tip = "Before you move, think about their best answer.";
      const what = lost === 2 ? "come out ahead in the trades" : `win ${prize(lost, line, foe)}`;
      return `Now ${they} can ${what}, starting with ${doing(reply)}.`;
    }
    return "";
  };
  let why = cls === "miss" ? missed() || punished() : (forMe(e0) && missed()) || punished() || missed();
  if (!why && reply && !reply.captured) { // chased away
    const c = at(reply.after);
    if (m.piece !== "p" && m.piece !== "k" && VALUE[reply.piece] < VALUE[m.piece] && reply.piece !== "k" && line[1]?.from === m.to && c.attackers(m.to, foe).includes(reply.to)) {
      why = `${They} can chase ${your} ${name} away with ${doing(reply)}, so ${you} lose time.`;
    }
  }
  if (!why && m.piece === "k" && !castled(m) && (best?.piece !== "k" || castled(best)) && /[KQ]/i.test((before.split(" ")[2].match(color === "w" ? /[KQ]/ : /[kq]/) || [""])[0])) {
    why = `Moving the king means ${you} can’t castle anymore, so it’s harder to keep safe.`;
  }
  if (!why && best && castled(best) && !castled(m)) why = "It was a good time to castle, and the king is still in the middle.";
  why ||= changed();
  return { why, better: best ? instead(true) : "" };

  /* ---------------------------------------------------------------- pieces of the above */
  function plain() {
    if (b1 === 4) return `${You}’re still winning after this.`;
    if (b1 === 3) return `It keeps ${yourself} ahead.`;
    if (b1 === 2) return "It keeps the game even.";
    return cls === "best" || cls === "great" ? `It’s the best move here, even though ${they}’re ahead.` : `It doesn’t change much. ${They}’re still ahead.`;
  }
  function changed() {
    if (cls === "miss" && b1 >= b0) return `${They} slipped up, and this lets ${their} mistake go.`;
    if (b1 < b0) {
      if (b0 === 4) return b1 === 3 ? `${You} were winning, and now ${you}’re only a bit ahead.` : b1 === 2 ? `${You} were winning, and now the game is about even.` : `${You} were winning, and now ${they}’re ahead.`;
      if (b0 === 3) return b1 === 2 ? `${You} were ahead, and this gives the lead away.` : `${You} were ahead, and now ${they} are.`;
      if (b0 === 2) return b1 === 1 ? `The game was even, and now ${they}’re a bit ahead.` : `The game was even, and now ${they}’re winning.`;
      return `${You} were behind already, and now ${they}’re winning.`;
    }
    if (b1 >= 3) return `${You}’re still ahead, but this gives some of the lead back.`;
    if (b1 === 2) return `The game is still close, but this makes it a bit easier for ${they === "they" ? "them" : "you"}.`;
    return `${You} were already behind, and this makes it harder.`;
  }
  // the piece given away by a brilliant move, and why that works
  function gift() {
    const given = loose(after, color).filter((p) => p.piece !== "p").sort((a, b) => (b.sq === m.to) - (a.sq === m.to))[0];
    if (!given) return "";
    const g = `${You} gave up ${your} ${NAMES[given.piece]} on purpose`, l = play(after, e1.pv, 10);
    if (forMe(e1)) return `${g}, and it leads to checkmate ${soon(e1.mate)}.`;
    const took = l[0]?.captured && l[0].to === given.sq;
    const net = winnings(l, color) + (m.captured ? VALUE[m.captured] : 0);
    if (took && net >= 1) return `${g}. If ${they} take it, ${you} win back even more.`;
    if (!took && l[0]) {
      // what happens if they do take it? Only say it when the board proves it.
      const c = at(after);
      const takes = c.attackers(given.sq, foe).map((s) => { try { const x = c.move({ from: s, to: given.sq, promotion: "q" }); c.undo(); return x; } catch { return null; } }).filter(Boolean);
      if (takes.length && takes.every((x) => at(x.after).moves().some((s) => s.endsWith("#")))) return `${g}. If ${they} take it, it’s checkmate.`;
      return `${g}, and ${they}’re better off not taking it.`;
    }
    return `${g}, and ${b1 >= 3 ? `${you}’re ahead because of it` : "it works"}.`;
  }
  function instead(tips) {
    const mv = castled(best) ? (castled(m) ? "Castling on the other side" : "Castling") : best.promotion ? `Making a new ${NAMES[best.promotion]} on ${best.to}` : shortWords(best, moveWords(best) === moveWords(m));
    if (best.san.endsWith("#")) return `${mv} was checkmate.`;
    const f = does(before, best, e0, { ...words, last });
    if (forThem(e1) && !forThem(e0)) f.unshift("avoids the checkmate");
    const two = f.slice(0, 2);
    if (two.length > 1 && (two.join().includes(" and ") || two.join().length > 74)) two.pop();
    let s = `${mv} was ${cls === "excellent" || cls === "good" ? "a bit " : ""}better.${two.length ? ` It ${two.join(" and ")}.` : ""}`;
    if (tips && me && tip && s.length + tip.length < 150) s += " " + tip;
    return s;
  }
}
