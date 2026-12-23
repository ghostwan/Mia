// Onglets de travail (Teams, Outlook) ouverts en arrière-plan quand une fonction en a besoin et qu'il n'y en a
// pas : Mia les lit ensuite comme les onglets ouverts à la main (read_tab, tab_search, tab_teams_activity).
// Rien n'y est envoyé ni marqué comme lu. Ceux que Mia a ouverts elle-même sont refermés en fin de tâche
// (closeOpenedWorkTabs) ; ceux que l'utilisateur avait ouverts ne sont jamais touchés.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const WORK_TABS = {
  teams: { label: 'Teams', url: 'https://teams.microsoft.com/v2/', match: /^https:\/\/(teams\.(microsoft|live)\.com|teams\.cloud\.microsoft)\// },
  outlook: { label: 'Outlook', url: 'https://outlook.office.com/mail/', match: /^https:\/\/(outlook\.(office|office365|live)\.com|outlook\.cloud\.microsoft)\// },
};

// Pages de connexion Microsoft vers lesquelles Teams et Outlook redirigent sans session.
export const LOGIN = /^https:\/\/(login\.(microsoftonline|microsoft|live)\.com|login\.windows\.net)\//;

/**
 * Ouvre en arrière-plan l'onglet `kind` s'il n'y en a pas, et attend son chargement (au plus 30 s).
 * @returns { tab, opened, login } : tab null si l'application n'a pas chargé ; login vrai si l'onglet est resté sur
 *   la page de connexion (l'onglet reste ouvert pour que l'utilisateur s'y connecte, `tabId` le désigne) ; ou null.
 */
const opened = new Set(); // onglets créés par Mia (ids), à refermer en fin de tâche

/** Affiche l'onglet (et sa fenêtre) : par exemple pour que l'utilisateur s'y connecte. */
export async function showTab(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null);
  if (tab) chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  return !!tab;
}

// Groupe d'onglets de la tâche en cours (« Mia · To-do »…), comme le font les agents de navigation : les onglets
// ouverts par Mia y sont rangés, replié ; Chrome retire le groupe quand ses onglets sont refermés.
let groupTitle = 'Mia · Recherche';
const groups = new Map(); // titre → identifiant du groupe
/** Nom du groupe des prochains onglets ouverts (la tâche en cours). */
export const setWorkTabsTitle = (title) => { groupTitle = title || 'Mia · Recherche'; };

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
    await chrome.tabGroups.update(groupId, { title, color: 'purple', collapsed: true });
  } catch { /* groupe impossible (fenêtre d'application…) : l'onglet reste où il est */ }
}

/**
 * Referme les onglets ouverts par Mia ; ne touche à aucun autre. Un onglet encore sur la page de connexion
 * Microsoft reste ouvert (l'utilisateur s'y connecte) et sera refermé à la fin d'une prochaine tâche.
 */
export async function closeOpenedWorkTabs() {
  await Promise.all([...opened].map(async (id) => {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (tab && LOGIN.test(tab.url || '')) return;
    opened.delete(id);
    if (tab) await chrome.tabs.remove(id).catch(() => {});
  }));
}

export async function ensureWorkTab(kind) {
  const { match } = WORK_TABS[kind];
  const open = (await chrome.tabs.query({})).find((t) => match.test(t.url || ''));
  return open ? { tab: open, opened: false } : openWorkTab(kind);
}

/** Ouvre un nouvel onglet `kind`, même s'il y en a déjà un. `keep` : il n'est pas refermé en fin de réponse (à l'appelant de le faire). */
export async function openWorkTab(kind, { title, keep = false } = {}) {
  const { url, match } = WORK_TABS[kind];
  const tab = await chrome.tabs.create({ url, active: false });
  if (!keep) opened.add(tab.id);
  await groupWorkTab(tab.id, title);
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
