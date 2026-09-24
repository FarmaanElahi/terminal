/**
 * PineChart — Background Service Worker
 *
 * Listens for extension icon click and opens Pine Studio in a full browser tab.
 */

chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("index.html");

  // Check if Pine Studio tab is already open
  const tabs = await chrome.tabs.query({ url: `${url}*` });
  if (tabs.length > 0 && tabs[0]?.id) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId) {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
  } else {
    await chrome.tabs.create({ url });
  }
});
