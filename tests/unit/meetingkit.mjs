// Animer une réunion (lib/meetingkit.js) : type d'après le titre, série, liens gardés, boards de l'invitation, lecture d'un
// board Jira (sprint, Kanban, pages), synchronisation entre deux ordinateurs.
const ok = (label, cond, info = '') => { console.log(label, !!cond, cond ? '' : info); if (!cond) { console.error('ECHEC', label); process.exitCode = 1; } };
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])])),
  set: async (o) => { Object.assign(store, structuredClone(o)); },
} } };
const { kindOf, seriesKey, cleanUrl, siteName, boardsIn, getKits, kitFor, addLink, removeLink, setKind, jiraBoard, readBoard } = await import('../../lib/meetingkit.js');
const { mergeState } = await import('../../lib/sync.js');
const { toFiles, fromFiles } = await import('../../lib/githubsync.js');
const eq = (label, a, b) => ok(label, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));

eq('types', ['Daily Mobile', 'Stand-up équipe', 'Standup', 'Rétrospective S12', 'Rétro sprint 49', 'Sprint planning', 'Affinage', 'Revue de sprint 12', 'Démo sprint', 'Revue design', 'Point roadmap'].map(kindOf),
  ['daily', 'daily', 'daily', 'retro', 'retro', 'planning', 'planning', 'review', 'review', 'other', 'other']);
ok('même série : date et numéro de sprint ignorés', seriesKey('Rétro Sprint 49 – 12/01') === seriesKey('retro sprint 50 - 26/01/2027') && seriesKey('Daily (2026-12-28)') === 'daily');
ok('   équipes distinctes', seriesKey('Daily équipe 1') !== seriesKey('Daily équipe 2'));
ok('   titre tout en chiffres', !!seriesKey('12/01'));
ok('adresses : http(s) seulement', !cleanUrl('javascript:alert(1)') && !cleanUrl('') && cleanUrl(' https://a.test ') === 'https://a.test/');
eq('noms', ['https://x.atlassian.net/jira/software/c/projects/AB/boards/12', 'https://j.test/secure/RapidBoard.jspa?rapidView=7', 'https://miro.com/app/board/x=/', 'https://www.site.test/a'].map(siteName), ['Board Jira', 'Board Jira', 'Miro', 'site.test']);
eq('boards de l’invitation', boardsIn('Bonjour, le board : https://miro.com/app/board/abc=/. Rejoindre https://teams.microsoft.com/l/x'), ['https://miro.com/app/board/abc=/']);
eq('   adresse coupée en fin d’aperçu : écartée', boardsIn(`${'x'.repeat(220)} https://miro.com/app/board/ab`), []);

const DAILY = { title: 'Daily Mobile', desc: 'https://miro.com/app/board/i=/' };
await addLink('Daily Mobile', { url: 'jira.test/jira/software/projects/AB/boards/12' });
await addLink('Daily Mobile 29/12', { url: 'https://notes.test/daily', name: ' Notes ' });
let kit = kitFor(await getKits(), DAILY);
eq('gardés pour la série, celui de l’invitation après', kit.links.map((l) => [l.name, !!l.invite]), [['Board Jira', false], ['Notes', false], ['Miro', true]]);
await addLink('Rétro S1', { url: 'https://miro.com/app/board/1=/' }); await addLink('Rétro S2', { url: 'https://miro.com/app/board/2=/' });
eq('rétro : invitation, puis le plus récent', kitFor(await getKits(), { title: 'Rétro S3', desc: 'https://miro.com/app/board/3=/' }).links.map((l) => l.url.match(/(\d)=/)[1]), ['3', '2', '1']);
let refused = 0; for (const url of ['bonjour', 'javascript:alert(1)', 'https://']) await addLink('Daily Mobile', { url }).catch(() => { refused++; });
ok('adresse invalide refusée', refused === 3 && (await getKits()).find((k) => k.key === 'daily mobile').links.length === 2);
await setKind('Point du matin', 'daily'); ok('type choisi : retenu', kitFor(await getKits(), { title: 'Point du matin' }).kind === 'daily');
await setKind('Point du matin', 'other'); ok('   revenu à celui du titre : rien gardé, trace', !(await getKits()).some((k) => k.key === 'point du matin') && store.tombstones['kit:point du matin'] > 0);
await removeLink('Daily Mobile', 'https://notes.test/daily'); ok('retirer', kitFor(await getKits(), { title: 'Daily Mobile' }).links.length === 1);
ok('liste reçue abîmée : pas d’adresse piégée', !kitFor([{ key: 'daily', links: [{ url: 'javascript:alert(1)' }, null] }], { title: 'Daily' }).links.length);

// Synchronisation : fichier kits.json.
const one = { meetingKits: [{ id: 'kit:daily', key: 'daily', links: [{ url: 'https://a.test/' }], updatedAt: 10 }] };
const files = toFiles(mergeState(one, {}, 100).remote);
ok('envoyé dans kits.json', JSON.parse(files['kits.json'])[0].key === 'daily' && !/meetingKits/.test(files['state.json']));
ok('reçu ailleurs', mergeState({}, fromFiles(files), 200).local.meetingKits[0].links[0].url === 'https://a.test/');
ok('retiré ici : retiré du dépôt', !mergeState({ meetingKits: [], tombstones: { 'kit:daily': 30 } }, fromFiles(files), 200).remote.meetingKits.length);
const none = mergeState({}, {}, 200); ok('jamais utilisé : rien d’ajouté', !('meetingKits' in none.local) && !('kits.json' in toFiles(none.remote)));

// Board Jira.
const settings = { services: { jira: { enabled: true, baseUrl: 'https://jira.test/' } } };
const URL12 = 'https://jira.test/secure/RapidBoard.jspa?rapidView=12';
eq('lisible : service activé, même Jira', [jiraBoard(settings, URL12), jiraBoard({}, URL12), jiraBoard(settings, 'https://jira.test.pirate.test/boards/12'), jiraBoard(settings, 'https://miro.com/x')], [{ id: '12', live: true }, { id: '12', live: false }, null, null]);
const st = (id, key) => ({ id, statusCategory: { key } });
const issue = (n, status, who) => ({ key: `AB-${n}`, fields: { summary: `Ticket ${n}`, status, assignee: who ? { displayName: who } : null } });
let mode = 'scrum'; let list = []; const urls = [];
globalThis.fetch = async (url) => {
  urls.push(url); const u = new URL(url); const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (u.pathname.endsWith('/configuration')) return json({ type: mode, columnConfig: { columns: [{ name: 'À faire', statuses: [{ id: '1' }] }, { name: 'En cours', statuses: [{ id: '2' }, { id: '3' }] }, { name: 'Terminé', statuses: [{ id: '4' }] }] } });
  if (u.pathname.endsWith('/sprint')) return mode === 'simple' ? json({ errorMessages: ['Pas de sprint'] }, 400) : json({ values: mode === 'vide' ? [] : [{ id: 5, name: 'Sprint 49', endDate: '2027-01-08T10:00:00.000Z' }] });
  const from = Number(u.searchParams.get('startAt'));
  return json({ total: list.length, maxResults: 100, issues: list.slice(from, from + 100) });
};
list = [issue(1, st('1', 'new')), issue(2, st('3', 'indeterminate'), 'Léa'), issue(3, st('4', 'done')), issue(4, st('9', 'new'))];
let b = await readBoard(settings, '12');
eq('sprint : colonnes, hors colonnes écarté', [b.sprints[0].name, b.columns.map((c) => [c.name, c.doing, c.issues.map((i) => i.key).join()]), b.done, b.total, b.more], ['Sprint 49', [['À faire', false, 'AB-1'], ['En cours', true, 'AB-2'], ['Terminé', false, 'AB-3']], 1, 3, false]);
eq('   porteur et lien', [b.columns[1].issues[0].who, b.columns[1].issues[0].url], ['Léa', 'https://jira.test/browse/AB-2']);
list = Array.from({ length: 450 }, (_, n) => issue(n, st('1', 'new'))); const steps = [];
b = await readBoard(settings, '12', (t) => steps.push(t));
eq('beaucoup de tickets : limite dite, avancement', [b.total, b.more, steps], [300, true, ['Lecture des tickets, 100 sur 450…', 'Lecture des tickets, 200 sur 450…']]);
list = [issue(1, st('2', 'indeterminate'))];
for (mode of ['kanban', 'simple']) { urls.length = 0; b = await readBoard(settings, '12'); ok(`${mode} sans sprint : tickets non terminés`, b.sprints === null && b.total === 1 && /statusCategory/.test(urls.at(-1))); }
mode = 'vide'; urls.length = 0; b = await readBoard(settings, '12'); ok('aucun sprint actif : rien lu de plus', b.sprints.length === 0 && b.total === 0 && urls.length === 2);
