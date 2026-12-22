// Icône et nom choisis pour un onglet (lib/tabmarks.js) : adresses, stockage, synchronisation entre deux ordinateurs.
const ok = (label, cond) => { console.log(label, cond); if (!cond) { console.error('ECHEC', label); process.exitCode = 1; } };
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])])),
  set: async (o) => { Object.assign(store, structuredClone(o)); },
} } };
const { canMark, iconKeys, iconFor, nameFor, getTabMarks, saveTabIcon, removeTabIcon, saveTabName, tabIconUrl } = await import('../../lib/tabmarks.js');
const { mergeState } = await import('../../lib/sync.js');
const { toFiles, fromFiles } = await import('../../lib/githubsync.js');
const P = '<path d="M12 3v18"/>', Q = '<path d="M3 12h18"/>';
const A = 'https://jira.test/browse/A-1?x=1', B = 'https://jira.test/browse/B-2';

ok('adresse : ancre ignorée', iconKeys(`${A}#c12`)[0] === `page:${A}`);
ok('   sauf si elle fait office d\'adresse', iconKeys('https://m.test/app#/boite')[0] === 'page:https://m.test/app#/boite');
ok('pages internes refusées', !canMark('chrome://settings') && !canMark('chrome-extension://x/y.html') && !iconKeys(undefined).length);

await saveTabIcon(A, { svg: P, text: 'un trait', color: 'vert' });
let list = await getTabMarks();
ok('page : cette page seulement', iconFor(list, A).svg === P && !iconFor(list, A).site && iconFor(list, B) === null);
await saveTabName(A, '  Mon\n ticket ');
list = await getTabMarks();
ok('nom ajouté sans perdre l\'icône', list.length === 1 && nameFor(list, A) === 'Mon ticket' && iconFor(list, A).color === 'vert' && nameFor(list, B) === '');
await saveTabIcon(B, { svg: Q });
await saveTabIcon(A, { svg: Q, site: true });
list = await getTabMarks();
ok('tout le site : l\'icône de la page cède, son nom reste', iconFor(list, A).site && iconFor(list, A).svg === Q && nameFor(list, A) === 'Mon ticket' && iconFor(list, 'https://jira.test/').site);
ok('   une autre page garde la sienne', !iconFor(list, B).site);
ok('retirer', await removeTabIcon(B) && iconFor(await getTabMarks(), B).site && await removeTabIcon(B) && iconFor(await getTabMarks(), B) === null && !(await removeTabIcon(B)));
await saveTabName(A, '');
ok('tout retiré : liste vide, traces gardées', !(await getTabMarks()).length && !!store.tombstones[`tab:page:${A}`] && !!store.tombstones['tab:site:jira.test']);
let refused = 0;
for (const args of [['chrome://settings', { svg: P }], [A, { svg: '<script>x</script>' }]]) await saveTabIcon(...args).catch(() => { refused++; });
ok('refusé : page interne, tracé piégé', refused === 2 && !(await getTabMarks()).length);
ok('image : tracé et couleur', decodeURIComponent(tabIconUrl(P, 'vert')).includes(P) && tabIconUrl(P, 'vert') !== tabIconUrl(P, null) && tabIconUrl(P, 'inconnue') === tabIconUrl(P, null));

// Synchronisation : fichier tabmarks.json du dépôt.
const mark = (key, updatedAt, extra) => ({ id: `tab:${key}`, key, updatedAt, ...extra });
const one = { tabMarks: [mark(`page:${A}`, 10, { svg: P, name: 'Ticket' })] };
let m = mergeState(one, {}, 100);
const files = toFiles(m.remote);
ok('envoyé dans tabmarks.json', JSON.parse(files['tabmarks.json'])[0].svg === P && !/tabMarks/.test(files['state.json']));
m = mergeState({}, fromFiles(files), 200);
ok('reçu sur un autre ordinateur', iconFor(m.local.tabMarks, A).svg === P && nameFor(m.local.tabMarks, A) === 'Ticket');
m = mergeState({ tabMarks: [mark(`page:${A}`, 20, { svg: Q })] }, fromFiles(files), 200);
ok('même page des deux côtés : la plus récente, sans doublon', m.local.tabMarks.length === 1 && m.local.tabMarks[0].svg === Q);
m = mergeState({ tabMarks: [], tombstones: { [`tab:page:${A}`]: 30 } }, fromFiles(files), 200);
ok('retirée ici : retirée du dépôt', !m.remote.tabMarks.length);
m = mergeState({}, {}, 200);
ok('jamais utilisée : rien d\'ajouté', !('tabMarks' in m.local) && !('tabmarks.json' in toFiles(m.remote)));
ok('tracé piégé reçu : jamais posé', iconFor([mark(`page:${A}`, 1, { svg: `${P}<script>x</script>` })], A) === null);
