import { fullText } from './lite/text.js';

// Service worker de Mia Lite : un clic sur l'icône ouvre l'enregistreur (ou y revient s'il est déjà ouvert).
const PAGE = chrome.runtime.getURL('lite/recorder.html');

chrome.action.onClicked.addListener(async () => {
  // Sans la permission « tabs », on retrouve l'onglet de l'enregistreur parmi les pages de l'extension.
  const [open] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [PAGE] });
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true });
    chrome.windows.update(open.windowId, { focused: true });
  } else chrome.tabs.create({ url: PAGE });
});

chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') chrome.tabs.create({ url: PAGE }); });

// Onglet de l'enregistreur fermé (ou navigateur relancé) : plus d'enregistrement, donc plus de pastille.
async function clearStaleBadge() {
  const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [PAGE] });
  if (!pages.length) { chrome.action.setBadgeText({ text: '' }); chrome.action.setTitle({ title: 'Ouvrir Mia Lite' }); }
}
chrome.tabs.onRemoved.addListener(() => { setTimeout(clearStaleBadge, 300); });
chrome.runtime.onStartup.addListener(clearStaleBadge);

// ---------- Clic droit sur l'icône : copier la dernière transcription ----------
const MENU = 'copy-last';
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU, title: 'Copier la dernière transcription', contexts: ['action'] }, () => void chrome.runtime.lastError);
});

/** Copie dans le presse-papiers via un document invisible (le service worker n'y a pas accès). */
async function writeClipboard(text) {
  const url = chrome.runtime.getURL('lite/offscreen.html');
  const [doc] = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
  if (!doc) await chrome.offscreen.createDocument({ url, reasons: ['CLIPBOARD'], justification: 'Copier la transcription depuis le menu de l\'icône' });
  const res = await chrome.runtime.sendMessage({ target: 'lite-offscreen', type: 'copy', text });
  return !!res?.ok;
}

/** Signal bref sur l'icône, sans masquer la pastille d'un enregistrement en cours. */
async function flash(text, color, title) {
  if (await chrome.action.getBadgeText({})) return; // REC ou pause affiché : on n'y touche pas
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  chrome.action.setTitle({ title });
  setTimeout(async () => {
    if (await chrome.action.getBadgeText({}) !== text) return;
    chrome.action.setBadgeText({ text: '' });
    chrome.action.setTitle({ title: 'Ouvrir Mia Lite' });
  }, 2500);
}

/** La réunion la plus récente qui a du texte (y compris celle en cours : ce qui est déjà transcrit). */
async function copyLatest() {
  const { liteMeetings = [], liteSettings = {} } = await chrome.storage.local.get(['liteMeetings', 'liteSettings']);
  const meeting = [...liteMeetings].sort((a, b) => b.startedAt - a.startedAt).find((m) => m.segments?.length);
  if (!meeting) { await flash('∅', '#8b8798', 'Mia Lite — aucune transcription à copier'); return { copied: false }; }
  const ok = await writeClipboard(fullText(meeting, { times: liteSettings.times !== false }));
  await flash(ok ? '✓' : '!', ok ? '#2f9e44' : '#e5484d', ok ? `Mia Lite — copié : ${meeting.title || 'réunion sans titre'}` : 'Mia Lite — copie impossible');
  return { copied: ok, id: meeting.id };
}
self.copyLatest = copyLatest; // pour les tests

chrome.contextMenus.onClicked.addListener((info) => { if (info.menuItemId === MENU) copyLatest(); });
