// Rechargement de Mia sans perdre ses onglets : Chrome ferme toutes les pages d'une extension qui se recharge.
// Le service worker les note juste avant (rememberTabs) et les rouvre au même endroit à son retour (reopenTabs).
// La liste est dans chrome.storage.local, car celui de session est vidé par le rechargement ; elle ne vaut que pour
// ce navigateur (numéros d'onglets et de fenêtres) : jamais synchronisée, effacée dès sa lecture.

const KEY = 'reopenTabs';
const MAX_AGE = 2 * 60 * 1000; // au-delà, le navigateur a été fermé entre-temps : on ne rouvre rien
const LOCK = 'mia-before-reload';

/** Dans une page de chat : `save` est joué avant le rechargement, une page à la fois, et Mia attend sa fin. */
export function onBeforeReload(save) {
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'mia:before-reload') navigator.locks.request(LOCK, () => save().catch((e) => console.warn('Avant rechargement', e)));
  });
}

/** Demande le rechargement au service worker, depuis n'importe quelle page de Mia. */
export const requestReload = () => chrome.runtime.sendMessage({ type: 'mia:reload' }).catch(() => {});

/** Laisse les chats enregistrer leur réponse en cours (3 s au plus). */
async function letPagesSave() {
  await chrome.runtime.sendMessage({ type: 'mia:before-reload' }).catch(() => {}); // aucune page ouverte
  await new Promise((r) => setTimeout(r, 150)); // le temps que chaque page prenne son tour
  await navigator.locks.request(LOCK, { signal: AbortSignal.timeout(3000) }, () => {}).catch(() => {});
}

/** Note les onglets de Mia. Une fenêtre qui n'a qu'eux reçoit un onglet vide, sinon elle se fermerait avec eux. */
export async function rememberTabs() {
  await letPagesSave();
  const root = chrome.runtime.getURL('');
  const all = (await chrome.tabs.query({})).filter((t) => !t.incognito);
  const types = new Map((await chrome.windows.getAll()).map((w) => [w.id, w.type]));
  // Fenêtre compagne (?for=) : elle se rouvre d'un clic sur l'icône.
  const mine = all.filter((t) => t.url?.startsWith(root) && types.get(t.windowId) === 'normal' && !new URL(t.url).searchParams.has('for'));
  if (!mine.length) return;
  const blanks = [];
  for (const windowId of new Set(mine.map((t) => t.windowId))) {
    if (all.some((t) => t.windowId === windowId && !mine.includes(t))) continue;
    const blank = await chrome.tabs.create({ windowId, url: 'about:blank', active: false }).catch(() => null);
    if (blank) blanks.push(blank.id);
  }
  const tabs = mine.map(({ id, url, windowId, index, pinned, active, groupId }) => ({ id, url, windowId, index, pinned, active, groupId }));
  await chrome.storage.local.set({ [KEY]: { at: Date.now(), tabs, blanks } });
}

/** Au retour de Mia : rouvre les onglets notés. N'écrit dans le stockage que s'il y en a. */
export async function reopenTabs() {
  const { [KEY]: saved } = await chrome.storage.local.get(KEY);
  if (!saved) return;
  await chrome.storage.local.remove(KEY);
  if (Date.now() - saved.at > MAX_AGE) return;
  const windows = new Map(); // fenêtre disparue → celle qui la remplace
  // De gauche à droite : chaque onglet retrouve sa position.
  for (const { id, url, windowId, index, pinned, active, groupId } of [...saved.tabs].sort((a, b) => a.index - b.index)) {
    // Onglet laissé ouvert par le navigateur : sa page est morte, elle est rechargée sur place.
    if (await chrome.tabs.get(id).catch(() => null)) { await chrome.tabs.update(id, { url }).catch(() => {}); continue; }
    const at = windows.get(windowId) ?? windowId;
    let tab = await chrome.tabs.create({ windowId: at, url, index, pinned, active }).catch(() => null);
    if (!tab) {
      const win = await chrome.windows.create({ url }).catch(() => null);
      if (!win) continue;
      windows.set(windowId, win.id);
      [tab] = win.tabs || [];
    }
    // Groupe d'onglets : seulement s'il existe encore (Chrome supprime un groupe vidé de ses onglets).
    if (tab && groupId > -1) await chrome.tabs.group({ groupId, tabIds: tab.id }).catch(() => {});
  }
  if (saved.blanks.length) await chrome.tabs.remove(saved.blanks).catch(() => {});
}

/** Une réunion s'enregistre-t-elle dans une page de Mia ? La recharger couperait l'enregistrement. */
export const recordingNow = async () => (await navigator.locks.query()).held.some((l) => l.name.startsWith('mia-rec:'));

/** Recharge l'extension (service worker), sauf pendant l'enregistrement d'une réunion. */
export async function reloadMia() {
  if (await recordingNow().catch(() => false)) {
    chrome.notifications.create('mia-reload-wait', { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title: 'Mia ne s’est pas rechargée', message: 'Une réunion est en cours d’enregistrement. Arrêtez-la, puis rechargez Mia.' }, () => void chrome.runtime.lastError);
    return;
  }
  await rememberTabs().catch((e) => console.warn('Onglets à rouvrir', e));
  chrome.runtime.reload();
}
