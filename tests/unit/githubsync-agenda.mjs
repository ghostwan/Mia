// Agenda du tableau de bord et fiches de préparation ↔ agenda.json du dépôt GitHub (option « agenda ») : un ordinateur qui lit
// l'agenda, un autre qui ne peut pas (Mia sur le téléphone), un troisième sans l'option. Faux GitHub en mémoire.
import { createHash } from 'node:crypto';

const ok = (label, cond) => { console.log(label, cond); if (!cond) process.exitCode = 1; };
const sha = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');

// ---------- Faux GitHub ----------
const blobs = {}, trees = {}, commits = {}, refs = {};
let calls = [];
const put = (store, value) => { const id = createHash('sha1').update(JSON.stringify(value) + Math.random()).digest('hex'); store[id] = value; return id; };
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
  const path = url.replace('https://api.github.com/repos/me/mia-data', '');
  calls.push(`${method} ${path}`);
  const data = body ? JSON.parse(body) : {};
  if (path === '') return reply(200, { private: true, default_branch: 'main', size: Object.keys(refs).length });
  if (method === 'GET' && path.startsWith('/git/ref/heads/')) return refs.main ? reply(200, { object: { sha: refs.main } }) : reply(409, { message: 'Git Repository is empty.' });
  if (method === 'PUT' && path === '/contents/README.md') {
    const text = Buffer.from(data.content, 'base64').toString();
    blobs[sha(text)] = text;
    refs.main = put(commits, { tree: put(trees, { 'README.md': sha(text) }) });
    return reply(201, {});
  }
  if (path.startsWith('/git/commits/')) return reply(200, { tree: { sha: commits[path.split('/').pop()].tree } });
  if (path.startsWith('/git/trees/')) return reply(200, { tree: Object.entries(trees[path.split('/').pop().split('?')[0]]).map(([p, s]) => ({ path: p, type: 'blob', sha: s })) });
  if (method === 'GET' && path.startsWith('/git/blobs/')) return reply(200, { content: Buffer.from(blobs[path.split('/').pop()]).toString('base64') });
  if (method === 'POST' && path === '/git/blobs') { const text = Buffer.from(data.content, 'base64').toString(); blobs[sha(text)] = text; return reply(201, { sha: sha(text) }); }
  if (method === 'POST' && path === '/git/trees') {
    const tree = { ...trees[data.base_tree] };
    for (const e of data.tree) {
      if (e.sha === null) delete tree[e.path];
      else if (e.content !== undefined) { blobs[sha(e.content)] = e.content; tree[e.path] = sha(e.content); } else tree[e.path] = e.sha;
    }
    return reply(201, { sha: put(trees, tree) });
  }
  if (method === 'POST' && path === '/git/commits') return reply(201, { sha: put(commits, { tree: data.tree, parent: data.parents[0] }) });
  if (method === 'PATCH' && path === '/git/refs/heads/main') {
    if (commits[data.sha].parent !== refs.main) return reply(422, { message: 'Update is not a fast forward' });
    refs.main = data.sha; return reply(200, {});
  }
  return reply(404, { message: `inconnu : ${method} ${path}` });
};
const file = (path) => { const t = trees[commits[refs.main].tree]; return t[path] && JSON.parse(blobs[t[path]]); };


const device = (data) => {
  const store = structuredClone(data);
  const pick = (keys) => keys == null ? { ...store } : Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, structuredClone(store[k])]));
  return { identity: { getRedirectURL: () => '' }, runtime: { id: 'x', getURL: (p) => p }, storage: { local: {
    get: async (keys) => pick(keys), set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async (k) => { for (const x of [k].flat()) delete store[x]; },
  } }, store };
};
const github = (extra = {}) => ({ experimental: { dashboard: true }, sync: { github: { repo: 'me/mia-data', token: 'ghp_x', ...extra } } });
const now = Date.now();
const today = new Date(now).toDateString();
const at = (h) => { const d = new Date(now); d.setHours(h, 0, 0, 0); return d.getTime(); };
const event = { id: 'ev1', subject: 'Comité produit', start: at(23), end: at(23) + 3600000, organizer: 'Sarah', attendees: ['Sarah', 'Marc'], location: 'Salle A', preview: 'Ordre du jour : budget.' };
const read = { day: today, at: now - 3600000, pick: 'outlook', source: 'Outlook', events: [event] };

// ---------- Fusion : la lecture la plus récente l'emporte, le reste est élagué ----------
const { mergeAgenda, agendaKeys } = await import('../../lib/sync.js');
const old = new Date(now - 20 * 86400000).toDateString();
const m = mergeAgenda({ days: { [today]: { ...read, at: 5 }, [old]: read }, preps: { ev1: { start: event.start, text: 'local', at: 9 }, vieux: { start: now - 3 * 86400000, text: 'x', at: 1 } } },
  { days: { [today]: read }, preps: { ev1: { start: event.start, text: 'distant', at: 3 } } }, now);
ok('0. fusion : lecture la plus récente gardée, jour ancien et fiche périmée écartés:', m.days[today].at === read.at && !m.days[old] && m.preps.ev1.text === 'local' && !m.preps.vieux);
const keys = agendaKeys(m, now);
ok('   retour vers les clés du tableau de bord (jour courant à part):', keys.dashboardAgenda.day === today && !Object.keys(keys.dashboardAgendaDays).length && keys.dashboardPreps.ev1.text === 'local');

// ---------- Trois appareils ----------
const A = device({ settings: github({ agenda: true }), dashboardAgenda: read, dashboardPreps: { ev1: { start: event.start, subject: event.subject, text: 'Fiche du Mac', at: now - 1000 } } });
const B = device({ settings: github({ agenda: true }) });
const C = device({ settings: github(), dashboardAgenda: { ...read, events: [{ ...event, id: 'prive', subject: 'Ne sort pas' }] } });

globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');
await githubSync();
ok('1. option cochée : agenda et fiche déposés:', file('agenda.json')?.days[today]?.events[0].subject === 'Comité produit' && file('agenda.json').preps.ev1.text === 'Fiche du Mac');

globalThis.chrome = B;
await githubSync();
ok('2. appareil sans accès à l’agenda : il le reçoit, avec la date de lecture d’origine:', B.store.dashboardAgenda?.events[0].id === 'ev1' && B.store.dashboardAgenda.at === read.at && B.store.dashboardPreps.ev1.text === 'Fiche du Mac');

// Le chat de cet appareil lit l'agenda et crée ou corrige une fiche, qui revient sur le premier.
const { getToolkit } = await import('../../lib/tools.js');
const kit = await getToolkit(B.store.settings);
const listed = await kit.run('agenda_read', {});
ok('3. agenda_read : réunion, participants, âge de la lecture, fiche signalée:', /Comité produit \| id ev1/.test(listed) && /participants : Sarah, Marc/.test(listed) && /agenda lu il y a 1 h|agenda lu il y a 60 min/.test(listed) && /fiche de préparation enregistrée/.test(listed), listed);
ok('   sans tableau de bord : outil absent:', !(await getToolkit({ ...B.store.settings, experimental: {} })).names.includes('agenda_read'));
await kit.run('meeting_prep_update', { id: 'ev1', text: 'Fiche revue sur le téléphone' });
delete B.store.dashboardPreps.ev1;
ok('   fiche créée depuis le chat pour une réunion de l’agenda:', /créée/.test(await kit.run('meeting_prep_update', { id: 'ev1', text: 'Fiche écrite sur le téléphone' })) && B.store.dashboardPreps.ev1.subject === 'Comité produit');
ok('   réunion inconnue : rien de créé:', /introuvable/.test(await kit.run('meeting_prep_update', { id: 'inconnue', text: 'x' })) && !B.store.dashboardPreps.inconnue);
await githubSync();
globalThis.chrome = A;
await githubSync();
ok('4. la fiche écrite ailleurs revient sur l’ordinateur de départ:', A.store.dashboardPreps.ev1.text === 'Fiche écrite sur le téléphone' && A.store.dashboardAgenda.at === read.at);

globalThis.chrome = C;
await githubSync();
ok('5. option décochée : rien n’est envoyé ni reçu, le dépôt garde ce qu’il a:', C.store.dashboardAgenda.events[0].id === 'prive' && !C.store.dashboardPreps && !JSON.stringify(file('agenda.json')).includes('Ne sort pas') && file('agenda.json').days[today].events[0].id === 'ev1');
