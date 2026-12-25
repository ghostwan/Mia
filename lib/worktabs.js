// Onglets de travail (Teams, Outlook) que Mia pilote elle-même : dans une fenêtre à part, jamais dans celle où l'utilisateur
// travaille ni dans ses propres onglets Teams et Outlook. Elle s'ouvre sans prendre le focus et se ferme en fin de tâche
// (closeOpenedWorkTabs).

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const WORK_TABS = {
  teams: { label: 'Teams', url: 'https://teams.microsoft.com/v2/', match: /^https:\/\/(teams\.(microsoft|live)\.com|teams\.cloud\.microsoft)\// },
  outlook: { label: 'Outlook', url: 'https://outlook.office.com/mail/', match: /^https:\/\/(outlook\.(office|office365|live)\.com|outlook\.cloud\.microsoft)\// },
};

// Pages de connexion Microsoft vers lesquelles Teams et Outlook redirigent sans session.
export const LOGIN = /^https:\/\/(login\.(microsoftonline|microsoft|live)\.com|login\.windows\.net)\//;

const opened = new Set(); // onglets créés par Mia (ids), à refermer en fin de tâche

/** Affiche l'onglet (et sa fenêtre) : par exemple pour que l'utilisateur s'y connecte. */
export async function showTab(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null);
  if (tab) {
    const win = await chrome.windows.get(tab.windowId).catch(() => null);
    chrome.windows.update(tab.windowId, { focused: true, ...(win?.state === 'minimized' ? { state: 'normal' } : {}) }).catch(() => {});
  }
  return !!tab;
}

// ---------- Fenêtre de Mia ----------
const WINDOW = 'miaWindow'; // chrome.storage.session : la même pour le panneau, le tableau de bord et le service worker
const windowId = async () => (await chrome.storage.session.get(WINDOW).catch(() => ({})))[WINDOW] ?? null;
const alone = (fn) => (globalThis.navigator?.locks ? navigator.locks.request('mia-window', fn) : fn());

/** L'onglet est-il dans la fenêtre de Mia ? */
export const inMiaWindow = async (tab) => tab?.windowId != null && tab.windowId === await windowId();

/**
 * Ouvre `url` dans la fenêtre de Mia (créée au besoin), sans prendre le focus. Tâche de fond (service worker) : la fenêtre
 * naît réduite, pour ne pas surgir à l'écran ; à la demande de l'utilisateur, elle est visible (Chrome ralentit une fenêtre
 * cachée). Repli : un onglet en arrière-plan, si le navigateur refuse la fenêtre.
 */
export async function openInMiaWindow(url, { title } = {}) {
  const tab = await alone(async () => {
    const id = await windowId();
    if (id != null) {
      const t = await chrome.tabs.create({ windowId: id, url, active: true }).catch(() => null);
      if (t) return t;
    }
    const make = (more) => chrome.windows.create({ url, type: 'normal', focused: false, ...more });
    const win = await make(typeof document === 'undefined' ? { state: 'minimized' } : { width: 1180, height: 820 }).catch(() => null);
    const t = win && (win.tabs?.[0] || (await chrome.tabs.query({ windowId: win.id }))[0]);
    if (!t) return chrome.tabs.create({ url, active: false });
    await chrome.storage.session.set({ [WINDOW]: win.id });
    return t;
  });
  await groupWorkTab(tab.id, title);
  return tab;
}

// Groupe d'onglets de la tâche en cours (« Mia · To-do »…) : il dit à quoi sert la fenêtre. Replié hors de la fenêtre de Mia ;
// Chrome retire le groupe quand ses onglets sont refermés.
const CHAT = 'Mia · Recherche';
let groupTitle = CHAT;
const groups = new Map(); // titre → identifiant du groupe
/** Nom du groupe des prochains onglets ouverts (la tâche en cours). */
export const setWorkTabsTitle = (title) => { groupTitle = title || CHAT; };

/** Range l'onglet dans le groupe `title` de sa fenêtre (créé au besoin) ; sans effet si Chrome ne le permet pas. */
export async function groupWorkTab(tabId, title = groupTitle) {
  if (!chrome.tabs?.group || !chrome.tabGroups) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    let groupId = groups.get(title);
    const group = groupId != null ? await chrome.tabGroups.get(groupId).catch(() => null) : null;
    if (!group || group.windowId !== tab.windowId) groupId = undefined;
    groupId = await chrome.tabs.group(groupId != null ? { tabIds: [tabId], groupId } : { tabIds: [tabId], createProperties: { windowId: tab.windowId } });
    groups.set(title, groupId);
    await chrome.tabGroups.update(groupId, { title, color: 'purple', collapsed: !await inMiaWindow(tab) });
  } catch { /* groupe impossible (fenêtre d'application…) : l'onglet reste où il est */ }
}

export const openedWorkTabs = () => new Set(opened);

/**
 * Referme les onglets ouverts par Mia ; ne touche à aucun autre. Un onglet encore sur la page de connexion
 * Microsoft reste ouvert (l'utilisateur s'y connecte) et sera refermé à la fin d'une prochaine tâche, sauf avec `login`.
 * `since` : onglets déjà ouverts avant la tâche (`openedWorkTabs`), laissés à celle qui s'en sert.
 */
export async function closeOpenedWorkTabs({ login = false, since } = {}) {
  await Promise.all([...opened].filter((id) => !since?.has(id)).map(async (id) => {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (tab && !login && LOGIN.test(tab.url || '')) return;
    opened.delete(id);
    if (tab) await chrome.tabs.remove(id).catch(() => {});
  }));
}

const opening = new Map(); // application → ouverture en cours (outils appelés en parallèle)
/**
 * Onglet `kind` de Mia : celui déjà ouvert pour cette tâche, sinon un nouveau, chargé (au plus 30 s). Celui de
 * l'utilisateur n'est jamais pris : y chercher ou y cliquer changerait sa page sous ses yeux.
 * @returns { tab, opened, login } : tab null si l'application n'a pas chargé ; login vrai si l'onglet est resté sur
 *   la page de connexion (l'onglet reste ouvert pour que l'utilisateur s'y connecte, `tabId` le désigne) ; ou null.
 */
export async function ensureWorkTab(kind) {
  if (opening.has(kind)) return opening.get(kind);
  const work = (async () => {
    for (const id of opened) {
      const tab = await chrome.tabs.get(id).catch(() => null);
      if (!tab || !WORK_TABS[kind].match.test(tab.url || '')) continue;
      // Affiché dans la fenêtre de Mia : Chrome ralentit un onglet caché.
      if (!tab.active && await inMiaWindow(tab)) await chrome.tabs.update(id, { active: true }).catch(() => {});
      return { tab, opened: false };
    }
    return openWorkTab(kind);
  })();
  opening.set(kind, work);
  try { return await work; } finally { opening.delete(kind); }
}

/**
 * Onglet où chercher à la place de `tab` : le sien, sauf pour un Teams ou un Outlook de l'utilisateur, remplacé par celui de
 * Mia. En chat, l'onglet qu'il a sous les yeux reste le bon : c'est de lui qu'il parle.
 */
export async function searchTab(tab) {
  const kind = Object.keys(WORK_TABS).find((k) => WORK_TABS[k].match.test(tab.url || ''));
  if (!kind || await inMiaWindow(tab)) return { tab };
  if (tab.active && groupTitle === CHAT) {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (win?.id === tab.windowId) return { tab };
  }
  return ensureWorkTab(kind);
}

/** Ouvre un nouvel onglet `kind`. `keep` : suivi au long cours, en arrière-plan dans la fenêtre de l'utilisateur, à refermer par l'appelant. */
export async function openWorkTab(kind, { title, keep = false } = {}) {
  const { url, match } = WORK_TABS[kind];
  const tab = keep ? await chrome.tabs.create({ url, active: false }) : await openInMiaWindow(url, { title });
  if (keep) await groupWorkTab(tab.id, title); else opened.add(tab.id);
  for (let i = 0; i < 30; i++) {
    await wait(1000);
    const now = await chrome.tabs.get(tab.id).catch(() => null);
    if (!now) { opened.delete(tab.id); return null; }
    if (now.status === 'complete' && match.test(now.url || '')) { await wait(3000); return { tab: now, opened: true }; }
    if (now.status === 'complete' && LOGIN.test(now.url || '')) return { tab: null, opened: true, login: true, tabId: tab.id };
  }
  return { tab: null, opened: true, login: true, tabId: tab.id };
}

/** Attend que l'onglet `tabId` arrive sur l'application `kind` (connexion faite). @returns vrai si c'est le cas */
export async function waitWorkTab(kind, tabId, signal) {
  const { match } = WORK_TABS[kind];
  while (!signal?.aborted) {
    const now = await chrome.tabs.get(tabId).catch(() => null);
    if (!now) return false;
    if (now.status === 'complete' && match.test(now.url || '')) { await wait(3000); return true; }
    await wait(1000);
  }
  return false;
}
