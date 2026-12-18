// Sélecteur d'onglets façon Dia (expérimental, settings.experimental.tabSwitcher) : côté service worker.
// - ordre « récemment utilisés » des onglets de chaque fenêtre ;
// - miniature de chaque onglet, prise quand il est affiché (Chrome ne sait capturer que l'onglet visible),
//   réduite à 320 px et gardée en mémoire de session (chrome.storage.session, jamais synchronisée) ;
// - liste et bascule demandées par content/switcher.js.
import { getSettings } from './storage.js';

const THUMB_W = 320;
const mru = new Map(); // windowId -> [tabId…], le plus récent d'abord
let thumbs = null; // tabId -> data URL (copie de chrome.storage.session « switcherThumbs »)
let saveTimer = null;
let captureTimer = null;

const enabled = async () => !!(await getSettings()).experimental?.tabSwitcher;
async function loadThumbs() {
  if (!thumbs) thumbs = (await chrome.storage.session.get('switcherThumbs')).switcherThumbs || {};
  return thumbs;
}
function saveThumbs() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => chrome.storage.session.set({ switcherThumbs: thumbs }).catch(() => {}), 1000);
}
async function loadMru() {
  if (mru.size) return;
  const { switcherMru = {} } = await chrome.storage.session.get('switcherMru');
  for (const [w, ids] of Object.entries(switcherMru)) mru.set(Number(w), ids);
}
const saveMru = () => chrome.storage.session.set({ switcherMru: Object.fromEntries(mru) }).catch(() => {});

function touch(windowId, tabId) {
  const list = (mru.get(windowId) || []).filter((id) => id !== tabId);
  list.unshift(tabId);
  mru.set(windowId, list.slice(0, 200));
  saveMru();
}

/** Capture réduite de l'onglet visible de la fenêtre (au plus 2 par seconde, limite de Chrome). */
async function capture(windowId, tabId) {
  if (!(await enabled())) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab || tab.id !== tabId || tab.status !== 'complete') return;
  try {
    const shot = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 70 });
    const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
    const h = Math.round(bitmap.height * (THUMB_W / bitmap.width));
    const canvas = new OffscreenCanvas(THUMB_W, h);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, THUMB_W, h);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.65 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const url = `data:image/jpeg;base64,${btoa(bin)}`;
    (await loadThumbs())[tabId] = url;
    saveThumbs();
  } catch { /* page non capturable (chrome://, Web Store…) : pas de miniature */ }
}
function scheduleCapture(windowId, tabId, delay = 600) {
  clearTimeout(captureTimer);
  captureTimer = setTimeout(() => capture(windowId, tabId), delay);
}

/** Onglets de la fenêtre, du plus récemment utilisé au plus ancien, avec leur miniature si elle existe. */
async function list(windowId) {
  await loadMru();
  const tabs = await chrome.tabs.query({ windowId });
  const order = mru.get(windowId) || [];
  const rank = (t) => { const i = order.indexOf(t.id); return t.active ? -1 : i < 0 ? 1e6 + t.index : i; };
  const all = await loadThumbs();
  return tabs.sort((a, b) => rank(a) - rank(b))
    .map((t) => ({ id: t.id, title: t.title || t.url, url: t.url, favIconUrl: t.favIconUrl || '', thumb: all[t.id] || '' }));
}

export function initSwitcher() {
  chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
    await loadMru(); touch(windowId, tabId);
    scheduleCapture(windowId, tabId);
  });
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.status === 'complete' && tab.active) scheduleCapture(tab.windowId, tabId, 800);
  });
  chrome.tabs.onRemoved.addListener(async (tabId, { windowId }) => {
    await loadMru();
    mru.set(windowId, (mru.get(windowId) || []).filter((id) => id !== tabId)); saveMru();
    const all = await loadThumbs();
    if (all[tabId]) { delete all[tabId]; saveThumbs(); }
  });
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg?.type === 'mia:switcher-list' && sender.tab) {
      list(sender.tab.windowId).then(respond, () => respond([]));
      return true;
    }
    if (msg?.type === 'mia:switcher-go' && sender.tab) {
      chrome.tabs.update(msg.tabId, { active: true }).then(() => respond(true), () => respond(false));
      return true;
    }
    return false;
  });
}
