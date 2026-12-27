// Minuteur de focus : durées, démarrage, pause, clôture, un seul ouvert à la fois, outils, synchronisation entre deux ordinateurs.
import assert from 'node:assert/strict';
let store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
  set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
}, onChanged: { addListener() {} } }, runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}` } };
const f = await import('../../lib/focus.js');
const { mergeState } = await import('../../lib/sync.js');
const { toFiles, fromFiles } = await import('../../lib/githubsync.js');
const real = Date.now; let now = new Date(2026, 0, 12, 9, 0).getTime(); Date.now = () => now;
const later = (min) => { now += min * 60000; };

for (const [text, min] of [['1 h 25', 85], ['1h25', 85], ['1:25', 85], ['1h', 60], ['45', 45], ['45 min', 45], ['1,5 h', 90], ['2 heures', 120], ['0', null], ['1h75', null], ['25h', null], ['abc', null], ['', null], ['-5', null]]) assert.equal(f.parseDuration(text), min, text);
assert.deepEqual([45, 60, 85, 125].map(f.durationText), ['45 min', '1 h', '1 h 25', '2 h 05']);
for (const m of [1, 45, 60, 85, 600]) assert.equal(f.parseDuration(f.durationText(m)), m);
assert.deepEqual([5000, 1504000, 5104000].map(f.clock), ['0:05', '25:04', '1:25:04']);

// Pause et reprise : seul le temps en marche compte.
const { item } = await f.startFocus({ issue: 'proj-12', title: 'Connexion lente', url: 'javascript:alert(1)' });
assert.deepEqual([item.issue, item.url, f.focusName(item)], ['PROJ-12', '', 'PROJ-12 · Connexion lente']);
later(20); await f.pauseFocus(item.id); later(60); await f.resumeFocus(item.id); later(5);
assert.equal(f.focusMinutes(f.openFocus(await f.getFocus())), 25);
assert.equal((await f.startFocus({ issue: 'PROJ-12' })).resumed, true); // même ticket : pas de deuxième minuteur
assert.equal((await f.getFocus()).length, 1);
// Autre sujet : le premier est clos, son temps gardé.
const { previous, item: second } = await f.startFocus({ title: 'Revue de code' });
assert.deepEqual([previous.id, f.focusMinutes(previous), !!previous.endedAt, f.openFocus(await f.getFocus()).id], [item.id, 25, true, second.id]);
assert.equal(await f.pauseFocus(item.id), null); // clos : plus rien ne le change
later(12); const review = await f.reviewFocus(second.id); later(30);
assert.deepEqual([review.review, f.focusMinutes(f.openFocus(await f.getFocus()))], [true, 12]);
await f.endFocus(second.id, { minutes: 15, issue: 'PROJ-9', logged: true });
assert.equal(f.openFocus(await f.getFocus()), null);

const tools = f.focusTools((name) => ({ name }));
assert.equal(await tools.focus_read.run({}), 'Du 2026-01-05 au 2026-01-12, 40 min en tout :\n- 2026-01-12 | PROJ-12 · Connexion lente | 25 min | pas saisi\n- 2026-01-12 | PROJ-9 · Revue de code | 15 min | saisi dans Tempo');
assert.equal(await tools.focus_stop.run({}), 'Aucun minuteur en cours.');
assert.match(await tools.focus_start.run({ issue: 'PROJ-1' }), /^Minuteur lancé sur « PROJ-1 »\.$/); later(3);
assert.match(await tools.focus_start.run({ issue: 'PROJ-2' }), /clos avec 3 min, pas encore saisi/);
assert.match(await tools.focus_stop.run({}), /Rien n'est encore saisi/);

// Synchronisation : réunion des sessions, la version la plus récente gagne, une suppression est respectée partout.
const here = await f.getFocus();
const files = toFiles(mergeState({ focus: here }, {}, now).remote);
assert.ok(JSON.parse(files['focus.json']).length === here.length && !/PROJ-12/.test(files['state.json']));
const other = { ...here[0], id: 'focus:autre', updatedAt: now - 5 };
let m = mergeState({ focus: [other, { ...here.at(-1), title: 'Corrigé ici', updatedAt: now + 5 }] }, fromFiles(files), now);
assert.equal(m.local.focus.length, here.length + 1);
assert.equal(m.remote.focus.find((x) => x.id === here.at(-1).id).title, 'Corrigé ici');
await f.deleteFocus(here[0].id);
m = mergeState({ focus: store.focus, tombstones: store.tombstones }, fromFiles(files), now);
assert.ok(!m.remote.focus.some((x) => x.id === here[0].id));
m = mergeState({}, {}, now); assert.ok(!('focus' in m.local) && !('focus.json' in toFiles(m.remote))); // jamais utilisé : rien d'ajouté
Date.now = real;
console.log('minuteur : OK');
