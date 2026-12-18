// Surveiller une page : nettoyage du relevé, différence par lignes, pages dues, anciens enregistrements.
import assert from 'node:assert';
const store = { watches: [{ id: 'old', url: 'https://x.test/a', every: 7, checkedAt: 0, text: 'a' }] };
globalThis.chrome = { storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } } };
const w = await import('../../lib/watch.js');

assert.strictEqual(w.normalizeText('  Statut :   En cours \n\nil y a 3 min\n5 minutes ago\nPrix  12 €'), 'Statut : En cours\nPrix 12 €');
const d = w.lineDiff('Statut : En cours\nPrix 12 €\nPrix 12 €', 'Prix 12 €\nStatut : En revue\nPrix 12 €\nAvis 4');
assert.deepStrictEqual(d, { removed: ['Statut : En cours'], added: ['Statut : En revue', 'Avis 4'] });
assert.deepStrictEqual(w.lineDiff('b\na', 'a\nb'), { removed: [], added: [] }, 'ordre indifférent');

// Ancien enregistrement : fréquence invalide → 30 min, champs absents remplis.
const [old] = await w.getWatches();
assert.strictEqual(old.every, 30);
assert.deepStrictEqual([old.history, old.summary, old.what, old.via], [[], '', '', 'page']);

const now = 10_000_000;
const list = [
  { id: 'a', every: 30, checkedAt: now - 31 * 60000 },
  { id: 'b', every: 60, checkedAt: now - 20 * 60000 },
  { id: 'c', every: 15, checkedAt: now - 60 * 60000 },
  { id: 'd', every: 15, checkedAt: 0 }, { id: 'e', every: 15, checkedAt: 1 },
];
assert.deepStrictEqual(w.dueWatches(list, now).map((x) => x.id), ['d', 'e', 'c'], 'les plus en retard, 3 au plus');

assert.match(w.watchLine({ id: 'i', title: 'T', url: 'u', every: 60, changedAt: now - 120 * 60000, summary: 'Prix : 12 € → 10 €', checkedAt: now }, now), /toutes les 1 h \| vérifiée à l'instant \| changement il y a 2 h : Prix/);
assert.strictEqual(await w.removeWatch('https://x.test/a'), 1, 'retrait par adresse');
console.log('watch: ok');
