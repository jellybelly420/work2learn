import { upsertRecord, getRecords, getSettings } from './lib/store.js';
import { dayKey } from './lib/srs.js';

const MENU_ID = 'w2l-save-selection';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU_ID, title: 'Work2Learn：记录这段（我看不懂）', contexts: ['selection'] });
  refreshBadge();
});
chrome.runtime.onStartup.addListener(refreshBadge);

async function refreshBadge() {
  const today = dayKey();
  const n = (await getRecords()).filter((r) => r.day === today).length;
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#2f6f4f' });
}

function simpleHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// Exposed on the worker global so tests (and the shortcut) use the same path as the menu.
async function saveSelection(text, tab) {
  const original = String(text || '').trim().slice(0, 6000);
  if (!original) return { saved: false, reason: 'empty' };
  const rec = {
    id: 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    hash: simpleHash(original),
    source: 'manual',
    url: tab?.url || '',
    title: tab?.title || '',
    site: tab?.url ? new URL(tab.url).hostname : '',
    original,
    translation: '',
  };
  const res = await upsertRecord(rec);
  await refreshBadge();
  return res;
}
globalThis.saveSelection = saveSelection;

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID) saveSelection(info.selectionText, tab);
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'save-selection' || !tab?.id) return;
  const [{ result } = {}] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => String(getSelection() || ''),
  });
  if (result) await saveSelection(result, tab);
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('app/index.html') }));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'w2l-capture') return;
  (async () => {
    const settings = await getSettings();
    if (!settings.captureEnabled) return { saved: false, reason: 'disabled' };
    const tab = sender.tab || {};
    const url = msg.record.url || tab.url || '';
    const res = await upsertRecord({
      ...msg.record,
      url,
      title: msg.record.title || tab.title || '',
      site: url ? new URL(url).hostname : '',
    });
    await refreshBadge();
    return res;
  })().then(sendResponse, (e) => sendResponse({ saved: false, reason: String(e) }));
  return true;
});
