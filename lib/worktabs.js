// Onglets de travail (Teams, Outlook, sources de la to-do) que Mia pilote elle-même : en arrière-plan dans la fenêtre de
// l'utilisateur, groupe « Mia · … » replié, jamais dans ses propres onglets. Rien ne passe devant : une fenêtre à part, même
// réduite, surgit un instant et n'est pas moins ralentie par Chrome (mesuré) ; lib/pulse.js donne son rythme à l'onglet.
// Chaque onglet est refermé en fin de tâche, et par le service worker si la page qui l'a ouvert a disparu (sweepMiaTabs).
// Connexion demandée : notification et bandeau du panneau (askLogin), jamais un onglet qui attend dans un coin.
import { pulseTab } from './pulse.js';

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

// « Vous vous êtes déconnecté de votre compte » : fin de déconnexion Microsoft, sans bouton pour se reconnecter. L'application, rouverte, redemande la connexion.
const SIGNED_OUT = /^https:\/\/login\.(microsoftonline\.com|microsoft\.com|live\.com|windows\.net)\/([^?#]*\/)?(logout|logoutsession)(\.srf)?\/?([?#]|$)/i;
export const signedOut = (url) => SIGNED_OUT.test(url || '');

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

// ---------- Onglets de Mia ----------
// storage.session.miaTabs : [{ id, until, late }], communs au panneau, au tableau de bord et au service worker. La page qui a
// ouvert l'onglet le garde vivant ; fermée ou plantée, elle ne prolonge plus `until` et le service worker referme l'onglet.
const TABS = 'miaTabs';
export const SWEEP = 'mia-tabs'; // alarme
const LEASE = 4 * 60000;
const alive = new Set(); // onglets ouverts par cette page
const kept = new Set();  // parmi eux, ceux qui survivent à son rechargement (suivi d'une discussion)
let beat = null;
const getTabs = async () => (await chrome.storage.session.get(TABS).catch(() => ({})))[TABS] || [];
const setTabs = (change) => {
  const run = async () => chrome.storage.session.set({ [TABS]: change(await getTabs()) });
  return globalThis.navigator?.locks ? navigator.locks.request('mia-tabs', run) : run();
};

/** L'onglet est-il à Mia ? */
export const isMiaTab = async (tab) => tab?.id != null && (await getTabs()).some((t) => t.id === tab.id);

/** `keep` : l'onglet survit au rechargement de la page, qui le reprend par le même appel ; sinon l'alarme le refermera. */
export async function track(tabId, { keep = false } = {}) {
  alive.add(tabId);
  if (keep) kept.add(tabId);
  await setTabs((l) => [...l.filter((t) => t.id !== tabId), { id: tabId, until: Date.now() + LEASE }]);
  chrome.alarms?.create(SWEEP, { periodInMinutes: 1 });
  beat ||= setInterval(async () => {
    for (const id of alive) if (!await chrome.tabs.get(id).catch(() => null)) alive.delete(id);
    if (!alive.size) { clearInterval(beat); beat = null; return; }
    await setTabs((l) => l.map((t) => (alive.has(t.id) ? { id: t.id, until: Date.now() + LEASE } : t)));
  }, 60000);
}
/** L'onglet n'est plus suivi (refermé, ou confié à l'utilisateur). */
async function untrack(tabId) { alive.delete(tabId); opened.delete(tabId); await setTabs((l) => l.filter((t) => t.id !== tabId)); }

export async function closeMiaTab(tabId) {
  await untrack(tabId);
  await chrome.tabs.remove(tabId).catch(() => {});
}

/** Service worker, chaque minute : referme les onglets dont plus personne ne s'occupe (deux passages, l'ordinateur a pu dormir). */
export async function sweepMiaTabs(now = Date.now()) {
  const gone = [];
  await setTabs((l) => l.filter((t) => { if (t.until > now) return true; if (!t.late) { t.late = true; return true; } gone.push(t.id); return false; }));
  await Promise.all(gone.map((id) => chrome.tabs.remove(id).catch(() => {})));
  if (!(await getTabs()).length) chrome.alarms.clear(SWEEP);
}
// Panneau ou page refermés pendant une tâche : leurs onglets partent tout de suite.
if (typeof document !== 'undefined') globalThis.addEventListener?.('pagehide', () => { for (const id of alive) if (!kept.has(id)) chrome.tabs.remove(id).catch(() => {}); });

/** Ouvre `url` dans un onglet en arrière-plan, muet et replié dans le groupe de Mia ; l'onglet affiché ne change pas. */
export async function openHidden(url, { title } = {}) {
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  const tab = await chrome.tabs.create({ url, active: false, ...(win?.type === 'normal' ? { windowId: win.id } : {}) });
  await track(tab.id);
  pulseTab(tab.id);
  chrome.tabs.update(tab.id, { muted: true, autoDiscardable: false }).catch(() => {});
  await groupWorkTab(tab.id, title);
  return tab;
}

// ---------- Connexion demandée par Teams ou Outlook ----------
// storage.session.miaLogins : [{ kind, tabId, held, at, shown, from }]. held : une réponse en cours attend cette connexion ;
// tabId null : l'onglet a été refermé, la page de connexion sera rouverte, neuve, au clic ; shown : affichée à l'utilisateur ;
// from : l'onglet où il était, retrouvé une fois connecté ; reopened : déjà sorti une fois de la page « déconnecté ».
export const LOGINS = 'miaLogins';
export const LOGIN_STAYS = 3; // secondes passées sur la page de connexion avant de prévenir
export const LOGIN_NOTE = 'mia-login:';
const STALE = 3 * 60000;  // une page de connexion laissée là expire : rouverte au-delà
const RETRY = 30 * 60000; // lecture automatique : pas de nouvel essai avant
export const getLogins = async () => (await chrome.storage.session.get(LOGINS).catch(() => ({})))[LOGINS] || [];
const setLogins = (change) => {
  const run = async () => { const l = await getLogins(); await chrome.storage.session.set({ [LOGINS]: change(l) || l }); };
  return globalThis.navigator?.locks ? navigator.locks.request('mia-logins', run) : run(); // Teams et Outlook en parallèle
};
const onApp = (login, tab) => workTab(login.kind).match.test(tab?.url || '');
export const loginLabel = (kind) => workTab(kind).label;

/** Invite l'utilisateur à se connecter : notification, et bandeau du panneau (qui lit miaLogins). `again` : déjà demandé ;
 * redit seulement si c'est lui qui vient d'agir, pas à chaque lecture automatique. */
export async function askLogin(kind, tabId, { again = false } = {}) {
  if (again && typeof document === 'undefined') return;
  if (!again) await setLogins((l) => [...l.filter((x) => x.kind !== kind), { kind, tabId, at: Date.now() }]);
  const label = loginLabel(kind);
  chrome.notifications.create(`${LOGIN_NOTE}${kind}`, {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), priority: 2, requireInteraction: true,
    title: `Reconnectez-vous à ${label}`, message: `Mia ne peut plus lire ${label} : la session a expiré. Cliquez pour ouvrir la page de connexion.`,
  }, () => void chrome.runtime.lastError);
}

/** L'utilisateur veut se connecter : page de connexion affichée, neuve si elle a pu expirer. Elle est désormais à lui. */
export async function showLogin(kind) {
  const login = (await getLogins()).find((l) => l.kind === kind);
  const { url } = workTab(kind);
  const [from] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  let tab = login?.tabId != null ? await chrome.tabs.get(login.tabId).catch(() => null) : null;
  if (tab && (signedOut(tab.url) || (!login.shown && Date.now() - login.at > STALE))) await chrome.tabs.update(tab.id, { url }).catch(() => {});
  if (tab) { if (!login.held) await untrack(tab.id); } else tab = await chrome.tabs.create({ url, active: true });
  await setLogins((l) => [...l.filter((x) => x.kind !== kind), { ...(login || { kind }), at: Date.now(), tabId: tab.id, shown: true, reopened: false, from: from?.id === tab.id ? login?.from : from?.id }]);
  chrome.notifications.clear(`${LOGIN_NOTE}${kind}`, () => void chrome.runtime.lastError);
  await showTab(tab.id);
}

/** Connexion en attente pour `kind` : { tabId, held, waiting, at } (`waiting` faux : elle vient d'être faite), ou null. */
export async function pendingLogin(kind) {
  const login = (await getLogins()).find((l) => l.kind === kind);
  if (!login) return null;
  const tab = login.tabId != null ? await chrome.tabs.get(login.tabId).catch(() => null) : null;
  // Onglet refermé : l'utilisateur s'est peut-être reconnecté ailleurs. Un nouvel essai le dira ; espacés s'ils sont automatiques.
  if (!tab) return typeof document === 'undefined' && Date.now() - login.at < RETRY ? { tabId: null, held: false, waiting: true, at: login.at } : null;
  return { tabId: tab.id, held: !!login.held, waiting: !onApp(login, tab), at: login.at };
}
export async function forgetLogin(kind) {
  await setLogins((l) => l.filter((x) => x.kind !== kind));
  chrome.notifications.clear(`${LOGIN_NOTE}${kind}`, () => void chrome.runtime.lastError);
}
/** Connecté : l'utilisateur retrouve l'onglet où il était ; resté sur « déconnecté », cet onglet rouvre l'application. */
async function goBack(login, tab) {
  if (!login?.shown || !tab.active || login.from == null) return;
  const from = await chrome.tabs.get(login.from).catch(() => null);
  if (from) await chrome.tabs.update(from.id, { active: true, ...(signedOut(from.url) ? { url: workTab(login.kind).url } : {}) }).catch(() => {});
}
/** Service worker, page chargée : l'onglet de connexion finit sur « déconnecté » → l'application y est rouverte, une seule fois par demande. */
export async function leaveSignedOut(tab) {
  if (!signedOut(tab.url) || !(await getLogins()).some((l) => l.tabId === tab.id && !l.reopened)) return;
  await wait(2000); // Microsoft termine la déconnexion, ou renvoie lui-même ailleurs
  const now = await chrome.tabs.get(tab.id).catch(() => null);
  if (!signedOut(now?.url)) return;
  let kind = null;
  await setLogins((l) => { for (const x of l) if (x.tabId === tab.id && !x.reopened) { x.reopened = true; kind = x.kind; } });
  if (kind) await chrome.tabs.update(tab.id, { url: workTab(kind).url }).catch(() => {});
}
/**
 * Fin de tâche : l'onglet attend-il encore une connexion ? Affiché à l'utilisateur, il lui est laissé ; sinon il est refermé
 * et la page de connexion se rouvrira au clic. @returns vrai si c'était un onglet de connexion
 */
export async function parkLogin(tabId) {
  const login = (await getLogins()).find((l) => l.tabId === tabId);
  if (!login || !(await pendingLogin(login.kind))?.waiting) return false;
  await setLogins((l) => { for (const x of l) if (x.tabId === tabId) Object.assign(x, { held: false, tabId: x.shown ? tabId : null }); });
  if (login.shown) await untrack(tabId); else await closeMiaTab(tabId);
  return true;
}
/** Service worker, page chargée : connexion faite et personne ne l'attend → l'onglet ouvert pour elle se referme. @returns l'application, ou null */
export async function loginDone(tab) {
  const mine = async () => (await getLogins()).find((l) => !l.held && (l.tabId === tab.id || l.tabId == null) && onApp(l, tab));
  if (!await mine() || await isMiaTab(tab)) return null; // un onglet de travail de Mia passe par l'application avant d'être renvoyé
  await wait(3000); // la session finit de s'enregistrer, ou la page repart vers la connexion
  const login = await mine();
  const now = await chrome.tabs.get(tab.id).catch(() => null);
  if (!login || !now || !onApp(login, now)) return null;
  await forgetLogin(login.kind);
  if (login.tabId === tab.id) { await goBack(login, now); await closeMiaTab(tab.id); }
  return login.kind;
}

// Groupe d'onglets de la tâche en cours (« Mia · To-do »…), replié : il dit ce que Mia fait et n'occupe qu'une pastille. Chrome retire le groupe quand ses onglets sont refermés.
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
    await chrome.tabGroups.update(groupId, { title, color: 'purple', collapsed: true });
  } catch { /* groupe impossible (fenêtre d'application…) : l'onglet reste où il est */ }
}

export const openedWorkTabs = () => new Set(opened.keys());

/**
 * Referme les onglets ouverts par Mia ; ne touche à aucun autre. Connexion encore demandée : voir parkLogin.
 * `since` : onglets déjà ouverts avant la tâche (`openedWorkTabs`), laissés à celle qui s'en sert.
 */
export async function closeOpenedWorkTabs({ since } = {}) {
  await Promise.all([...opened.keys()].filter((id) => !since?.has(id)).map(async (id) => {
    if (!await parkLogin(id)) await closeMiaTab(id);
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
    if (login?.waiting) {
      if (login.tabId != null) { opened.set(login.tabId, kind); await askLogin(kind, login.tabId, { again: true }); }
      return { tab: null, opened: true, login: true, tabId: login.tabId };
    }
    if (login && login.tabId != null) { opened.set(login.tabId, kind); await track(login.tabId); await forgetLogin(kind); }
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
  if (!kind || await isMiaTab(tab)) return { tab };
  if (tab.active && groupTitle === CHAT) {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (win?.id === tab.windowId) return { tab };
  }
  return ensureWorkTab(kind);
}

/** Ouvre un nouvel onglet `kind`. `keep` : suivi au long cours, à refermer par l'appelant (`closeMiaTab`). */
export async function openWorkTab(kind, { title, keep = false, url: at } = {}) {
  const { url, match } = workTab(kind);
  const tab = await openHidden(at || url, { title }); // `at` : une page précise de l'application (lien d'un message Teams)
  if (keep) kept.add(tab.id);
  if (!keep) opened.set(tab.id, kind);
  const signIn = async () => { if (!keep) await askLogin(kind, tab.id); return { tab: null, opened: true, login: true, tabId: tab.id }; };
  for (let i = 0, asks = 0; i < 30; i++) {
    await wait(1000);
    const now = await chrome.tabs.get(tab.id).catch(() => null);
    if (!now) { opened.delete(tab.id); return null; }
    // Trois secondes sur l'application, sans être renvoyé vers la connexion.
    if (now.status === 'complete' && match.test(now.url || '')) {
      await wait(3000);
      const still = await chrome.tabs.get(tab.id).catch(() => null);
      if (!still || !match.test(still.url || '')) continue;
      if ((await getLogins()).some((l) => l.kind === kind && !l.shown)) await forgetLogin(kind); // reconnecté ailleurs
      return { tab: still, opened: true };
    }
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
      const login = (await getLogins()).find((l) => l.tabId === tabId);
      await forgetLogin(kind);
      await goBack(login, now); // il reprend ce qu'il faisait, Mia continue en arrière-plan
      await track(tabId);
      await wait(3000);
      return true;
    }
    await wait(1000);
  }
  return false;
}
