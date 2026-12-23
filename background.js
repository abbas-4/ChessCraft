// Toolbar icon: on chess.com it shows/hides the corner panel. Anywhere else it
// takes you to a chess.com tab (opening one if needed) with the panel open.
const CHESS = ["https://www.chess.com/*", "https://chess.com/*"];
const isChess = (url) => /^https:\/\/(www\.)?chess\.com\//.test(url || "");

async function tellPanel(tabId, type) {
  try {
    await chrome.tabs.sendMessage(tabId, { type });
  } catch {
    // Tab was already open when the extension was installed or updated. Inject
    // the panel instead of reloading the page, so nothing on it is lost.
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tabId, { type: "open" });
  }
}

async function rememberOpen() {
  const { panel } = await chrome.storage.local.get("panel");
  await chrome.storage.local.set({ panel: { ...panel, open: true } });
}

chrome.action.onClicked.addListener(async (tab) => {
  if (isChess(tab.url)) return tellPanel(tab.id, "toggle");
  await rememberOpen();
  const tabs = await chrome.tabs.query({ url: CHESS });
  const target = tabs.find((t) => t.windowId === tab.windowId) || tabs[0];
  if (!target) return chrome.tabs.create({ url: "https://www.chess.com/" });
  await chrome.tabs.update(target.id, { active: true });
  await chrome.windows.update(target.windowId, { focused: true });
  await tellPanel(target.id, "open");
});

// Full-size view in its own tab.
async function openFullTab() {
  const url = chrome.runtime.getURL("app.html");
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
  const existing = contexts.find((c) => c.frameId === 0 && c.documentUrl && c.documentUrl.startsWith(url));
  if (!existing) return chrome.tabs.create({ url });
  await chrome.tabs.reload(existing.tabId); // pick up what was on the panel
  await chrome.tabs.update(existing.tabId, { active: true });
  await chrome.windows.update(existing.windowId, { focused: true });
}

// The multi-threaded engine needs an isolated page, which an iframe on chess.com
// can't be. So the panel's engine runs in an offscreen extension page instead.
let creating = null;
async function ensureEngineHost() {
  const open = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (open.length) return;
  creating ||= chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["WORKERS"],
    justification: "Runs the Stockfish engine for the chess.com panel.",
  }).finally(() => { creating = null; });
  await creating;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === "engine-host") {
    ensureEngineHost().then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "full-tab") openFullTab();
});
