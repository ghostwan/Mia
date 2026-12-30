// Développer avec Mia, fiche par dépôt (lib/reponotes.js) : même dépôt malgré un déménagement, pas de secret, synchronisation note par note.
import assert from 'node:assert';
const store = {}; globalThis.chrome = { storage: { onChanged: { addListener() {} }, local: { get: async (k) => structuredClone(Object.fromEntries([].concat(k).filter((x) => x in store).map((x) => [x, store[x]]))), set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
const { repoKey, addNote, editNote, removeNote, notesOf, notesText, noteTools } = await import('../../lib/reponotes.js'); const { mergeState } = await import('../../lib/sync.js'); const { toFiles, fromFiles } = await import('../../lib/githubsync.js');

const old = { name: 'app', url: 'git@ancien.corp.test:Mobile/App.git', dir: '/a/app' };
for (const url of ['https://nouveau.corp.test/mobile/app', 'https://x@nouveau.corp.test/mobile/app.git/', 'ssh://git@nouveau.corp.test:2222/mobile/app.git']) assert.strictEqual(repoKey({ url }), repoKey(old), url);
assert.notStrictEqual(repoKey({ url: 'git@a.fr:mobile/autre.git' }), repoKey(old)); assert.strictEqual(repoKey({ dir: '/x/Seul', name: 'x' }), 'dossier:seul');
const n = await addNote(old, '  Lancer ./scripts/setup.sh\n\n\navant   Gradle '); assert.strictEqual(n.text, 'Lancer ./scripts/setup.sh\navant Gradle'); assert.ok((await addNote(old, n.text.toUpperCase())).known);
for (const t of ['', 'token: glpat-aaaaaaaaaaaaaaaaaaaa', 'mot de passe : hunter2222']) await assert.rejects(addNote(old, t), undefined, t);
await editNote(n.id, 'SDK 36 requis'); assert.deepStrictEqual((await notesOf({ url: 'https://nouveau.corp.test/mobile/app' })).map((x) => x.text), ['SDK 36 requis']); assert.match(notesText(await notesOf(old)), new RegExp(`\\[${n.id}\\] SDK 36 requis`)); assert.strictEqual(notesText([]), '');
const said = []; const tool = noteTools((x) => x, { repoOf: async () => old }).code_note; const ctx = { code: { record: (x) => said.push(x) } };
await tool.run({ text: 'Drapeau debugPanier' }, ctx); await assert.rejects(tool.run({ id: 'absent', text: 'x' }, ctx), /inconnue/); const extra = (await notesOf(old))[1]; await tool.run({ id: extra.id, remove: true }, ctx); assert.deepStrictEqual(said.map((x) => x.title), ['Noté dans la fiche', 'Retiré de la fiche']);
// Deux ordinateurs : chacun garde ses ajouts, une note retirée ne revient pas ; jamais servie = rien d'ajouté.
const other = { repoNotes: [{ ...extra }, { id: 'b', repo: 'mobile/app', text: 'ailleurs', updatedAt: 5 }] }; const m = mergeState({ repoNotes: store.repoNotes, tombstones: store.tombstones }, other, Date.now());
assert.deepStrictEqual(m.local.repoNotes.map((x) => x.text).sort(), ['SDK 36 requis', 'ailleurs']); const files = toFiles(m.remote); assert.ok(JSON.parse(files['repos.json']).length === 2 && !/repoNotes/.test(files['state.json'])); assert.strictEqual(fromFiles(files).repoNotes?.length ?? fromFiles(files).remote?.repoNotes?.length, 2);
const none = mergeState({}, {}, 1); assert.ok(!('repoNotes' in none.local) && !('repos.json' in toFiles(none.remote)));
assert.ok(await removeNote(n.id) && !(await notesOf(old)).length); console.log('Fiche par dépôt : OK');
