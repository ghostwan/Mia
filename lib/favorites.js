// Favoris rapides (réglage experimental.favorites, nom historique) : des favoris gérés par Mia, et en option ceux de Chrome, qu'on ouvre
// en tapant quelques lettres de leur titre ou de leur adresse, sans passer par un chat.
// Stockage local, synchronisé (mergeFavorites de lib/sync.js) : clé « favorites » = [{ id, title, url, addedAt,
// updatedAt, opens, lastOpened }] ; updatedAt absent (ancien format) = addedAt ; une suppression laisse une trace
// dans « tombstones » pour ne pas revenir d'un autre ordinateur.

import { locked, withTombstones, stampOf } from './lock.js';
import { allConversations } from './oldchats.js';

export const favoritesEnabled = (settings) => !!settings?.experimental?.favorites;

export async function getFavorites() {
  const { favorites = [] } = await chrome.storage.local.get('favorites');
  return favorites;
}
const save = (favorites) => chrome.storage.local.set({ favorites });

const sameUrl = (a, b) => String(a || '').replace(/\/$/, '') === String(b || '').replace(/\/$/, '');
export const isFavorite = async (url) => (await getFavorites()).some((f) => sameUrl(f.url, url));

export const addFavorite = locked(async ({ title, url }) => {
  if (!/^https?:\/\//.test(url || '')) throw new Error('Seules les pages web (http, https) peuvent être ajoutées aux favoris.');
  const list = await getFavorites();
  if (list.some((f) => sameUrl(f.url, url))) return list;
  const now = Date.now();
  const next = [{ id: crypto.randomUUID(), title: String(title || url).trim().slice(0, 200), url, addedAt: now, updatedAt: now, opens: 0, lastOpened: 0 }, ...list];
  await save(next);
  return next;
});
export const removeFavorite = locked(async (idOrUrl) => {
  const list = await getFavorites();
  const gone = (f) => f.id === idOrUrl || sameUrl(f.url, idOrUrl);
  const removed = list.filter(gone);
  if (!removed.length) return;
  const tombstones = await withTombstones(removed.map((f) => ({ id: f.id, stamp: stampOf(f) })));
  await chrome.storage.local.set({ favorites: list.filter((f) => !gone(f)), tombstones });
});
export const renameFavorite = locked(async (id, title) => {
  await save((await getFavorites()).map((f) => (f.id === id ? { ...f, title: String(title || f.title).trim().slice(0, 200), updatedAt: Date.now() } : f)));
});
/** Compte une ouverture : les favoris les plus utilisés remontent dans les suggestions. */
export const recordOpen = locked(async (url) => {
  const list = await getFavorites();
  if (!list.some((f) => sameUrl(f.url, url))) return; // pas un favori de Mia : rien à écrire (ni à synchroniser)
  const now = Date.now();
  await save(list.map((f) => (sameUrl(f.url, url) ? { ...f, opens: (f.opens || 0) + 1, lastOpened: now, updatedAt: now } : f)));
});

// Chemin d'un dossier de favoris Chrome : identifiant de la racine (« 1 » barre de favoris, « 2 » autres favoris,
// « 3 » favoris sur mobile : stables d'un appareil à l'autre, contrairement à leur nom traduit) puis titres des
// sous-dossiers. Clé = chemin joint par « / » échappé, pour comparer facilement.
const folderKey = (path) => path.map((p) => String(p).replace(/\\/g, '\\\\').replace(/\//g, '\\/')).join('/');
const inFolders = (key, selected) => !selected.length || selected.some((s) => key === s || key.startsWith(`${s}/`));

function walkTree(tree, onFolder, onBookmark) {
  const walk = (nodes, path, depth) => {
    for (const n of nodes || []) {
      if (n.url) { onBookmark?.(n, path); continue; }
      if (!n.children) continue;
      const p = path ? [...path, n.title || ''] : [n.id];
      onFolder?.(n, p, depth);
      walk(n.children, p, depth + 1);
    }
  };
  for (const root of tree || []) walk(root.children, null, 0);
}

/** Dossiers des favoris de Chrome, dans l'ordre de l'arbre : [{ key, title, label (chemin lisible), depth }]. */
export async function chromeFolders() {
  if (!chrome.bookmarks?.getTree) return [];
  const out = [];
  const labels = new Map();
  walkTree(await chrome.bookmarks.getTree(), (n, path, depth) => {
    const key = folderKey(path);
    const title = n.title || '(sans nom)';
    const label = depth ? `${labels.get(folderKey(path.slice(0, -1)))} › ${title}` : title;
    labels.set(key, label);
    out.push({ key, title, label, depth });
  });
  return out;
}

/** Favoris de Chrome, si l'option est cochée et l'autorisation accordée ; limités aux dossiers choisis s'il y en a. */
async function chromeBookmarks(folders = []) {
  if (!chrome.bookmarks?.getTree) return [];
  const keys = new Set();
  const marks = [];
  walkTree(await chrome.bookmarks.getTree(), (n, path) => keys.add(folderKey(path)), (n, path) => {
    if (/^https?:\/\//.test(n.url) && path) marks.push({ n, path, key: folderKey(path) });
  });
  // Dossiers renommés ou supprimés depuis : ignorés (s'il n'en reste aucun, tous les favoris sont proposés).
  const selected = folders.filter((k) => keys.has(k));
  return marks.filter((m) => inFolders(m.key, selected)).map(({ n, path }) => (
    { id: `chrome:${n.id}`, title: n.title || n.url, url: n.url, folder: path.length > 1 ? path[path.length - 1] : '', chrome: true }));
}

/** Où se trouve une suggestion, pour la confirmation de suppression. */
export const suggestionHome = (fav) => (fav.auto ? 'vos favoris automatiques' : fav.site ? 'vos suggestions' : fav.history ? "l'historique de Chrome" : fav.chrome ? 'vos favoris Chrome' : 'vos favoris Mia');

/** Supprime une suggestion à sa source : historique de Chrome (toutes les visites), favori de Chrome ou de Mia. */
export async function deleteSuggestion(fav) {
  if (fav.auto || fav.site) return forgetShortcut(fav.url); // accueil deviné : rien à effacer dans Chrome, il est oublié
  if (fav.history) return chrome.history.deleteUrl({ url: fav.url });
  if (fav.chrome) return chrome.bookmarks.remove(String(fav.id).replace(/^chrome:/, ''));
  return removeFavorite(fav.url);
}

// Premiers segments d'adresse qui mènent à un élément précis (ticket, produit, vidéo…), pas à l'accueil d'une appli.
const ITEM_SEGMENTS = new Set(['browse', 'issues', 'issue', 'pull', 'pulls', 'merge_requests', 'commit', 'blob', 'tree', 'd', 'dp', 'gp', 'p', 'c', 'r', 't', 'watch', 'chat', 'item', 'product', 'products', 'questions', 'status', 'search']);

/** Pages de l'historique de navigation correspondant à la saisie (si l'option est cochée). */
async function historyPages(query) {
  if (!chrome.history?.search) return [];
  const [items, shortcuts] = await Promise.all([chrome.history.search({ text: query, startTime: 0, maxResults: 50 }), getShortcuts()]);
  const pages = items.filter((h) => /^https?:\/\//.test(h.url || ''));
  // Accueil deviné supprimé par l'utilisateur : plus proposé (mémorisé avec les favoris automatiques, clé « shortcuts »).
  const home = siteHome(pages, query).filter((f) => !Object.entries(shortcuts).some(([u, s]) => s.hidden && sameUrl(u, f.url)));
  return [...home, ...pages.map((h) => ({ id: `hist:${h.id}`, title: h.title || h.url, url: h.url, lastOpened: h.lastVisitTime || 0, visits: h.visitCount || 0, history: true }))];
}

/**
 * Page d'accueil du site cherché, déduite de l'historique : sans elle, seules des pages précises (commandes,
 * articles…) sont proposées. Le site est reconnu à son nom (« amazon » → amazon.fr) ou, à défaut, à un mot commun
 * aux titres de plusieurs de ses pages (« confl » → « … - Confluence » sur exemple.atlassian.net, ouvert sur /wiki/).
 */
export function siteHome(pages, query) {
  const q = fold(query).trim().replace(/^www\./, '');
  if (q.length < 2) return [];
  const sites = new Map();
  for (const h of pages) {
    let u; try { u = new URL(h.url); } catch { continue; }
    const host = u.hostname.replace(/^www\./, '');
    const byName = fold(host).split('.').slice(0, -1).some((label) => label.startsWith(q)) || fold(host).startsWith(q);
    // Nom du site en fin de titre (« … - Confluence », « … | GitHub », ou titre seul « Confluence ») : pas n'importe
    // quel mot (« 49 » d'un numéro de sprint).
    const t = String(h.title || '').trim();
    const suffix = byName ? '' : (/\s[-–—|·]\s([^-–—|·]+)$/.exec(t)?.[1] || (/\s[-–—|·]\s/.test(t) ? '' : t)).trim();
    const word = suffix && /\p{L}/u.test(q) && fold(suffix).split(/[^a-z0-9]+/).some((w) => w.startsWith(q)) ? suffix : '';
    if (!byName && !word) continue;
    const s = sites.get(host) || { host, origin: u.origin, byName: false, pages: 0, visits: 0, last: 0, words: new Map(), segs: new Map() };
    s.byName ||= byName;
    s.pages++;
    s.visits += h.visitCount || 1;
    s.last = Math.max(s.last, h.lastVisitTime || 0);
    if (word) s.words.set(word, (s.words.get(word) || 0) + 1);
    const seg = u.pathname.split('/').filter(Boolean)[0] || '';
    s.segs.set(seg, (s.segs.get(seg) || 0) + 1);
    sites.set(host, s);
  }
  // Reconnu au nom d'abord ; par les titres, il faut au moins deux pages (pas un article isolé).
  const top = [...sites.values()].filter((s) => s.byName || s.pages >= 2)
    .sort((a, b) => b.byName - a.byName || b.visits - a.visits || b.last - a.last)[0];
  // Sinon, racine d'un chemin dont un segment commence par la saisie (« mia-data » → github.com/moi/mia-data) :
  // déjà visitée, ou commune à au moins deux pages. Avant le nom en fin de titre, plus vague.
  if (!top?.byName) {
    const roots = new Map();
    for (const h of /\p{L}/u.test(q) ? pages : []) {
      let u; try { u = new URL(h.url); } catch { continue; }
      const segs = u.pathname.split('/').filter(Boolean);
      const i = segs.findIndex((s) => { try { return fold(decodeURIComponent(s)).startsWith(q); } catch { return false; } });
      if (i < 0) continue;
      const url = `${u.origin}/${segs.slice(0, i + 1).join('/')}`;
      const r = roots.get(url) || { url, pages: 0, visits: 0, last: 0, title: '' };
      r.pages++;
      r.visits += h.visitCount || 1;
      r.last = Math.max(r.last, h.lastVisitTime || 0);
      if (sameUrl(h.url, url)) r.title = h.title || '';
      roots.set(url, r);
    }
    const root = [...roots.values()].filter((r) => r.title || r.pages >= 2).sort((a, b) => b.visits - a.visits || b.last - a.last)[0];
    if (root) {
      const label = root.title || decodeURIComponent(new URL(root.url).pathname.slice(1));
      return [{ id: `site:${root.url}`, title: label, url: root.url, lastOpened: root.last, history: true, site: true }];
    }
  }
  if (!top) return [];
  const most = (map) => [...map.entries()].sort((a, b) => b[1] - a[1])[0];
  let path = '/';
  if (!top.byName) {
    const [seg, n] = most(top.segs);
    if (seg && n === top.pages && !ITEM_SEGMENTS.has(seg.toLowerCase())) path = `/${seg}/`;
  }
  const title = top.byName ? top.host : most(top.words)[0];
  return [{ id: `site:${top.host}`, title, url: `${top.origin}${path}`, lastOpened: top.last, history: true, site: true }];
}

export const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Score d'un favori pour une saisie : début de titre > début d'un mot > sous-chaîne > adresse > lettres dans
 * l'ordre (« gml » trouve « Gmail »). 0 : ne correspond pas.
 */
export function matchScore(fav, query) {
  const q = fold(query).trim();
  if (!q) return 0;
  if (fav.site) return 95; // page d'accueil d'un site de l'historique : avant ses pages précises
  const title = fold(fav.title);
  const host = fold((() => { try { return new URL(fav.url).hostname.replace(/^www\./, ''); } catch { return fav.url; } })());
  let score = 0;
  if (title.startsWith(q)) score = 100;
  else if (title.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) score = 80;
  else if (title.includes(q)) score = 60;
  else if (host.startsWith(q)) score = 55;
  else if (fold(fav.url).includes(q)) score = 40;
  else {
    let i = 0;
    for (const c of title) if (c === q[i]) i++;
    if (i === q.length && q.length >= 2) score = 20;
  }
  if (!score) return 0;
  // L'historique passe après les favoris à pertinence égale ; les pages souvent visitées y remontent un peu.
  if (fav.history) return score - 10 + Math.min(10, Math.floor((fav.visits || 0) / 3));
  return score + Math.min(15, (fav.opens || 0) * 2) + (fav.chrome ? 0 : 5);
}

/**
 * Anciennes conversations de Mia correspondant à la saisie : titre d'abord, puis contenu des messages
 * (extrait autour du passage trouvé). Rien n'est envoyé au modèle.
 */
export async function searchConversations(query, { limit = 3, exclude = '' } = {}) {
  const q = fold(query).trim();
  if (q.length < 2) return [];
  const out = [];
  for (const c of await allConversations()) { // anciennes, gardées dans le dépôt : par leur titre
    if (c.id === exclude || !(c.messages?.length || c.old)) continue;
    let score = matchScore({ title: c.title || '', url: '' }, query);
    let snippet = '';
    if (!score) {
      for (const m of c.messages) {
        const text = String(m.text || '').replace(/\s+/g, ' ');
        const i = fold(text).indexOf(q);
        if (i < 0) continue;
        score = 30;
        snippet = `${i > 20 ? '…' : ''}${text.slice(Math.max(0, i - 20), i + q.length + 50).trim()}`;
        break;
      }
    }
    if (score) out.push({ conv: c, score: score - 15, snippet, lastOpened: c.updatedAt || 0 });
  }
  return out.sort((a, b) => b.score - a.score || b.lastOpened - a.lastOpened).slice(0, limit);
}

/**
 * Moteurs de la ligne « Rechercher « … » » des favoris rapides. « chrome » : le moteur par défaut de Chrome
 * (API search, qui ne donne pas son nom) ; les autres : adresse de recherche.
 */
export const SEARCH_ENGINES = {
  chrome: { name: 'Moteur de Chrome' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  qwant: { name: 'Qwant', url: 'https://www.qwant.com/?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
};
/** Moteur choisi (réglage absent ou inconnu : celui de Chrome). */
export const searchEngine = (settings) => SEARCH_ENGINES[settings?.favorites?.engine] ? settings.favorites.engine : 'chrome';
/**
 * Ligne « Aller sur le site » pour un site jamais visité : la saisie est un seul mot (« facebook ») ou une adresse
 * (« facebook.com »). Un mot ouvre le premier résultat de DuckDuckGo (commande !ducky : facebook.com,
 * leboncoin.fr…), envoyé seulement si la ligne est choisie. null : rien à proposer (phrase, ou site déjà suggéré).
 */
export function goToSite(query, suggested = []) {
  const q = String(query || '').trim();
  if (!q || /\s/.test(q) || q.length > 60) return null;
  const domain = /^(https?:\/\/)?([\p{L}\d-]+\.)+[a-z]{2,}(\/\S*)?$/iu.test(q) ? q.replace(/^(?!https?:\/\/)/i, 'https://') : '';
  if (domain) return { label: `Aller sur ${q.replace(/^https?:\/\//i, '')}`, sub: 'Adresse', url: domain };
  if (!/^[\p{L}][\p{L}\d-]{2,}$/u.test(q)) return null; // un mot d'au moins 3 caractères, commençant par une lettre
  const f = fold(q);
  // Site déjà proposé : par son nom, ou en accueil deviné / favori automatique (« confl » → Confluence).
  if (suggested.some((s) => s.site || s.auto || fold(hostOf(s.url || '')).split('.').some((label) => label.startsWith(f)))) return null;
  return { label: `Aller sur le site « ${q} »`, sub: 'Premier résultat DuckDuckGo', url: `https://duckduckgo.com/?q=${encodeURIComponent(`!ducky ${q}`)}` };
}

// Mots seuls qui commencent une conversation, pas un nom de site.
const CHAT_WORDS = new Set(['bonjour', 'bonsoir', 'salut', 'coucou', 'hello', 'hi', 'hey', 'merci', 'thanks', 'ok', 'oui', 'non',
  'yes', 'no', 'aide', 'help', 'test', 'resume', 'explique', 'traduis', 'continue', 'pourquoi', 'comment', 'quoi', 'quand', 'qui', 'ou']);

/**
 * Intention probable de la saisie, pour présélectionner une suggestion (Entrée l'ouvre) : 'fav' = la première
 * suggestion correspond nettement (favori automatique, accueil de site, titre ou nom de site qui commence par la
 * saisie) ; 'site' = un mot seul ou une adresse, sans suggestion nette (« qonto ») ; null = une question pour Mia
 * (phrase de plus de deux mots, point d'interrogation, mot de conversation).
 */
export function guessIntent(query, found = []) {
  const q = String(query || '').trim();
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 2 || /[?¿]/.test(q)) return null;
  const f = fold(q);
  const first = found[0];
  if (first && (first.auto || first.site || fold(first.title).startsWith(f)
    || fold(hostOf(first.url || '')).split('.').some((label) => label.startsWith(f)))) return 'fav';
  if (words.length === 1 && !CHAT_WORDS.has(f)) return 'site';
  return null;
}

/** Adresse de recherche de la saisie, ou '' pour le moteur de Chrome (à ouvrir par chrome.search.query). */
export function searchUrl(query, settings) {
  const e = SEARCH_ENGINES[searchEngine(settings)];
  return e.url ? e.url + encodeURIComponent(query) : '';
}

// ---------- ⌘ / Ctrl + Entrée dans le chat (réglage ctrlEnter) ----------

/** Adresse libre avec %s à la place du texte, https:// ajouté au besoin ; '' si elle ne convient pas (pas de %s, ou %s dans le nom du site). */
export function searchTemplate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  if (!/^https?:\/\/[^/?#%\s]+[/?#]\S*$/i.test(url) || !url.includes('%s')) return '';
  try { return new URL(url.replaceAll('%s', 'x')).hostname ? url : ''; } catch { return ''; }
}
/** Destination choisie : 'mia' (comme Entrée ; aussi pour une adresse libre absente ou invalide), un moteur ou 'custom'. */
export function ctrlEnterTo(settings) {
  const to = settings?.ctrlEnter?.to;
  if (to === 'custom') return searchTemplate(settings.ctrlEnter.url) ? 'custom' : 'mia';
  return SEARCH_ENGINES[to] ? to : 'mia';
}
/** Adresse à ouvrir pour ce texte, ou '' pour le moteur de Chrome (chrome.search.query). */
export function ctrlEnterUrl(text, settings) {
  const to = ctrlEnterTo(settings);
  const q = encodeURIComponent(text);
  return to === 'custom' ? searchTemplate(settings.ctrlEnter.url).replaceAll('%s', () => q) : (SEARCH_ENGINES[to]?.url || '') && SEARCH_ENGINES[to].url + q;
}

// ---------- Favoris automatiques (réglage favorites.auto) ----------
// Deux signaux, sans rien envoyer au modèle :
// 1. Raccourcis appris : la suggestion ouverte après avoir tapé « ama » est retenue pour « ama » (et ce qui le
//    commence). Clé locale synchronisée « shortcuts » = { [url]: { title, keys: { saisie: nombre }, at, hidden? } }.
// 2. Sites tapés à la main dans la barre d'adresse (typedCount ≥ 2 dans l'historique de Chrome) : par site, la page
//    la plus tapée (souvent la page d'entrée : le tableau Jira plutôt que la racine).
export const autoEnabled = (settings) => !!settings?.favorites?.auto;
const SHORTCUTS_MAX = 300;
const KEYS_MAX = 20;

export async function getShortcuts() {
  const { shortcuts = {} } = await chrome.storage.local.get('shortcuts');
  return shortcuts;
}

/** Retient l'adresse ouverte pour la saisie tapée. */
export const learnShortcut = locked(async (query, { url, title }) => {
  const q = fold(query).trim();
  if (q.length < 2 || q.length > 40 || !/^https?:\/\//.test(url || '')) return;
  const all = await getShortcuts();
  const key = Object.keys(all).find((u) => sameUrl(u, url)) || url;
  const cur = all[key] || { title: '', keys: {} };
  const keys = { ...cur.keys, [q]: (cur.keys?.[q] || 0) + 1 };
  const kept = Object.entries(keys).sort((a, b) => b[1] - a[1]).slice(0, KEYS_MAX);
  all[key] = { title: String(title || cur.title || url).slice(0, 200), keys: Object.fromEntries(kept), at: Date.now() };
  // Les moins récents partent au-delà de la limite.
  const entries = Object.entries(all).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, SHORTCUTS_MAX);
  await chrome.storage.local.set({ shortcuts: Object.fromEntries(entries) });
});

/** « Supprimer » un favori automatique ou un accueil de site deviné : oublié, et plus jamais proposé depuis l'historique. */
export const forgetShortcut = locked(async (url) => {
  const all = await getShortcuts();
  for (const u of Object.keys(all)) if (sameUrl(u, url)) delete all[u];
  all[url] = { title: '', keys: {}, at: Date.now(), hidden: true };
  await chrome.storage.local.set({ shortcuts: all });
});

// Pages tapées à la main : lues une fois par minute au plus (l'historique entier à chaque touche serait lent).
let typedCache = { at: 0, items: [] };
async function typedPages() {
  if (!chrome.history?.search) return [];
  if (Date.now() - typedCache.at < 60000) return typedCache.items;
  const items = await chrome.history.search({ text: '', startTime: Date.now() - 180 * 86400000, maxResults: 5000 });
  // Au moins deux fois : une page choisie une fois dans l'autocomplétion de Chrome compte aussi comme « tapée ».
  typedCache = { at: Date.now(), items: items.filter((h) => h.typedCount >= 2 && /^https?:\/\//.test(h.url || '')) };
  return typedCache.items;
}
export const resetTypedCache = () => { typedCache = { at: 0, items: [] }; };

/** Le nom du site (ou le titre) commence par la saisie : « ama » → amazon.fr, « jira » → jira.exemple.com. */
function strongMatch(url, title, q) {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return false; }
  return fold(host).split('.').some((label) => label.startsWith(q)) || fold(title).split(/[^a-z0-9]+/).some((w) => w && w.startsWith(q));
}

/** Favoris automatiques pour une saisie, les plus probables d'abord (2 au plus). */
export async function autoFavorites(query, { limit = 2 } = {}) {
  const q = fold(query).trim();
  if (q.length < 2) return [];
  const all = await getShortcuts();
  const hidden = Object.entries(all).filter(([, s]) => s.hidden).map(([u]) => u);
  const out = [];
  // 1. Raccourcis appris : une saisie déjà utilisée qui commence par ce qui est tapé (ou l'inverse : « amazon »
  //    tapé en entier après avoir appris « ama »), pondérée par le nombre de fois.
  for (const [url, s] of Object.entries(all)) {
    if (s.hidden) continue;
    let n = 0;
    for (const [k, c] of Object.entries(s.keys || {})) if (k.startsWith(q) || (q.startsWith(k) && strongMatch(url, s.title, q))) n += c;
    if (n) out.push({ id: `auto:${url}`, title: s.title || url, url, lastOpened: s.at || 0, auto: true, learned: true, weight: 1000 + n });
  }
  // 2. Sites tapés à la main : par site, la page la plus tapée.
  const bySite = new Map();
  for (const h of await typedPages().catch(() => [])) {
    if (hidden.some((u) => sameUrl(u, h.url)) || !strongMatch(h.url, h.title || '', q)) continue;
    let host; try { host = new URL(h.url).hostname; } catch { continue; }
    const cur = bySite.get(host);
    if (!cur || h.typedCount > cur.typedCount || (h.typedCount === cur.typedCount && h.lastVisitTime > cur.lastVisitTime)) bySite.set(host, h);
  }
  for (const h of bySite.values()) {
    out.push({ id: `auto:${h.url}`, title: h.title || h.url, url: h.url, lastOpened: h.lastVisitTime || 0, auto: true, weight: h.typedCount });
  }
  const seen = new Set();
  return out.sort((a, b) => b.weight - a.weight || b.lastOpened - a.lastOpened)
    .filter((f) => { const u = f.url.replace(/\/$/, ''); if (seen.has(u)) return false; seen.add(u); return true; })
    .slice(0, limit);
}

/** Meilleurs favoris pour une saisie (Mia d'abord, puis Chrome et l'historique si activés ; sans doublon d'adresse). */
export async function searchFavorites(query, settings, { limit = 6 } = {}) {
  const auto = autoEnabled(settings) ? await autoFavorites(query).catch(() => []) : [];
  const mine = settings?.favorites?.mia !== false ? await getFavorites() : [];
  const fromChrome = settings?.favorites?.chrome ? await chromeBookmarks(settings.favorites.chromeFolders || []).catch(() => []) : [];
  const fromHistory = settings?.favorites?.history ? await historyPages(query).catch(() => []) : [];
  const seen = new Set(auto.map((f) => f.url.replace(/\/$/, '')));
  // Favoris automatiques en tête (déjà triés), puis favoris (de Mia ou de Chrome), toujours avant l'historique ; dans l'historique, une seule page par titre et
  // par site (la plus récente) : dix conversations « Claude » sur claude.ai ne se distinguent pas.
  const rest = [...mine, ...fromChrome, ...fromHistory]
    .map((f) => ({ ...f, score: matchScore(f, query) }))
    .filter((f) => f.score > 0)
    .sort((a, b) => !!a.history - !!b.history || b.score - a.score || (b.lastOpened || 0) - (a.lastOpened || 0))
    .filter((f) => {
      const url = f.url.replace(/\/$/, ''), page = `${fold(f.title)}|${hostOf(f.url)}`;
      if (seen.has(url) || (f.history && seen.has(page))) return false;
      seen.add(url); seen.add(page);
      return true;
    })
    .slice(0, limit - auto.length);
  return [...auto, ...rest];
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

/**
 * Adresse courte pour une suggestion : site et chemin, sans paramètres ; les identifiants (longs, hexadécimaux)
 * sont remplacés par « … » (« claude.ai/chat/… »), et le chemin est coupé au-delà de trois segments.
 */
export function shortUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean)
      .map((p) => (p.length > 24 || /^[\da-f-]{12,}$/i.test(p) || /\d{5,}/.test(p) ? '…' : decodeURIComponent(p)));
    const path = parts.slice(0, 3).join('/') + (parts.length > 3 ? '/…' : '');
    return `${hostOf(url)}${path ? `/${path}` : ''}`.replace(/(\/…)+/g, '/…');
  } catch { return url; }
}
