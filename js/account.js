// Your finished games, from chess.com's public list. No login and no password: only a player name is sent.
// Everything that comes back is plain data. Whoever shows it must escape it.
const API = "https://api.chess.com/pub/player/";
const KEY = "sfl.mygames";
const PAGE = 10;       // games to look for each time
const MONTHS = 3;      // stop after this many months, once there is something to show
const MOST_MONTHS = 12; // months with only variants in them: look a bit further back
const KEEP = 40;       // games saved for next time

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";
const HOW = {
  checkmated: "checkmate", resigned: "resigned", timeout: "time", abandoned: "left",
  stalemate: "stalemate", repetition: "repeat", agreed: "agreed", insufficient: "material", timevsinsufficient: "material", "50move": "fifty",
};
const DRAWS = ["stalemate", "repetition", "agreed", "insufficient", "timevsinsufficient", "50move"];
const TAGS = ["Event", "Site", "Date", "White", "Black", "Result", "WhiteElo", "BlackElo", "TimeControl", "Termination"];
const SAN = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?)[+#]?$/;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => String(a ?? "").toLowerCase() === b;

// "Abbas492", "@abbas492" or a pasted profile link -> "Abbas492"
function cleanName(text) {
  let s = String(text ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "").trim();
  const link = s.match(/chess\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:pub\/player|member|players?|stats(?:\/(?:live|daily|overview))?(?:\/(?:rapid|blitz|bullet|daily|chess|chess960))?|games\/archive)\/@?([^/?#\s]+)/i);
  if (link) { s = link[1]; try { s = decodeURIComponent(s); } catch {} }
  s = s.replace(/^@+/, "").trim();
  return /^\.*$/.test(s) ? "" : s; // "." and ".." would point at another address
}

/* ---- asking chess.com, one request at a time ---- */

class Trouble extends Error { constructor(why) { super(why); this.why = why; } }

async function getJson(url, fresh, again = true) {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), 8000), res, text;
  try {
    res = await fetch(url, { signal: stop.signal, credentials: "omit", cache: fresh ? "no-cache" : "default" });
    if (res.ok) {
      // it answered; a busy month is a few MB, so give slow internet time to bring it
      clearTimeout(timer); timer = setTimeout(() => stop.abort(), 25000);
      text = await res.text();
    }
  } catch { throw new Trouble("offline"); } finally { clearTimeout(timer); }
  if (res.status === 404 || res.status === 410) throw new Trouble("nobody");
  if (res.status === 429 && again) {
    const h = res.headers?.get?.("retry-after"), ms = !h ? 2000 : /^\s*\d+\s*$/.test(h) ? h * 1000 : Date.parse(h) - Date.now();
    if (ms > 10000) throw new Trouble("busy"); // too long to keep someone waiting
    await wait(ms > 0 ? ms : 2000);
    return getJson(url, fresh, false);
  }
  if (!res.ok) throw new Trouble("busy");
  try { return JSON.parse(text); } catch { throw new Trouble("busy"); }
}

/* ---- one game ---- */

// Keeps the moves and a few labels. Drops clocks and notes. null if it can't be read
function tidy(raw, setup) {
  const tags = {}, body = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = !body.length && line.match(/^\s*\[(\w+)\s+"(.*)"\s*\]\s*$/);
    if (t) tags[t[1]] = t[2]; else if (line.trim()) body.push(line);
  }
  const fen = String(tags.FEN || setup || "").trim().replace(/["\\\r\n]/g, "");
  const own = fen && fen.split(/\s+/).slice(0, 4).join(" ") !== START;
  const part = own ? fen.split(/\s+/) : [];
  const san = [];
  for (const w of body.join(" ").replace(/\{[^}]*\}/g, " ").replace(/\$\d+/g, " ").split(/\s+/)) {
    const m = w.replace(/^\d+\.+/, "").replace(/[!?]+$/, "");
    if (!m || /^(?:1-0|0-1|1\/2-1\/2|\*)$/.test(m)) continue;
    if (!SAN.test(m)) return null;
    san.push(m);
  }
  const black = part[1] === "b" ? 1 : 0, from = Number(part[5]) || 1;
  const clean = (v) => String(v).replace(/["\\{}\r\n]/g, "").slice(0, 120);
  const head = TAGS.filter((k) => tags[k]).map((k) => `[${k} "${clean(tags[k])}"]`);
  if (own) head.push('[SetUp "1"]', `[FEN "${fen}"]`);
  let out = "";
  san.forEach((m, i) => {
    const at = i + black, n = from + (at >> 1);
    out += at % 2 ? (i ? `${m} ` : `${n}... ${m} `) : `${n}. ${m} `;
  });
  const end = /^(?:1-0|0-1|1\/2-1\/2)$/.test(tags.Result) ? tags.Result : "*";
  return { pgn: `${head.join("\n")}\n\n${out}${end}`, moves: Math.ceil((san.length + black) / 2), end };
}

function readGame(g, who) {
  if (!g || g.rules !== "chess" || typeof g.pgn !== "string") return null;
  const color = same(g.white?.username, who) ? "w" : same(g.black?.username, who) ? "b" : null;
  if (!color) return null;
  const [me, them] = color === "w" ? [g.white, g.black] : [g.black, g.white];
  if (me.result === "aborted" || them.result === "aborted") return null;
  const t = tidy(g.pgn, g.initial_setup);
  if (!t || t.moves < 2) return null;
  let result = me.result === "win" ? "won" : them.result === "win" ? "lost" : DRAWS.includes(me.result) ? "drew" : null;
  if (!result) { // a word we don't know: trust the score written in the game
    if (t.end === "*") return null;
    result = t.end[1] === "/" ? "drew" : (t.end === "1-0") === (color === "w") ? "won" : "lost";
  }
  const word = result === "won" ? them.result : me.result;
  return {
    id: String(g.uuid || g.url || `${g.end_time}-${them.username}`), pgn: t.pgn, color, result,
    how: (Object.hasOwn(HOW, word) && HOW[word]) || (result === "drew" ? "draw" : ""),
    them: String(them.username ?? "").slice(0, 60), theirRating: Number.isFinite(them.rating) ? them.rating : null,
    when: (Number(g.end_time) || 0) * 1000, speed: String(g.time_class ?? ""), moves: t.moves,
  };
}

/* ---- the list ---- */

const players = new Map(); // lower-case name -> { name, keys: ["2026/12", ...] newest first, months: Map, next, first }

async function month(p, who, i) {
  const k = p.keys[i];
  if (p.months.has(k)) return p.months.get(k);
  let d;
  try { d = await getJson(`${API}${encodeURIComponent(who)}/games/${k}`, i === 0); } catch (e) {
    if (e.why !== "nobody") throw e;
    d = null; // the player is real, only this month is missing
  }
  const all = Array.isArray(d?.games) ? d.games : [], list = [];
  for (const g of all) {
    let r = null;
    try { r = readGame(g, who); } catch {}
    if (r) list.push(r);
    const proper = [g?.white?.username, g?.black?.username].find((n) => same(n, who));
    if (proper && (i === 0 || !p.known)) { p.name = proper; p.known = true; }
  }
  p.months.set(k, list);
  return list;
}

function gamesOf(p) {
  const seen = new Set();
  return p.keys.slice(0, p.next).flatMap((k) => p.months.get(k))
    .filter((g) => !seen.has(g.id) && seen.add(g.id)).sort((a, b) => b.when - a.when);
}

// Goes further back until there is a page of games. Trouble only counts if nothing was found.
async function dig(p, who) {
  let got = 0;
  for (let n = 0; p.next < p.keys.length && got < PAGE && n < (got ? MONTHS : MOST_MONTHS); n++) {
    try { got += (await month(p, who, p.next)).length; } catch (e) { if (got) return; throw e; }
    p.next++;
  }
}

async function open(name, who) {
  const d = await getJson(`${API}${encodeURIComponent(who)}/games/archives`, true);
  if (!Array.isArray(d?.archives)) throw new Trouble("busy");
  // only the year and month are used, so an odd address in the answer is never opened
  const keys = [...new Set(d.archives.map((u) => String(u).match(/\/games\/(\d{4}\/\d{2})\/?$/)?.[1]).filter(Boolean))].sort().reverse();
  const old = players.get(who), p = { name: old?.name ?? name, known: old?.known, keys, months: new Map(), next: 0 };
  // finished months don't change; the newest one from last time might have
  for (const [k, v] of old?.months ?? []) if (k < old.keys[0]) p.months.set(k, v);
  await dig(p, who);
  p.first = gamesOf(p).length;
  while (p.next < (old?.next ?? 0) && p.months.has(p.keys[p.next])) p.next++; // keep what "more" already showed
  players.delete(who); players.set(who, p);
  if (players.size > 3) players.delete(players.keys().next().value);
  return p;
}

async function save(p, who, games) {
  // the first page only, so the saved list is never longer than the fresh one that replaces it
  const n = Math.min(KEEP, p.first), box = globalThis.chrome?.storage?.local;
  for (const most of [n, Math.min(n, PAGE)]) { // no room: try a shorter list
    try { return await box?.set({ [KEY]: { who, name: p.name, more: most < games.length || p.next < p.keys.length, games: games.slice(0, most) } }); } catch {}
  }
}

async function list(name, more) {
  const who = name.toLowerCase();
  if (!who) return { ok: false, why: "nobody" };
  try {
    let p = players.get(who);
    const known = !!p;
    if (!more || !p) p = await open(name, who);
    if (more) try { await dig(p, who); } catch (e) { if (known) throw e; }
    const games = gamesOf(p);
    if (!more || !known) await save(p, who, games);
    return { ok: true, name: p.name, games, more: p.next < p.keys.length };
  } catch (e) {
    if (!e.why) console.error("ChessCraft games:", e);
    return { ok: false, why: e.why ?? "busy" };
  }
}

let line = Promise.resolve();
const asked = new Map(); // the same question asked twice at once gets one answer

export function listGames(name, { more = false } = {}) {
  const n = cleanName(name), id = `${more ? 1 : 0}${n.toLowerCase()}`;
  if (asked.has(id)) return asked.get(id);
  const job = line.then(() => list(n, more)).finally(() => asked.delete(id));
  asked.set(id, job); line = job;
  return job;
}

// The list from last time: at once, and without internet. null if there isn't one for this player.
export async function savedGames(name) {
  const who = cleanName(name).toLowerCase();
  try {
    const s = who && (await globalThis.chrome?.storage?.local?.get(KEY))?.[KEY];
    if (!s || s.who !== who || !Array.isArray(s.games)) return null;
    return { ok: true, name: String(s.name), games: s.games.filter((g) => g && typeof g.pgn === "string"), more: !!s.more };
  } catch { return null; }
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function ago(ms, now = Date.now()) {
  const d = new Date(ms), t = new Date(now);
  if (!ms || isNaN(d)) return "";
  const day = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5, n = day(t) - day(d);
  if (n <= 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 7) return DAYS[d.getDay()];
  return `${MON[d.getMonth()]} ${d.getDate()}${d.getFullYear() === t.getFullYear() ? "" : `, ${d.getFullYear()}`}`;
}
