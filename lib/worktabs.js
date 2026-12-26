// Onglets de travail (Teams, Outlook) que Mia pilote elle-même : dans une fenêtre à part, jamais dans celle où l'utilisateur
// travaille ni dans ses propres onglets Teams et Outlook. Elle s'ouvre réduite, sans prendre le focus, et se ferme en fin de tâche
// (closeOpenedWorkTabs). Connexion demandée : une notification (askLogin), jamais un changement de fenêtre imposé.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const WORK_TABS = {
  teams: { label: 'Teams', url: 'https://teams.microsoft.com/v2/', match: /^https:\/\/(teams\.(microsoft|live)\.com|teams\.cloud\.microsoft)\// },
  outlook: { label: 'Outlook', url: 'https://outlook.office.com/mail/', match: /^https:\/\/(outlook\.(office|office365|live)\.com|outlook\.cloud\.microsoft)\// },
};

// Pages web lues seulement par /todo (lib/todosources.js), à part : les autres fonctions ne pilotent que Teams et Outlook.
const SITE_TABS = {
  ocal: { label: 'Agenda Outlook', url: 'https://outlook.office.com/calendar/view/week', match: WORK_TABS.outlook.match },
  gmail: { label: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox', match: /^https:\/\/mail\.google\.com\/mail\// },
  gcal: { label: 'Google Agenda', url: 'https://calendar.google.com/calendar/u/0/r/agenda', match: /^https:\/\/calendar\.google\.com\/calendar\// },
  gtasks: { label: 'Google Tasks', url: 'https://tasks.google.com/', match: /^https:\/\/tasks\.google\.com\// },
  whatsapp: { label: 'WhatsApp', url: 'https://web.whatsapp.com/', match: /^https:\/\/web\.whatsapp\.com\// },
  claude: { label: 'Claude', url: 'https://claude.ai/recents', match: /^https:\/\/claude\.ai\/(?!login|oauth)/ },
};
/** Application `kind` : Teams, Outlook, une page de /todo, ou un site ajouté par l'utilisateur (`kind` = son adresse). */
export function workTab(kind) {
  if (WORK_TABS[kind] || SITE_TABS[kind]) return WORK_TABS[kind] || SITE_TABS[kind];
  const { hostname, origin } = new URL(kind);
  return { label: hostname, url: kind, match: { test: (url) => { try { const u = new URL(url); return u.origin === origin && !/^\/(login|signin|sign-in|sign_in|oauth)\b/i.test(u.pathname); } catch { return false; } } } };
}

// Pages de connexion vers lesquelles ces applications redirigent sans session.
export const LOGIN = /^https:\/\/(login\.(microsoftonline|microsoft|live)\.com\/|login\.windows\.net\/|accounts\.google\.com\/|claude\.ai\/login)/;

const opened = new Map(); // onglets créés par Mia (id → application), à refermer en fin de tâche

/** Affiche l'onglet (et sa fenêtre) : par exemple pour que l'utilisateur s'y connecte. */
export async function showTab(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null);
  if (tab) {
    const win = await chrome.windows.get(tab.windowId).catch(() => null);
    chrome.windows.update(tab.windowId, { focused: true, ...(win?.state === 'minimized' ? { state: 'normal' } : {}) }).catch(() => {});
  }
  return !!tab;
}

// ---------- Fenêtres de Mia ----------
// Une par onglet : ajouter un onglet à une fenêtre réduite la fait surgir devant l'utilisateur, même un onglet inactif.
const WINDOWS = 'miaWindows'; // chrome.storage.session : les mêmes pour le panneau, le tableau de bord et le service worker
const windowIds = async () => (await chrome.storage.session.get(WINDOWS).catch(() => ({})))[WINDOWS] || [];
const alone = (fn) => (globalThis.navigator?.locks ? navigator.locks.request('mia-window', fn) : fn());

/** L'onglet est-il dans une fenêtre de Mia ? */
export const inMiaWindow = async (tab) => tab?.windowId != null && (await windowIds()).includes(tab.windowId);

/**
 * Ouvre `url` dans une fenêtre à part, réduite et sans focus : rien ne surgit devant ce que l'utilisateur lit. Repli : un
 * onglet en arrière-plan, si le navigateur refuse la fenêtre.
 */
export async function openInMiaWindow(url, { title } = {}) {
  const tab = await alone(async () => {
    const front = await chrome.windows.getLastFocused().catch(() => null);
    // Créée sans focus puis réduite : créée d'emblée avec `state: 'minimized'`, Chrome peut l'afficher et l'activer.
    const win = await chrome.windows.create({ url, type: 'normal', focused: false }).catch(() => null);
    const t = win && (win.tabs?.[0] || (await chrome.tabs.query({ windowId: win.id }))[0]);
    if (!t) return chrome.tabs.create({ url, active: false });
    // Réduite trop tôt, elle repasse devant quand sa première page arrive : court délai, puis vérification.
    for (let i = 0; i < 3; i++) {
      await wait(150);
      const now = await chrome.windows.get(win.id).catch(() => null);
      if (!now || now.state === 'minimized') continue;
      await chrome.windows.update(win.id, { state: 'minimized' }).catch(() => {});
      if (now.focused && front?.focused) await chrome.windows.update(front.id, { focused: true }).catch(() => {});
    }
    const live = new Set((await chrome.windows.getAll()).map((w) => w.id));
    await chrome.storage.session.set({ [WINDOWS]: [...(await windowIds()).filter((id) => live.has(id)), win.id] });
    return t;
  });
  await groupWorkTab(tab.id, title);
  return tab;
}

// ---------- Connexion demandée par Teams ou Outlook ----------
// storage.session.miaLogins : [{ kind, tabId, held }] ; `held` : une réponse en cours attend cette connexion (waitWorkTab).
const LOGINS = 'miaLogins';
export const LOGIN_STAYS = 3; // secondes passées sur la page de connexion avant de prévenir
export const LOGIN_NOTE = 'mia-login:';
const getLogins = async () => (await chrome.storage.session.get(LOGINS).catch(() => ({})))[LOGINS] || [];
const setLogins = (change) => {
  const run = async () => { const l = await getLogins(); await chrome.storage.session.set({ [LOGINS]: change(l) || l }); };
  return globalThis.navigator?.locks ? navigator.locks.request('mia-logins', run) : run(); // Teams et Outlook en parallèle
};

/** Invite l'utilisateur à se connecter, par une notification dont le clic affiche l'onglet (`background.js`). `again` : déjà
 * demandé ; redit seulement si c'est lui qui vient d'agir, pas à chaque lecture automatique. */
export async function askLogin(kind, tabId, { again = false } = {}) {
  if (again && typeof document === 'undefined') return;
  if (!again) await setLogins((l) => [...l.filter((x) => x.kind !== kind), { kind, tabId }]);
  const { label } = workTab(kind);
  chrome.notifications.create(`${LOGIN_NOTE}${tabId}`, {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), priority: 2, requireInteraction: true,
    title: `Reconnectez-vous à ${label}`, message: `Mia ne peut plus lire ${label} : la session a expiré. Cliquez pour ouvrir la page de connexion.`,
  }, () => void chrome.runtime.lastError);
}

/** Connexion en attente pour `kind` : { tabId, held, waiting } (`waiting` faux : elle vient d'être faite), ou null. */
export async function pendingLogin(kind) {
  const login = (await getLogins()).find((l) => l.kind === kind);
  if (!login) return null;
  const tab = await chrome.tabs.get(login.tabId).catch(() => null);
  if (!tab) { await forgetLogin(login.tabId); return null; }
  return { tabId: tab.id, held: !!login.held, waiting: !workTab(kind).match.test(tab.url || '') };
}
export async function forgetLogin(tabId) {
  await setLogins((l) => l.filter((x) => x.tabId !== tabId));
  chrome.notifications.clear(`${LOGIN_NOTE}${tabId}`, () => void chrome.runtime.lastError);
}
/** Fin de tâche : l'onglet attend-il encore une connexion ? Il reste alors ouvert, et le service worker le refermera. */
async function releaseLogin(tabId) {
  await setLogins((l) => { for (const x of l) if (x.tabId === tabId) x.held = false; });
  const login = (await getLogins()).find((l) => l.tabId === tabId);
  return !!login && !!(await pendingLogin(login.kind))?.waiting;
}
/** Service worker, page chargée : connexion faite et personne ne l'attend → l'onglet se referme. @returns l'application, ou null */
export async function loginDone(tab) {
  const mine = async () => (await getLogins()).find((l) => l.tabId === tab.id && !l.held);
  const login = await mine();
  if (!login || !workTab(login.kind).match.test(tab.url || '')) return null;
  await wait(3000); // la session finit de s'enregistrer
  if (!await mine() || (await pendingLogin(login.kind))?.waiting !== false) return null;
  await forgetLogin(tab.id);
  await chrome.tabs.remove(tab.id).catch(() => {});
  return login.kind;
}

// Groupe d'onglets de la tâche en cours (« Mia · To-do »…) : il dit à quoi sert la fenêtre. Replié hors des fenêtres de Mia ;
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

export const openedWorkTabs = () => new Set(opened.keys());

/**
 * Referme les onglets ouverts par Mia ; ne touche à aucun autre. Un onglet encore sur la page de connexion
 * Microsoft reste ouvert (l'utilisateur s'y connecte) et sera refermé à la fin d'une prochaine tâche.
 * `since` : onglets déjà ouverts avant la tâche (`openedWorkTabs`), laissés à celle qui s'en sert.
 */
export async function closeOpenedWorkTabs({ since } = {}) {
  await Promise.all([...opened.keys()].filter((id) => !since?.has(id)).map(async (id) => {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (tab && await releaseLogin(id)) return;
    opened.delete(id);
    if (tab) await chrome.tabs.remove(id).catch(() => {});
  }));
}

const opening = new Map(); // application → ouverture en cours (outils appelés en parallèle)
/**
 * Onglet `kind` de Mia : celui déjà ouvert pour cette tâche, sinon un nouveau, chargé (au plus 30 s). Celui de
 * l'utilisateur n'est jamais pris : y chercher ou y cliquer changerait sa page sous ses yeux.
 * @returns { tab, opened, login } : tab null si l'application n'a pas chargé ; login vrai si l'onglet est resté sur
 *   la page de connexion (l'onglet reste ouvert, `tabId` le désigne ; une notification invite à s'y connecter) ; ou null.
 */
export async function ensureWorkTab(kind) {
  if (opening.has(kind)) return opening.get(kind);
  const work = (async () => {
    // Connexion déjà demandée : pas d'autre onglet ; faite depuis, l'onglet sert à la tâche.
    const login = await pendingLogin(kind);
    if (login) {
      opened.set(login.tabId, kind);
      if (login.waiting) { await askLogin(kind, login.tabId, { again: true }); return { tab: null, opened: true, login: true, tabId: login.tabId }; }
      await forgetLogin(login.tabId);
    }
    for (const [id, app] of opened) {
      if (app !== kind) continue; // le calendrier d'Outlook n'est pas sa boîte de réception
      const tab = await chrome.tabs.get(id).catch(() => null);
      if (!tab || !workTab(kind).match.test(tab.url || '')) continue;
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
  const { url, match } = workTab(kind);
  const tab = keep ? await chrome.tabs.create({ url, active: false }) : await openInMiaWindow(url, { title });
  if (keep) await groupWorkTab(tab.id, title); else opened.set(tab.id, kind);
  const signIn = async () => { if (!keep) await askLogin(kind, tab.id); return { tab: null, opened: true, login: true, tabId: tab.id }; };
  for (let i = 0, asks = 0; i < 30; i++) {
    await wait(1000);
    const now = await chrome.tabs.get(tab.id).catch(() => null);
    if (!now) { opened.delete(tab.id); return null; }
    if (now.status === 'complete' && match.test(now.url || '')) { await wait(3000); return { tab: now, opened: true }; }
    // Une connexion automatique passe un instant par cette page : on ne dérange l'utilisateur que si elle y reste.
    asks = now.status === 'complete' && LOGIN.test(now.url || '') ? asks + 1 : 0;
    if (asks >= LOGIN_STAYS) return signIn();
  }
  // Toujours en chargement sur l'application : lenteur, pas connexion.
  const last = await chrome.tabs.get(tab.id).catch(() => null);
  return !last || match.test(last.url || '') ? { tab: last, opened: true } : signIn();
}

/** Attend que l'onglet `tabId` arrive sur l'application `kind` (connexion faite). @returns vrai si c'est le cas */
export async function waitWorkTab(kind, tabId, signal) {
  const { match } = workTab(kind);
  await setLogins((l) => { for (const x of l) if (x.tabId === tabId) x.held = true; });
  while (!signal?.aborted) {
    const now = await chrome.tabs.get(tabId).catch(() => null);
    if (!now) return false;
    if (now.status === 'complete' && match.test(now.url || '')) {
      await forgetLogin(tabId);
      // Connecté : la fenêtre de Mia retourne en arrière-plan pendant qu'elle travaille.
      if (await inMiaWindow(now)) await chrome.windows.update(now.windowId, { state: 'minimized' }).catch(() => {});
      await wait(3000);
      return true;
    }
    await wait(1000);
  }
  return false;
}
