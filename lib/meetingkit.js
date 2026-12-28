// Animer une réunion (expérimental, `experimental.meetingKit`), sans DOM : type d'une réunion d'après son titre, liens gardés
// pour toute la série (board du sprint, de la rétro…) et lecture d'un board Jira par le service Jira. Aucun appel au modèle.
// Stockage local, synchronisé (mergeState de lib/sync.js, kits.json du dépôt) : clé « meetingKits » = [{ id, key, kind?, links:
// [{ url, name?, at }], updatedAt }]. key = titre sans date ni numéro de sprint, id = « kit:<key> » : la même série réglée sur
// deux ordinateurs ne fait qu'un élément. Les adresses sont revérifiées à la lecture : elles peuvent venir d'un autre ordinateur.
import { locked, withTombstones } from './lock.js';
import { atlassian } from './tools.js';
import { serviceOn } from './storage.js';

export const kitOn = (settings) => !!settings?.experimental?.meetingKit;

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Types de réunion : `go` = bouton de lancement, `ask` = lien demandé. L'ordre compte : le premier reconnu l'emporte. */
export const KINDS = {
  retro: { label: 'Rétro', go: 'Lancer la rétro', ask: 'Lien du board de la rétro', re: /\bretro(s|spectives?)?\b/ },
  review: { label: 'Revue de sprint', go: 'Lancer la revue', ask: 'Lien du board ou de la démo', re: /\b(sprint review|review de sprint|revue de (fin de )?sprint|demo( de)? sprint|sprint demo)\b/ },
  planning: { label: 'Planning', go: 'Lancer le planning', ask: 'Lien du board ou du backlog', re: /\b(planning|planification|refinement|affinage|grooming)\b/ },
  daily: { label: 'Daily', go: 'Lancer le standup', ask: 'Lien du board du sprint', re: /\b(daily|dailies|stand[ -]?up|daily scrum|melee quotidienne|point quotidien)\b/ },
  other: { label: 'Autre réunion', go: 'Lancer la réunion', ask: 'Lien à garder pour cette réunion' },
};
export const kindOf = (title) => Object.keys(KINDS).find((k) => KINDS[k].re?.test(fold(title))) || 'other';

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
/**
 * Ce qu'il faut pour animer cette réunion : { key, kind, links: [{ url, name, at?, invite? }] }. Le premier lien s'ouvre au
 * lancement : celui de l'invitation pour une rétro (un board par séance), sinon celui que l'utilisateur a gardé.
 */
export function kitFor(kits, { title, desc }) {
  const key = seriesKey(title);
  const kit = kits.find((k) => k?.key === key);
  const kind = Object.hasOwn(KINDS, kit?.kind || '') ? kit.kind : kindOf(title);
  const kept = (Array.isArray(kit?.links) ? kit.links : []).map((l) => ({ url: cleanUrl(l?.url), name: String(l?.name || ''), at: Number(l?.at) || 0 })).filter((l) => l.url);
  const found = boardsIn(desc).filter((url) => !kept.some((l) => l.url === url)).map((url) => ({ url, invite: true, name: '' }));
  return { key, kind, links: (kind === 'retro' ? [...found, ...kept] : [...kept, ...found]).map((l) => ({ ...l, name: l.name || siteName(l.url) })) };
}

export const LINKS_MAX = 8;
/** Modifie la série : `change` reçoit { kind, links } et rend les champs changés. Une série vidée est supprimée, avec sa trace. */
const patch = locked(async (title, change) => {
  const key = seriesKey(title); const id = `kit:${key}`;
  const kits = await getKits();
  const old = kits.find((k) => k.key === key);
  const next = { ...old, id, key, links: old?.links || [], ...change({ kind: old?.kind, links: old?.links || [] }), updatedAt: Math.max(Date.now(), (old?.updatedAt || 0) + 1) };
  if (!next.kind || next.kind === kindOf(title)) delete next.kind;
  const rest = kits.filter((k) => k.key !== key);
  if (next.links.length || next.kind) return chrome.storage.local.set({ meetingKits: [next, ...rest] });
  if (old) await chrome.storage.local.set({ meetingKits: rest, tombstones: await withTombstones([{ id, stamp: old.updatedAt }]) });
});
export const setKind = (title, kind) => patch(title, () => ({ kind }));
export const removeLink = (title, url) => patch(title, ({ links }) => ({ links: links.filter((l) => cleanUrl(l.url) !== url) }));
/** Garde un lien pour toute la série. Pour une rétro il passe en tête : c'est le board de la prochaine séance. */
export async function addLink(title, { url, name = '' }) {
  const clean = cleanUrl(/^[a-z][a-z\d+.-]*:/i.test(String(url).trim()) ? url : `https://${String(url).trim()}`);
  if (!clean || !new URL(clean).hostname.includes('.')) throw new Error('Collez une adresse complète, par exemple https://…');
  const link = { url: clean, ...(name.trim() ? { name: name.trim().slice(0, 60) } : {}), at: Date.now() };
  await patch(title, ({ kind, links }) => {
    const rest = links.filter((l) => cleanUrl(l.url) !== clean);
    if (rest.length >= LINKS_MAX) throw new Error(`${LINKS_MAX} liens au plus par réunion : retirez-en un d'abord.`);
    return { links: (kind || kindOf(title)) === 'retro' ? [link, ...rest] : [...rest, link] };
  });
}

// ---------- Board Jira ----------

const rootOf = (settings) => (settings?.services?.jira?.baseUrl || '').trim().replace(/\/+$/, '');
/** Board Jira de ce lien : { id, live }. `live` : lisible ici (service activé, même Jira que celui des réglages) ; null sinon. */
export function jiraBoard(settings, url) {
  const id = jiraBoardId(new URL(url));
  if (!/^\d+$/.test(id)) return null;
  const root = rootOf(settings);
  if (!serviceOn(settings, 'jira') || !root) return { id, live: false };
  return cleanUrl(url).startsWith(`${cleanUrl(root).replace(/\/+$/, '')}/`) ? { id, live: true } : null;
}

const PAGE = 100, ISSUES_MAX = 300;
/** Tickets d'une adresse de l'API agile, page par page ; `more` = il en reste. */
async function readIssues(url, onStep) {
  const issues = [];
  for (;;) {
    const d = await atlassian(`${url}${url.includes('?') ? '&' : '?'}fields=summary,status,assignee&maxResults=${PAGE}&startAt=${issues.length}`, 'Jira');
    const got = d.issues || [];
    issues.push(...got);
    const total = Number.isFinite(d.total) ? d.total : null;
    const end = !got.length || (total === null ? d.isLast ?? got.length < (d.maxResults || PAGE) : issues.length >= total);
    if (end) return { issues, more: false };
    if (issues.length >= ISSUES_MAX) return { issues, more: true };
    onStep?.(`Lecture des tickets, ${issues.length}${total === null ? '' : ` sur ${total}`}…`);
  }
}
/**
 * Board lu en direct : { sprints: [{ name, end }] ou null sans sprint (Kanban), columns: [{ name, doing, issues }], total, done,
 * more }. Les tickets dont le statut n'est dans aucune colonne ne sont pas sur le board : écartés, comme dans Jira.
 */
export async function readBoard(settings, id, onStep) {
  const api = `${rootOf(settings)}/rest/agile/1.0/board/${encodeURIComponent(id)}`;
  const config = await atlassian(`${api}/configuration`, 'Jira');
  let sprints = null;
  if (config.type !== 'kanban') {
    // Un board sans sprint répond 400 : il se lit alors comme un Kanban.
    sprints = await atlassian(`${api}/sprint?state=active`, 'Jira').then((d) => d.values || [], (e) => { if (e.status === 400) return null; throw e; });
  }
  const lists = [];
  for (const url of sprints ? sprints.map((s) => `${api}/sprint/${encodeURIComponent(s.id)}/issue`) : [`${api}/issue?jql=${encodeURIComponent('statusCategory != Done')}`]) lists.push(await readIssues(url, onStep));
  const all = [...new Map(lists.flatMap((l) => l.issues).map((i) => [i.key, i])).values()];
  const category = (i) => i.fields?.status?.statusCategory?.key;
  const columns = (config.columnConfig?.columns || []).map((c) => {
    const ids = new Set((c.statuses || []).map((s) => String(s.id)));
    const inside = all.filter((i) => ids.has(String(i.fields?.status?.id)));
    return { name: c.name, doing: inside.some((i) => category(i) === 'indeterminate'), done: inside.filter((i) => category(i) === 'done').length,
      issues: inside.map((i) => ({ key: i.key, title: i.fields?.summary || '', who: i.fields?.assignee?.displayName || '', url: `${rootOf(settings)}/browse/${i.key}` })) };
  });
  return { sprints: sprints && sprints.map((s) => ({ name: s.name || '', end: Date.parse(s.endDate) || 0 })), columns,
    total: columns.reduce((n, c) => n + c.issues.length, 0), done: columns.reduce((n, c) => n + c.done, 0), more: lists.some((l) => l.more) };
}
