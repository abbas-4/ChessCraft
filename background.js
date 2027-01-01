// Toolbar icon: on chess.com it shows/hides the corner panel. Anywhere else it
// opens the full page in a tab. If you allowed it, it brings a picture of the page
// you were looking at, so that the board on it can be read.
const isChess = (url) => /^https:\/\/(www\.)?chess\.com\//.test(url || "");
const PAGE = chrome.runtime.getURL("app.html");

async function tellPanel(tabId, type) {
  try {
    await chrome.tabs.sendMessage(tabId, { type });
  } catch {
    // Tab was already open when the extension was installed or updated. Inject
    // the panel instead of reloading the page, so nothing on it is lost.
    await chrome.scripting.executeScript({ target: { tabId }, files: ["letters.js", "content.js"] });
    await chrome.tabs.sendMessage(tabId, { type: "open" });
  }
}

// ---- picture of the page
// ChessCraft is for finished games and puzzles, so no picture is ever taken on a
// site where people play each other live (subdomains count too).
const LIVE = [
  "chess.com", "lichess.org", "lichess.dev", "chess24.com", "playchess.com", "chessbase.com", "chesskid.com",
  "chesstempo.com", "chessclub.com", "freechess.org", "worldchess.com", "myfide.net", "chessarena.com",
  "gameknot.com", "redhotpawn.com", "chessworld.net", "chessfriends.com", "chesshere.com", "sparkchess.com",
  "schemingmind.com", "iccf.com", "pychess.org", "tornelo.com", "itsyourturn.com", "playok.com", "kurnik.pl",
  "papergames.io", "flyordie.com", "boardgamearena.com", "duolingo.com", "discord.com",
];
const STORE = ["chromewebstore.google.com", "chrome.google.com"];
function mayCapture(url) {
  let u;
  try { u = new URL(url); } catch { return false; } // no address: a browser page
  const host = u.hostname.replace(/\.$/, "");
  return /^https?:$/.test(u.protocol) && ![...LIVE, ...STORE].some((s) => host === s || host.endsWith("." + s));
}

// chrome.storage.session holds 10 MB in all. A sharp PNG is best for reading the
// board; one that's too big becomes a JPEG, and is shrunk only if it has to be.
const ROOM = 6e6;
async function fit(png) {
  if (png.length <= ROOM) return png;
  const pic = await createImageBitmap(await (await fetch(png)).blob());
  for (let scale = 1; scale > 0.2; scale *= 0.75) {
    const c = new OffscreenCanvas(Math.round(pic.width * scale), Math.round(pic.height * scale));
    c.getContext("2d").drawImage(pic, 0, 0, c.width, c.height);
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality: 0.92 })).arrayBuffer());
    if (bytes.length * 4 / 3 > ROOM) continue;
    let s = "";
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return "data:image/jpeg;base64," + btoa(s);
  }
  return null;
}

async function takeShot(tab) {
  if (!mayCapture(tab.url)) return null;
  const image = await fit(await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }));
  return image && { image, title: tab.title || "", at: Date.now() };
}

// Off until you turn it on, on the "Use a picture" screen.
const mayLook = async () => (await chrome.storage.local.get("sfl.look"))["sfl.look"] === true;

// Kept in memory only, never on disk. The page reads it once and deletes it.
// Whatever goes wrong here, there's just no picture.
async function leaveShot(tab) {
  try {
    if (!(await mayLook())) return false;
    await chrome.storage.session.remove("shot");
    const slow = new Promise((done) => setTimeout(done, 4000, null));
    const shot = await Promise.race([takeShot(tab), slow]);
    if (shot) await chrome.storage.session.set({ shot });
    if (shot) setTimeout(() => chrome.storage.session.remove("shot"), 20000); // in case the page never got to read it
    return !!shot;
  } catch {
    return false;
  }
}

// ---- full page in its own tab
async function openFullTab(reload) {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
  const existing = contexts.find((c) => c.frameId === 0 && c.documentUrl?.startsWith(PAGE));
  if (!existing) return chrome.tabs.create({ url: PAGE });
  if (reload) await chrome.tabs.reload(existing.tabId); // pick up what was on the panel
  await chrome.tabs.update(existing.tabId, { active: true });
  await chrome.windows.update(existing.windowId, { focused: true });
}

// After an install, update or reload, put the new panel in the chess.com tabs that are
// already open. Without this they keep the old copy until they're refreshed.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: ["https://www.chess.com/*", "https://chess.com/*"] });
  for (const t of tabs) chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["letters.js", "content.js"] }).catch(() => {});
});

let busy = false; // a double click must not open two tabs or lose the picture
chrome.action.onClicked.addListener(async (tab) => {
  if (isChess(tab.url)) return tellPanel(tab.id, "toggle");
  if (busy || (tab.url || tab.pendingUrl || "").startsWith(PAGE)) return;
  busy = true;
  try {
    const shot = await leaveShot(tab);
    await openFullTab(false);
    if (shot) chrome.runtime.sendMessage({ type: "shot" }).catch(() => {}); // a page that was already open; a new one looks by itself
  } finally { busy = false; }
});

// The multi-threaded engine needs an isolated page, which an iframe on chess.com
// can't be. So the panel's engine runs in an offscreen extension page instead.
let creating = null;
async function ensureEngineHost() {
  const open = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (open.length) return creating; // there already, but it may still be loading
  creating ||= chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["WORKERS"],
    justification: "Runs the Stockfish engine for the chess.com panel.",
  }).finally(() => { creating = null; });
  await creating;
}

// ---- your newest games are checked in the background, so they're ready when you open them
// Asked for when a game ends (since: when it started) and when your list of games is shown.
async function checkSoon(since) {
  const s = await chrome.storage.local.get(["sfl.me", "sfl.checked", "sfl.power2"]), name = s["sfl.me"]?.name;
  if (name) await ensureEngineHost();
  const done = Object.fromEntries(Object.entries(s["sfl.checked"] || {}).map(([k, x]) => [k, x.v]));
  await chrome.runtime.sendMessage({ type: "check-ahead", name, since, power: s["sfl.power2"], done }); // no name: it stops
}
// The engine's page can't save anything itself. Nothing is saved for a player who was forgotten meanwhile.
async function keepChecked({ name, key, found }) {
  const s = await chrome.storage.local.get(["sfl.me", "sfl.checked"]);
  if (s["sfl.me"]?.name?.toLowerCase() !== name.toLowerCase()) return;
  const all = Object.entries({ ...s["sfl.checked"], [key]: found }).slice(-30); // the last 30, like review.start in js/app.js
  await chrome.storage.local.set({ "sfl.checked": Object.fromEntries(all) });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "check-soon") checkSoon(msg.since).catch(() => {}); // nothing is ready early then, and it's checked when you open it
  if (msg.type === "checked" && sender.url === chrome.runtime.getURL("offscreen.html")) keepChecked(msg);
  if (msg.type === "engine-host") {
    ensureEngineHost().then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "full-tab") chrome.storage.session.remove("shot").catch(() => {}).then(() => openFullTab(true));
});
