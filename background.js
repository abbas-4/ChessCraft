// Clicking the toolbar icon opens (or focuses) the Stockfish Lab tab.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("app.html");
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
    const existing = contexts.find((c) => c.documentUrl && c.documentUrl.startsWith(url));
    if (existing && existing.tabId >= 0) {
      await chrome.tabs.update(existing.tabId, { active: true });
      if (existing.windowId >= 0) await chrome.windows.update(existing.windowId, { focused: true });
      return;
    }
  } catch (e) {
    /* older Chrome: just open a new tab */
  }
  await chrome.tabs.create({ url });
});
