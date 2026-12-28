// Repères dans l'en-tête de Mia (`settings.headInfo`, décochés par défaut) : heure, date, numéro de semaine, sprint en cours
// et son thème. Sans DOM : l'affichage et l'ordre d'effacement quand la place manque sont dans sidepanel/sidepanel.js.
// Le sprint est lu dans Jira (service activé, session du navigateur, lecture seule, sans modèle) et gardé une heure dans la
// clé locale `headSprint` { root, at, sprint, error }, propre à l'ordinateur : c'est un cache.
import { atlassian, jiraIssues } from './tools.js';
import { serviceOn } from './storage.js';

const SPRINT_FIELD = 'com.pyxis.greenhopper.jira:gh-sprint';
export const SPRINT_TTL = 3600000;
const RETRY_TTL = 15 * 60000; // lecture en échec, ou sprint arrivé à sa date de fin : relu plus tôt

/** Numéro de semaine ISO 8601 (lundi, la semaine 1 contient le premier jeudi de l'année), à la date locale. */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // jeudi de la même semaine : il donne l'année
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}

const rootOf = (settings) => (settings?.services?.jira?.baseUrl || '').trim().replace(/\/+$/, '');
const jiraReady = (settings) => serviceOn(settings, 'jira') && !!rootOf(settings);
/** Le sprint est-il demandé (lui ou son thème), option principale comprise ? */
const sprintWanted = (settings) => !!settings?.headInfo?.on && !!(settings.headInfo.sprint || settings.headInfo.goal);

/** Un sprint du champ Jira : objet (Cloud) ou texte « …Sprint@1f[id=12,state=ACTIVE,name=…,goal=…] » (Data Center). */
export function parseSprint(raw) {
  if (raw && typeof raw === 'object') {
    return { id: String(raw.id ?? ''), state: String(raw.state || '').toLowerCase(), name: raw.name || '', goal: raw.goal || '', start: raw.startDate || '', end: raw.endDate || '' };
  }
  const body = /\[([\s\S]*)\]\s*$/.exec(String(raw || ''))?.[1];
  if (!body) return null;
  // Le nom et le thème sont libres (virgules comprises) : une valeur s'arrête au prochain champ connu.
  const of = (key) => {
    const m = new RegExp(`(?:^|,)${key}=([\\s\\S]*?)(?=,(?:id|rapidViewId|state|name|startDate|endDate|completeDate|activatedDate|sequence|goal|synced|autoStartStop|incompleteIssuesDestinationId)=|$)`).exec(body);
    return m && m[1] !== '<null>' ? m[1] : '';
  };
  return { id: of('id'), state: of('state').toLowerCase(), name: of('name'), goal: of('goal'), start: of('startDate'), end: of('endDate') };
}

/** Sprint actif le plus présent parmi des tickets ; à égalité, le dernier commencé. null si aucun. */
export function pickSprint(issues, field) {
  const seen = new Map();
  for (const issue of issues) {
    for (const s of [].concat(issue.fields?.[field] || []).map(parseSprint)) {
      if (s?.state !== 'active' || !s.name) continue;
      seen.set(s.id, { s, n: (seen.get(s.id)?.n || 0) + 1 });
    }
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || (Date.parse(b.s.start) || 0) - (Date.parse(a.s.start) || 0))[0]?.s || null;
}

/** Sprint en cours de l'utilisateur, déduit de ses tickets ; à défaut, de ceux qu'il a créés ou qu'il suit. */
export async function readSprint(settings) {
  const root = rootOf(settings);
  const field = (await atlassian(`${root}/rest/api/2/field`, 'Jira')).find((f) => f.schema?.custom === SPRINT_FIELD)?.id;
  if (!field) return null; // Jira sans sprint
  for (const mine of ['assignee = currentUser()', '(reporter = currentUser() OR watcher = currentUser())']) {
    const issues = await jiraIssues(root, `${mine} AND sprint in openSprints() ORDER BY updated DESC`, { max: 50, fields: field });
    const sprint = pickSprint(issues, field);
    if (!sprint) continue;
    // Ancien Jira : le thème peut manquer dans le texte du champ ; la fiche du sprint le donne quand elle est lisible.
    if (!sprint.goal && sprint.id) sprint.goal = (await atlassian(`${root}/rest/agile/1.0/sprint/${encodeURIComponent(sprint.id)}`, 'Jira').catch(() => null))?.goal || '';
    return sprint;
  }
  return null;
}

/** Le cache est-il à relire ? */
export function sprintStale(settings, cache, now = Date.now()) {
  if (!sprintWanted(settings) || !jiraReady(settings)) return false;
  if (!cache || cache.root !== rootOf(settings)) return true;
  const ended = cache.sprint && Date.parse(cache.sprint.end) < now;
  return now - cache.at >= (cache.error || ended ? RETRY_TTL : SPRINT_TTL);
}

// Une lecture à la fois, tous onglets de Mia confondus ; verrou à part, pour ne pas retenir les écritures (lib/lock.js) pendant
// une requête. Le suivant retrouve le cache à jour et ne lit rien.
let queue = Promise.resolve(); // tests Node, sans verrous du navigateur : une file suffit
const oneAtATime = (fn) => (globalThis.navigator?.locks ? navigator.locks.request('mia-sprint', fn) : (queue = queue.then(fn)));

/** Relit le sprint s'il le faut et le range dans `headSprint`. En échec, le dernier sprint connu du même Jira reste. */
export async function refreshSprint(settings) {
  const cached = async () => (await chrome.storage.local.get('headSprint')).headSprint;
  if (!sprintStale(settings, await cached())) return;
  await oneAtATime(async () => {
    const before = await cached();
    if (!sprintStale(settings, before)) return;
    const root = rootOf(settings);
    let sprint = before?.root === root ? before.sprint : null;
    let error = '';
    try { sprint = await readSprint(settings); } catch (e) { error = e.message; }
    await chrome.storage.local.set({ headSprint: { root, at: Date.now(), sprint, error } });
  });
}

/** Dernier sprint lu, s'il vient du Jira des réglages. */
const sprintOf = (settings, cache) => (jiraReady(settings) && cache?.root === rootOf(settings) ? cache.sprint : null);
const day = (iso) => { const d = new Date(iso); return iso && !Number.isNaN(+d) ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : ''; };

/** Repères à afficher, dans l'ordre : [{ id, text, title }]. Un repère sans valeur est absent. */
export function headItems(settings, cache, now = new Date()) {
  const on = settings?.headInfo;
  if (!on?.on) return [];
  const full = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const sprint = sprintOf(settings, cache);
  const goal = (sprint?.goal || '').replace(/\s+/g, ' ').trim();
  const about = sprint && [sprint.name, goal && `Thème : ${goal}`, day(sprint.end) && `Du ${day(sprint.start) || '?'} au ${day(sprint.end)}`].filter(Boolean).join('\n');
  return [
    on.time && { id: 'time', text: now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), title: full },
    on.date && { id: 'date', text: now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }), title: full },
    on.week && { id: 'week', text: `S${isoWeek(now)}`, title: `Semaine ${isoWeek(now)}` },
    on.sprint && sprint && { id: 'sprint', text: sprint.name, title: about },
    on.goal && goal && { id: 'goal', text: goal, title: about },
  ].filter(Boolean);
}

/** Ce que Mia a trouvé pour le sprint, en une phrase (réglages) ; '' s'il n'est pas demandé. */
export function sprintStatus(settings, cache) {
  if (!sprintWanted(settings)) return '';
  if (!jiraReady(settings)) return 'Sprint : activez le service Jira (Fonctions & services), Mia l’y lit.';
  if (!cache || cache.root !== rootOf(settings)) return 'Sprint : lecture dans Jira…';
  if (cache.error) return `Sprint non lu. ${cache.error}`;
  if (!cache.sprint) return 'Sprint : aucun sprint actif parmi les tickets qui vous sont assignés, que vous avez créés ou que vous suivez.';
  return `Sprint trouvé : ${cache.sprint.name}${cache.sprint.goal ? '' : ' (sans objectif dans Jira, donc sans thème)'}`;
}
