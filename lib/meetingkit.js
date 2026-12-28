// Animer une réunion (expérimental, `experimental.meetingKit`), sans DOM : la page à ouvrir avec l'appel (board, rétro,
// document…), gardée pour toutes les séances de la même réunion. Aucun appel au modèle.
// Stockage local, synchronisé (mergeState de lib/sync.js, kits.json du dépôt) : clé « meetingKits » = [{ id, key, links:
// [{ url, name?, at }], updatedAt }], seul le premier lien compte. key = titre sans date ni numéro de sprint, id = « kit:<key> » :
// la même réunion réglée sur deux ordinateurs ne fait qu'un élément. L'adresse est revérifiée à la lecture.
import { locked, withTombstones } from './lock.js';

export const kitOn = (settings) => !!settings?.experimental?.meetingKit;

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Titre commun aux séances d'une série : sans date, numéro de sprint ni de semaine. Un autre numéro (« Équipe 2 ») compte. */
export function seriesKey(title) {
  const text = fold(title).replace(/\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[/.]\d{1,2}([/.]\d{2,4})?\b/g, ' ')
    .replace(/\b(sprint|semaine|week|iteration)\s*(n°|#)?\s*\d+\b/g, '$1').replace(/#\s*\d+\b|\b[sw]\d{1,2}\b/g, ' ');
  return (text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || fold(title).trim()).slice(0, 160);
}

/** Adresse saisie ou reçue : http(s) seulement, sinon ''. */
export function cleanUrl(url) {
  try { const u = new URL(String(url || '').trim()); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; }
}

const SITES = [['Miro', /(^|\.)miro\.com$/], ['Klaxoon', /(^|\.)klaxoon\.com$/], ['Mural', /(^|\.)mural\.co$/], ['FigJam', /(^|\.)figma\.com$/], ['EasyRetro', /(^|\.)easyretro\.io$/],
  ['Metro Retro', /(^|\.)metroretro\.io$/], ['Parabol', /(^|\.)parabol\.co$/], ['TeamRetro', /(^|\.)teamretro\.com$/], ['Trello', /(^|\.)trello\.com$/], ['Neatro', /(^|\.)neatro\.io$/]];
const jiraBoardId = (u) => u.searchParams.get('rapidView') || u.pathname.match(/\/boards\/(\d+)(\/|$)/)?.[1] || '';
/** Nom affiché d'un lien sans nom choisi. */
export function siteName(url) {
  const u = new URL(url);
  if (/^\d+$/.test(jiraBoardId(u))) return 'Board Jira';
  if (/\/whiteboard\//.test(u.pathname)) return 'Tableau blanc Confluence';
  return SITES.find(([, re]) => re.test(u.hostname))?.[0] || u.hostname.replace(/^www\./, '');
}
const isBoard = (url) => siteName(url) !== new URL(url).hostname.replace(/^www\./, '');

/** Boards écrits dans l'invitation : ceux de cette séance. Une adresse que l'aperçu de l'agenda a coupée est écartée. */
export function boardsIn(text) {
  const all = String(text || '').trim();
  return [...new Set([...all.matchAll(/https?:\/\/[^\s<>"'()]+/g)].filter((m) => all.length < 200 || m.index + m[0].length < all.length)
    .map((m) => cleanUrl(m[0].replace(/[.,;:!?\]]+$/, ''))).filter((u) => u && isBoard(u)))].slice(0, 3);
}

export async function getKits() {
  const { meetingKits } = await chrome.storage.local.get('meetingKits');
  return Array.isArray(meetingKits) ? meetingKits : [];
}
/** Page à ouvrir pour animer cette réunion : { url, name, invite? }, ou null. Celle que l'utilisateur a gardée, sinon un board de l'invitation. */
export function pageFor(kits, { title, desc }) {
  const link = kits.find((k) => k?.key === seriesKey(title))?.links?.[0];
  const url = cleanUrl(link?.url);
  if (url) return { url, name: String(link.name || '') || siteName(url) };
  const [found] = boardsIn(desc);
  return found ? { url: found, name: siteName(found), invite: true } : null;
}

/** Garde la page de cette réunion, à la place de la précédente ; '' la retire. */
export async function savePage(title, text) {
  const typed = String(text || '').trim();
  const url = typed && cleanUrl(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  if (typed && (!url || !/\.|^localhost$/.test(new URL(url).hostname))) throw new Error('Collez une adresse complète, par exemple https://…');
  await write(seriesKey(title), url);
}
const write = locked(async (key, url) => {
  const id = `kit:${key}`; const now = Date.now();
  const kits = await getKits();
  const old = kits.find((k) => k?.key === key);
  const rest = kits.filter((k) => k?.key !== key);
  if (url) await chrome.storage.local.set({ meetingKits: [{ id, key, links: [{ url, at: now }], updatedAt: Math.max(now, (old?.updatedAt || 0) + 1) }, ...rest] });
  else if (old) await chrome.storage.local.set({ meetingKits: rest, tombstones: await withTombstones([{ id, stamp: old.updatedAt }]) });
});
