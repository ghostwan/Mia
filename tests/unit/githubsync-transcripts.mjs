// Transcriptions des réunions enregistrées (recMeetings) ↔ dossier meetings/ du dépôt GitHub : deux appareils, faux GitHub en mémoire.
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

// ---------- Deux appareils (stockage chrome séparé) ----------
const device = (data) => {
  const store = structuredClone(data);
  const pick = (keys) => keys == null ? { ...store } : Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, structuredClone(store[k])]));
  return { identity: { getRedirectURL: () => '' }, storage: { local: {
    get: async (keys) => pick(keys), set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async (k) => { for (const x of [k].flat()) delete store[x]; },
  } }, store };
};
const github = (extra = {}) => ({ sync: { github: { repo: 'me/mia-data', token: 'ghp_x', ...extra } } });
const seg = (text) => [{ t: 1, speaker: 'Sarah', text }];
const A = device({ settings: github(), recMeetings: [
  { id: 'r1', title: 'Point équipe', startedAt: 1000, durationSec: 60, status: 'done', segments: seg('On migre avant mars.'), audioKey: 'x' },
  { id: 'r2', title: 'En cours', startedAt: 2000, status: 'recording', segments: seg('…') },
] });
const B = device({ settings: github() });          // option absente : cochée par défaut
const C = device({ settings: github({ transcripts: false }), recMeetings: [{ id: 'r3', title: 'Privé', startedAt: 3000, status: 'done', segments: seg('secret') }] });

globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');
await githubSync();
ok('1. transcription terminée envoyée (marquée rec), pas celle en cours:', file('meetings/r1.json')?.segments[0].text === 'On migre avant mars.' && file('meetings/r1.json').rec === true && !file('meetings/r2.json'));
ok('   statut : r1 listée comme sauvegardée (horodatage = fin de réunion), pas r2:', A.store.githubSyncStatus.recSynced?.r1 === 1000 + 60 * 1000 && !('r2' in A.store.githubSyncStatus.recSynced));
const sz = A.store.githubSyncStatus.size;
ok('   taille du dépôt par dossier mesurée:', sz?.total > 0 && sz.groups.meetings > 0 && sz.groups.autres > 0 && sz.total === Object.values(sz.groups).reduce((x, y) => x + y, 0));
ok('   copie locale intacte (pas de marqueur, réunion en cours gardée):', A.store.recMeetings.length === 2 && !A.store.recMeetings[0].rec && !A.store.meetings?.length);

globalThis.chrome = B;
await githubSync();
ok('2. second appareil : reçoit la transcription dans recMeetings, sans marqueur:', B.store.recMeetings?.length === 1 && B.store.recMeetings[0].id === 'r1' && !B.store.recMeetings[0].rec && !B.store.meetings?.length);

// Une correction sur B (nom d'un intervenant) revient sur A.
B.store.recMeetings[0] = { ...B.store.recMeetings[0], segments: seg('On migre avant avril.'), updatedAt: 5_000_000 };
await githubSync();
globalThis.chrome = A;
await githubSync();
ok('3. correction plus récente reprise sur le premier appareil:', A.store.recMeetings.find((m) => m.id === 'r1').segments[0].text === 'On migre avant avril.' && A.store.recMeetings.some((m) => m.id === 'r2'));

// Suppression sur A (avec trace) : disparaît de B, et du dépôt.
A.store.recMeetings = A.store.recMeetings.filter((m) => m.id !== 'r1');
A.store.tombstones = { ...A.store.tombstones, r1: Date.now() };
await githubSync();
ok('4. suppression propagée au dépôt:', !file('meetings/r1.json'));
globalThis.chrome = B;
await githubSync();
ok('   et au second appareil:', !B.store.recMeetings.some((m) => m.id === 'r1'));

// Option décochée : rien n'est envoyé, les fichiers déjà présents restent.
globalThis.chrome = A;
A.store.recMeetings.push({ id: 'r4', title: 'Déposée', startedAt: 4000, durationSec: 5, status: 'done', segments: seg('x') });
await githubSync();
ok('5. option cochée : nouvelle transcription envoyée:', !!file('meetings/r4.json'));
globalThis.chrome = C;
await githubSync();
ok('6. option décochée : rien d\'envoyé ni reçu, fichiers du dépôt conservés:', !file('meetings/r3.json') && !!file('meetings/r4.json') && C.store.recMeetings.length === 1);

// CR gardés dans le dépôt (crDocs ↔ crs/) : un JSON relu par la synchro et une copie Markdown lisible, jamais relue.
globalThis.chrome = A;
A.store.crDocs = [{ id: 'cf-201', title: 'CR 12/03 – Rétro', startedAt: Date.UTC(2026, 2, 12), updatedAt: 10, source: 'confluence', url: 'https://wiki/x', text: 'On migre avant avril.' }];
await githubSync();
const treeFiles = Object.keys(trees[commits[refs.main].tree]);
ok('7. CR : crs/<id>.json et copie Markdown dans le dépôt:', !!file('crs/cf-201.json') && treeFiles.includes('crs/cf-201.md'));
globalThis.chrome = B;
await githubSync();
ok('   second appareil : reçoit le CR dans crDocs:', B.store.crDocs?.length === 1 && B.store.crDocs[0].text === 'On migre avant avril.' && !('crs' in B.store));
calls = [];
await githubSync();
ok('   rien de neuf : aucun commit (la copie Markdown ne boucle pas):', !calls.some((c) => c.startsWith('POST /git/commits')));

// Sujets suivis (topics ↔ topics/) : JSON relu par la synchro, copie Markdown lisible ; une suppression se propage.
globalThis.chrome = A;
A.store.topics = [{ id: 't-1', name: 'Paiement', keywords: 'un clic', createdAt: 1, updatedAt: 10, fiche: { at: 10, data: { etat: 'conception', resume: 'En cours.', attendu: [{ qui: 'Sarah', quoi: 'valider', depuis: '', source: 'Rétro', deduit: true }], j_attends: [], avancement: [], decisions: [], bloquants: [], consulte: '' } } }];
await githubSync();
ok('8. sujet : topics/<id>.json et copie Markdown dans le dépôt:', file('topics/t-1.json')?.name === 'Paiement' && Object.keys(trees[commits[refs.main].tree]).includes('topics/t-1.md') && /à confirmer/.test(blobs[trees[commits[refs.main].tree]['topics/t-1.md']]));
globalThis.chrome = B;
await githubSync();
ok('   second appareil : sujet et fiche reçus:', B.store.topics?.length === 1 && B.store.topics[0].fiche.data.etat === 'conception');
B.store.topics = []; B.store.tombstones = { ...B.store.tombstones, 't-1': Date.now() };
await githubSync();
globalThis.chrome = A;
await githubSync();
ok('   suppression propagée (dépôt et premier appareil):', !file('topics/t-1.json') && A.store.topics.length === 0);

// Annuaire des personnes (recSettings.nicknames ↔ people/) : arrive sur un ordinateur sans annuaire, un nom affiché modifié
// ou une personne retirée se propage, et ce que l'autre ordinateur a de plus récent n'est pas écrasé.
const dir = (d) => d.store.recSettings?.nicknames || '';
globalThis.chrome = A;
A.store.recSettings = { ...(A.store.recSettings || {}), nicknames: 'Alice Lebois = Alice\nPaul Durand = Paul' };
await githubSync();
ok('9. annuaire : une personne par fichier dans le dépôt:', file('people/person-alice-lebois.json')?.nick === 'Alice' && !!file('people/person-durand-paul.json'));
globalThis.chrome = B;
B.store.recSettings = { userName: 'Moi' };
await githubSync();
ok('   ordinateur sans annuaire : identités reçues, autres réglages gardés:', dir(B) === 'Alice Lebois = Alice\nPaul Durand = Paul' && B.store.recSettings.userName === 'Moi' && !('people' in B.store));
// Nom affiché modifié sur B, personne retirée sur A.
B.store.recSettings.nicknames = 'Alice Lebois = Ali\nPaul Durand = Paul';
await githubSync();
globalThis.chrome = A;
A.store.recSettings.nicknames = 'Alice Lebois = Alice';   // Paul retiré ici (Alice inchangée : B a un nom plus récent)
await githubSync();
ok('   modification de B reprise, retrait de Paul propagé au dépôt:', dir(A) === 'Alice Lebois = Ali' && !file('people/person-durand-paul.json'));
globalThis.chrome = B;
await githubSync();
ok('   retrait reçu sur B:', dir(B) === 'Alice Lebois = Ali');
// Personne ajoutée sur B pendant que A n'a rien changé : réunie.
B.store.recSettings.nicknames = 'Alice Lebois = Ali\nZoé Martin = Zoé';
await githubSync();
globalThis.chrome = A;
await githubSync();
ok('   personne ajoutée sur un ordinateur : reprise sur l\'autre:', dir(A) === 'Alice Lebois = Ali\nZoé Martin = Zoé');
calls = [];
await githubSync();
ok('   rien de neuf : aucun commit:', !calls.some((c) => c.startsWith('POST /git/commits')));
// Premier ordinateur avec un annuaire déjà rempli : en cas de désaccord, le dépôt l'emporte ; sinon tout est réuni.
const D = device({ settings: github(), recSettings: { nicknames: 'Alice Lebois = Alicia\nNouveau Venu = Nouveau' } });
globalThis.chrome = D;
await githubSync();
ok('   premier ordinateur déjà rempli : dépôt prioritaire en cas de désaccord, personnes réunies:', dir(D) === 'Alice Lebois = Ali\nNouveau Venu = Nouveau\nZoé Martin = Zoé');
// Consommation en tokens (lib/tokenlog.js) : un fichier par mois et par ordinateur, chacun gardant les siens.
const { recordUsage } = await import('../../lib/tokenlog.js');
const spend = (input) => recordUsage({ use: 'chat', engine: 'custom', model: 'm', usage: { input, output: 0 } });
const usageFiles = () => Object.keys(trees[commits[refs.main].tree]).filter((p) => p.startsWith('usage/'));
const received = (d) => (d.store.tokenUsageOthers || []).flatMap((x) => Object.values(x.rows)).reduce((n, c) => n + c.in, 0);
globalThis.chrome = A; await spend(100); await githubSync();
globalThis.chrome = B; await spend(30); await githubSync();
globalThis.chrome = A; await spend(5); await githubSync();
globalThis.chrome = B; await githubSync();
ok('consommation : un fichier par ordinateur, chacun voit celle de l\'autre:', usageFiles().length === 2 && received(A) === 30 && received(B) === 105 && !('usage' in A.store));
calls = []; await githubSync();
ok('   rien de neuf : aucun commit:', !calls.some((c) => c.startsWith('POST /git/commits')));
console.log(process.exitCode ? 'ECHEC' : 'OK');
