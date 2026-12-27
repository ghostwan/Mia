// Carte d'un ticket ou d'une merge request (widget ```ticket, lib/widgets.js), sans DOM : lecture en direct quand le service
// Jira ou GitLab est activé, et les deux écritures de la carte (changer le statut, me l'assigner), toujours confirmées dans
// la carte. GitLab reste en lecture seule. Sans service (ticket lu par un connecteur), la carte montre ce que Mia a écrit.
import { atlassian } from './tools.js';
import { readMergeRequestCard, gitlabRoot } from './gitlab.js';
import { serviceOn } from './storage.js';

const rootOf = (settings) => (settings.services?.jira?.baseUrl || '').trim().replace(/\/+$/, '');
const jiraOn = (settings) => serviceOn(settings, 'jira') && !!rootOf(settings);
/** La carte peut-elle être lue en direct ? */
export const canRead = (settings, t) => (t.kind === 'mr' ? !!(t.project && t.iid) && serviceOn(settings, 'gitlab') && !!gitlabRoot(settings) : !!t.key && jiraOn(settings));
const issueUrl = (settings, key) => `${rootOf(settings)}/rest/api/2/issue/${encodeURIComponent(key)}`;

const TONES = { new: 'todo', indeterminate: 'doing', done: 'done' };
const sameUser = (a, b) => !!a && !!b && (a.accountId ? a.accountId === b.accountId : !!a.name && a.name === b.name);
const meOf = (settings) => atlassian(`${rootOf(settings)}/rest/api/2/myself`, 'Jira');

/** État actuel, à poser sur la carte : mêmes champs que parseTicket, plus tone, mine, moves [{ id, name, to, form }] et live. */
export async function readTicket(settings, t) {
  if (t.kind === 'mr') return { ...(await readMergeRequestCard(settings, t)), live: true };
  const [i, me] = await Promise.all([
    atlassian(`${issueUrl(settings, t.key)}?fields=summary,status,assignee,priority,duedate,comment&expand=transitions.fields`, 'Jira'),
    meOf(settings).catch(() => null),
  ]);
  const f = i.fields || {};
  const last = (f.comment?.comments || []).at(-1);
  return {
    key: i.key || t.key, title: f.summary || t.title, url: `${rootOf(settings)}/browse/${i.key || t.key}`,
    status: f.status?.name || '', tone: TONES[f.status?.statusCategory?.key] || '',
    who: f.assignee?.displayName || '', mine: sameUser(me, f.assignee), priority: f.priority?.name || '', due: f.duedate || '',
    comment: last ? { who: last.author?.displayName || '', at: (last.created || '').slice(0, 10), text: String(last.body || '').replace(/\s+/g, ' ').trim().slice(0, 600) } : null,
    // Une transition qui demande de remplir un champ se fait dans Jira : la carte ne devine pas sa valeur.
    moves: (i.transitions || []).map((m) => ({ id: String(m.id), name: m.name, to: m.to?.name || m.name, form: Object.values(m.fields || {}).some((x) => x.required && !x.hasDefaultValue) })),
    live: true,
  };
}
export const moveTicket = (settings, key, id) => atlassian(`${issueUrl(settings, key)}/transitions`, 'Jira', { method: 'POST', body: { transition: { id: String(id) } } });
export async function assignToMe(settings, key) {
  const me = await meOf(settings);
  return atlassian(`${issueUrl(settings, key)}/assignee`, 'Jira', { method: 'PUT', body: me.accountId ? { accountId: me.accountId } : { name: me.name } });
}
