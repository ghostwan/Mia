// Icône et nom d'un onglet choisis par l'utilisateur, à la place de ceux du site. L'icône est dessinée comme celle d'une
// conversation (lib/convicon.js), pour une page précise ou tout un site ; le nom vaut pour une page.
// Stockage local, synchronisé (mergeState de lib/sync.js, tabmarks.json du dépôt) : clé « tabMarks » = [{ id, key, svg?, text?,
// color?, name?, updatedAt }]. key = « page:<adresse> » ou « site:<hôte> », id = « tab:<key> » : la même page choisie sur deux
// ordinateurs ne fait qu'un élément. Le tracé est revalidé (cleanIcon) à chaque pose : il peut venir d'un autre ordinateur.
import { locked } from './lock.js';
import { badgeUrl, cleanIcon, iconText } from './convicon.js';
import { colorHex } from './colors.js';
import { hostRequest } from './host.js';

export const canMark = (url) => /^https?:\/\//.test(url || '');
/** Clés d'une adresse, de la plus précise à la plus large. L'ancre ne compte que si elle fait office d'adresse (#/…, #!…). */
export function iconKeys(url) {
  if (!canMark(url)) return [];
  const u = new URL(url);
  return [`page:${/^#[!/]/.test(u.hash) ? u.href : u.href.split('#')[0]}`, `site:${u.host}`];
}
export async function getTabMarks() {
  const { tabMarks } = await chrome.storage.local.get('tabMarks');
  return Array.isArray(tabMarks) ? tabMarks : [];
}
/** Icône choisie pour une adresse (la page d'abord, puis le site), au tracé validé, ou null. */
export function iconFor(list, url) {
  for (const key of iconKeys(url)) {
    const found = list.find((i) => i?.key === key);
    const svg = found && cleanIcon(found.svg);
    if (svg) return { ...found, svg, site: key.startsWith('site:') };
  }
  return null;
}

export const TAB_NAME_MAX = 120;
const tabName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, TAB_NAME_MAX);
/** Nom choisi pour une page, ou ''. */
export const nameFor = (list, url) => tabName(list.find((i) => i?.key === iconKeys(url)[0])?.name);

/** Modifie des éléments par clé (`{ [key]: champs }`, null ou '' efface un champ) ; un élément vidé est supprimé, avec sa trace. */
const patch = locked(async (changes) => {
  const list = await getTabMarks();
  const { tombstones = {} } = await chrome.storage.local.get('tombstones');
  const now = Date.now();
  const kept = list.filter((i) => !Object.hasOwn(changes, i.key));
  for (const [key, fields] of Object.entries(changes)) {
    const old = list.find((i) => i.key === key);
    const next = Object.fromEntries(Object.entries({ ...old, ...fields, id: `tab:${key}`, key, updatedAt: now }).filter(([, v]) => v !== null && v !== '' && v !== undefined));
    if (next.svg || next.name) kept.unshift(next); else if (old) tombstones[next.id] = now;
  }
  await chrome.storage.local.set({ tabMarks: kept, tombstones });
});
const NO_ICON = { svg: null, text: null, color: null };

/** Enregistre l'icône d'une page, ou de tout son site (`site`) ; l'icône propre à cette page cède alors la place. */
export async function saveTabIcon(url, { svg, text = '', color = null, site = false }) {
  const [page, host] = iconKeys(url);
  const clean = cleanIcon(svg);
  if (!page || !clean) throw new Error('Cette icône ne peut pas être posée sur cette page.');
  const icon = { svg: clean, text: iconText(text), color };
  await patch(site ? { [host]: icon, [page]: NO_ICON } : { [page]: icon });
}
/** Retire l'icône en vigueur sur cette adresse ; rend false s'il n'y en a pas. */
export async function removeTabIcon(url) {
  const found = iconFor(await getTabMarks(), url);
  if (found) await patch({ [found.key]: NO_ICON });
  return !!found;
}
/** Nomme une page ('' : rend le titre du site). */
export async function saveTabName(url, name) {
  const [page] = iconKeys(url);
  if (!page) throw new Error('Cet onglet ne peut pas être renommé.');
  await patch({ [page]: { name: tabName(name) } });
}

/** Image de l'icône d'un onglet. `path` déjà validé. */
export const tabIconUrl = (path, color) => badgeUrl({ path }, colorHex(color));

// Site qui interdit les images intégrées (Content-Security-Policy) : Chrome accepte quand même celles d'une extension. L'hôte
// natif écrit donc l'image dans icons/onglets/ du dossier de Mia, propre à l'ordinateur et recréée d'après l'icône synchronisée.
const FILES = 'icons/onglets/';
const RETRY = 5 * 60000;
const failed = new Map(); // empreinte → heure de l'échec : pas d'hôte lancé à chaque page ouverte
const readable = (url) => fetch(url).then((r) => r.ok, () => false);
/** Adresse de l'image dans le dossier de Mia, écrite au besoin ; '' sans hôte natif, ou s'il est lié à une autre copie de Mia. */
async function iconFile(dataUrl) {
  const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(svg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const url = chrome.runtime.getURL(`${FILES}${hash}.svg`);
  if (await readable(url)) return url;
  if (Date.now() - (failed.get(hash) || 0) < RETRY) return '';
  const { settings } = await chrome.storage.local.get('settings');
  // Dossier d'où l'hôte est lancé, sinon celui du dépôt indiqué dans les réglages.
  for (const dir of new Set(['', String(settings?.selfImprove?.dir || '').trim()])) {
    await hostRequest('tabIcon', { dir, svg }, 8000).catch(() => {});
    if (await readable(url)) return url;
  }
  failed.set(hash, Date.now());
  return '';
}

/**
 * Exécutée dans la page : pose l'icône (`href`) et le nom (`name`), ou rend ceux du site (null, ''). Les liens d'icône et le
 * titre du site sont mis de côté (attributs data-mia-rel, data-mia-title), pas perdus. Un site qui les change ensuite
 * (compteur de Gmail, Teams…) est rattrapé.
 */
export function markPage(href, name) {
  globalThis.__miaMarks?.disconnect();
  globalThis.__miaMarks = null;
  const { head } = document;
  if (!head) return;
  const own = () => [...document.querySelectorAll('link[data-mia-icon]')];
  const titleNode = () => document.querySelector('head > title');

  const giveBack = () => {
    const mine = own();
    const off = [...document.querySelectorAll('link[data-mia-rel]')];
    mine.forEach((l) => l.remove());
    for (const l of off) { l.rel = l.getAttribute('data-mia-rel'); l.removeAttribute('data-mia-rel'); }
    // Site sans lien d'icône : Chrome ne revient à /favicon.ico que si on le lui dit.
    if (mine.length && !off.length) head.append(Object.assign(document.createElement('link'), { rel: 'icon', href: '/favicon.ico' }));
  };
  // Refus déjà constaté dans cette page : l'image intégrée n'est pas retentée. Le service worker rend son fichier, ou ''.
  const wanted = href;
  const useFile = () => {
    href = null;
    chrome.runtime.sendMessage({ type: 'mia:tab-icon-blocked', icon: wanted }).catch(() => '').then((file) => {
      if (globalThis.__miaIcon !== wanted) return; // icône changée ou retirée entre-temps
      if (file) { href = file; applyIcon(); } else giveBack();
    });
  };
  const blocked = !!href && !!globalThis.__miaBlocked;
  globalThis.__miaIcon = wanted;
  globalThis.__miaRefused = useFile;
  if (!href) giveBack();
  const kept = titleNode();
  if (!name && kept?.hasAttribute('data-mia-title')) {
    // Titre changé par le site entre-temps (navigation interne) : c'est le sien qui reste.
    if (document.title === kept.getAttribute('data-mia-name')) document.title = kept.getAttribute('data-mia-title');
    kept.removeAttribute('data-mia-title');
    kept.removeAttribute('data-mia-name');
  }
  if (!wanted && !name) return;

  const applyIcon = () => {
    for (const l of document.querySelectorAll('link[rel~="icon" i]:not([data-mia-icon])')) { l.setAttribute('data-mia-rel', l.rel); l.rel = 'mia-off'; }
    const [first, ...extra] = own();
    extra.forEach((l) => l.remove());
    if (first) { if (first.getAttribute('href') !== href) first.setAttribute('href', href); return; }
    const l = Object.assign(document.createElement('link'), { rel: 'icon', type: 'image/svg+xml', href });
    l.setAttribute('data-mia-icon', '');
    head.append(l);
  };
  const applyName = () => {
    if (document.title === name) return;
    const before = titleNode();
    // Un nom posé juste avant n'est pas le titre du site.
    const site = before?.hasAttribute('data-mia-title') && document.title === before.getAttribute('data-mia-name') ? before.getAttribute('data-mia-title') : document.title;
    document.title = name;
    titleNode()?.setAttribute('data-mia-title', site);
    titleNode()?.setAttribute('data-mia-name', name);
  };
  // Politique de sécurité du site qui interdit les images intégrées (« report » : seulement signalées, l'icône s'affiche).
  if (!globalThis.__miaPolicy) {
    globalThis.__miaPolicy = true;
    document.addEventListener('securitypolicyviolation', (e) => {
      if (globalThis.__miaBlocked || !globalThis.__miaIcon || e.disposition === 'report' || e.blockedURI !== 'data' || e.effectiveDirective !== 'img-src') return;
      globalThis.__miaBlocked = true;
      globalThis.__miaRefused();
    });
  }
  if (blocked) useFile();
  const apply = () => { if (href) applyIcon(); if (name) applyName(); };
  apply();
  let wait = 0;
  const observer = new MutationObserver(() => {
    // Mia rechargée ou désinstallée : cet ancien script cesse de tenir l'icône et le nom.
    if (!chrome.runtime?.id) { observer.disconnect(); return; }
    wait ||= setTimeout(() => { wait = 0; if (globalThis.__miaMarks === observer) apply(); }, 300);
  });
  observer.observe(head, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['rel', 'href'] });
  globalThis.__miaMarks = observer;
}

/** Pose ou rend l'icône et le nom d'un onglet d'après la liste. */
async function paint(tab, list) {
  if (tab?.id == null || !canMark(tab.url)) return;
  const found = iconFor(list, tab.url);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: markPage, args: [found ? tabIconUrl(found.svg, found.color) : null, nameFor(list, tab.url)] }).catch(() => {}); // page protégée, onglet fermé ou en veille
}

/**
 * L'icône vient d'être enregistrée : Chrome l'affiche-t-il ? (false : le site l'interdit et l'hôte natif manque, ou l'onglet est
 * en veille.) Laisse le temps à la page de finir de se charger et à l'hôte d'écrire l'image.
 */
export async function iconShown(tabId) {
  const ours = (url) => url.startsWith('data:image/svg') || url.startsWith(chrome.runtime.getURL(FILES));
  for (let i = 0; i < 80; i++) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (ours(tab?.favIconUrl || '')) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}
export const ICON_BLOCKED = "Icône enregistrée, mais elle ne s'affiche pas dans cet onglet : la sécurité de ce site l'interdit sans doute. Les outils de Mia (Réglages → Modèle), installés et à jour, permettent de l'afficher quand même.";

/** Service worker : icônes et noms posés à chaque chargement et changement d'adresse, et partout dès que la liste change. */
export function watchTabMarks() {
  chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
    if (!info.url && info.status !== 'loading' && info.status !== 'complete') return;
    const list = await getTabMarks();
    if (list.length) paint(tab, list);
  });
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type !== 'mia:tab-icon-blocked' || !sender.tab) return;
    // Seulement une icône que l'utilisateur a choisie pour cette page.
    getTabMarks().then((list) => { const f = iconFor(list, sender.tab.url); const icon = f && tabIconUrl(f.svg, f.color); return icon && icon === msg.icon ? iconFile(icon) : ''; }).then(reply, () => reply(''));
    return true;
  });
  const all = async (list) => { for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) paint(tab, list); };
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.tabMarks) failed.clear(), all(changes.tabMarks.newValue || []); });
  // Mia mise à jour ou rechargée : les scripts des onglets ouverts sont orphelins, on les repose.
  chrome.runtime.onInstalled.addListener(async () => { const list = await getTabMarks(); if (list.length) all(list); });
}
