// Export / import des voix avec leurs identités : sans l'annuaire, les voix importées apparaissaient « sans identité ».
import assert from 'node:assert';

const device = (data = {}) => {
  const store = structuredClone(data);
  return { storage: { local: {
    get: async (keys) => (keys == null ? { ...store } : Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, structuredClone(store[k])]))),
    set: async (o) => { Object.assign(store, structuredClone(o)); },
    remove: async (k) => { for (const x of [k].flat()) delete store[x]; },
  } }, store };
};
const vec = (i) => Array.from({ length: 8 }, (_, j) => (i === j ? 1 : 0));
const { exportVoicesWithPeople, importVoicesWithPeople, getDirectory } = await import('../../lib/directory.js');

// Ordinateur A : deux voix sous leur nom complet, annuaire de trois personnes (dont une sans voix).
const A = device({
  voices: { 'Alice Lebois': { vec: vec(0), n: 3, at: 1 }, 'Paul Durand': { vec: vec(1), n: 2, at: 1 } },
  recSettings: { nicknames: 'Alice Lebois = Alice\nPaul Durand = Paul\nSans Voix = Sans', userName: 'Erwan' },
});
globalThis.chrome = A;
const file = JSON.parse(JSON.stringify(await exportVoicesWithPeople()));
assert.deepStrictEqual(file.people.map((p) => p.full).sort(), ['Alice Lebois', 'Paul Durand'], 'seulement les personnes qui ont une voix exportée');
assert.ok(!JSON.stringify(file).includes('Sans Voix') && !JSON.stringify(file).includes('Erwan'), 'rien d\'autre ne sort');

// Ordinateur B, neuf : les identités arrivent avec les voix.
const B = device();
globalThis.chrome = B;
const r = await importVoicesWithPeople(file);
assert.deepStrictEqual([r.added, r.merged, r.people], [2, 0, 2]);
assert.deepStrictEqual((await getDirectory()).map((p) => `${p.full}=${p.nick}`), ['Alice Lebois=Alice', 'Paul Durand=Paul']);

// Réimport : rien de plus, et l'annuaire d'ici n'est pas modifié (nom affiché local conservé).
B.store.recSettings = { nicknames: 'Alice Lebois = Ali\nPaul Durand = Paul' };
const again = await importVoicesWithPeople(file);
assert.strictEqual(again.people, 0);
assert.strictEqual((await getDirectory())[0].nick, 'Ali', 'le nom affiché d\'ici est gardé');

// Ancien fichier (voix seules, sans personnes) : importé comme avant.
const C = device();
globalThis.chrome = C;
const old = await importVoicesWithPeople({ kind: 'mia-voices', version: 1, voices: file.voices });
assert.deepStrictEqual([old.added, old.people], [2, 0]);
assert.deepStrictEqual(await getDirectory(), []);
// Personnes mal formées ignorées.
const odd = await importVoicesWithPeople({ voices: {}, people: [null, { full: 'X' }, { full: ' ', nick: 'y' }, { full: 'Zoé Martin', nick: 'Zoé' }] });
assert.strictEqual(odd.people, 1);
// Sans personne à exporter : le fichier garde son format d'avant.
globalThis.chrome = device({ voices: { Solo: { vec: vec(2), n: 1, at: 1 } } });
assert.ok(!('people' in await exportVoicesWithPeople()));
console.log('voices-people : OK');
