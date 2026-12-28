// Animer une réunion (lib/meetingkit.js) : page gardée pour la série, board de l'invitation, synchronisation entre deux ordinateurs.
const ok = (label, cond, info = '') => { console.log(label, !!cond, cond ? '' : info); if (!cond) { console.error('ECHEC', label); process.exitCode = 1; } };
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])])),
  set: async (o) => { Object.assign(store, structuredClone(o)); },
} } };
const { seriesKey, cleanUrl, siteName, boardsIn, getKits, pageFor, savePage } = await import('../../lib/meetingkit.js');
const { mergeState } = await import('../../lib/sync.js');
const { toFiles, fromFiles } = await import('../../lib/githubsync.js');
const eq = (label, a, b) => ok(label, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));

ok('même série : date et numéro de sprint ignorés', seriesKey('Rétro Sprint 49 – 12/01') === seriesKey('retro sprint 50 - 26/01/2027') && seriesKey('Daily (2026-12-28)') === 'daily');
ok('   équipes distinctes', seriesKey('Daily équipe 1') !== seriesKey('Daily équipe 2'));
ok('   titre tout en chiffres', !!seriesKey('12/01'));
ok('adresses : http(s) seulement', !cleanUrl('javascript:alert(1)') && !cleanUrl('') && cleanUrl(' https://a.test ') === 'https://a.test/');
eq('noms', ['https://x.atlassian.net/jira/software/c/projects/AB/boards/12', 'https://j.test/secure/RapidBoard.jspa?rapidView=7', 'https://miro.com/app/board/x=/', 'https://www.site.test/a'].map(siteName), ['Board Jira', 'Board Jira', 'Miro', 'site.test']);
eq('boards de l’invitation', boardsIn('Bonjour, le board : https://miro.com/app/board/abc=/. Rejoindre https://teams.microsoft.com/l/x'), ['https://miro.com/app/board/abc=/']);
eq('   adresse coupée en fin d’aperçu : écartée', boardsIn(`${'x'.repeat(220)} https://miro.com/app/board/ab`), []);

const INVITE = 'https://miro.com/app/board/i=/';
const page = async (title, desc) => pageFor(await getKits(), { title, desc });
eq('rien de gardé : board de l’invitation, sinon rien', [(await page('Daily', INVITE)).invite, await page('Daily', '')], [true, null]);
await savePage('Daily Mobile 28/12', ' jira.test/boards/12 ');
eq('gardée pour toutes les séances, avant l’invitation', await page('Daily Mobile 29/12', INVITE), { url: 'https://jira.test/boards/12', name: 'Board Jira' });
await savePage('Daily Mobile', 'https://notes.test/daily'); ok('changée : remplacée', (await page('Daily Mobile')).url === 'https://notes.test/daily' && (await getKits()).length === 1);
let refused = 0; for (const url of ['bonjour', 'javascript:alert(1)', 'https://']) await savePage('Daily Mobile', url).catch(() => { refused++; });
ok('adresse invalide refusée, l’ancienne reste', refused === 3 && (await page('Daily Mobile')).name === 'notes.test');
await savePage('Daily Mobile', ''); ok('retirée, avec sa trace', await page('Daily Mobile') === null && !(await getKits()).length && store.tombstones['kit:daily mobile'] > 0);
// Format du build 35 : plusieurs liens nommés et un type ; le premier sert, son nom reste.
eq('ancien format', pageFor([{ key: 'daily', kind: 'daily', links: [{ url: 'https://a.test/', name: 'Notre board' }, { url: 'https://b.test/' }] }], { title: 'Daily' }), { url: 'https://a.test/', name: 'Notre board' });
ok('élément reçu abîmé : pas d’adresse piégée', pageFor([null, { key: 'daily', links: [{ url: 'javascript:alert(1)' }] }], { title: 'Daily' }) === null);

// Synchronisation : fichier kits.json.
const one = { meetingKits: [{ id: 'kit:daily', key: 'daily', links: [{ url: 'https://a.test/' }], updatedAt: 10 }] };
const files = toFiles(mergeState(one, {}, 100).remote);
ok('envoyé dans kits.json', JSON.parse(files['kits.json'])[0].key === 'daily' && !/meetingKits/.test(files['state.json']));
ok('reçu ailleurs', mergeState({}, fromFiles(files), 200).local.meetingKits[0].links[0].url === 'https://a.test/');
ok('retiré ici : retiré du dépôt', !mergeState({ meetingKits: [], tombstones: { 'kit:daily': 30 } }, fromFiles(files), 200).remote.meetingKits.length);
const none = mergeState({}, {}, 200); ok('jamais utilisé : rien d’ajouté', !('meetingKits' in none.local) && !('kits.json' in toFiles(none.remote)));
