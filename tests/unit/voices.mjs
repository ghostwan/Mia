// Export / import des voix apprises : fusion pondérée, ajout, validation. chrome.storage simulé.
import assert from 'node:assert';

const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => (k === 'voices' || k?.[0] === 'voices' ? { voices: store.voices } : { ...store }),
  set: async (o) => Object.assign(store, o),
} } };

const { learnVoice, getVoices, exportVoices, importVoices } = await import('../../lib/voices.js');

// Deux voix apprises sur un autre ordinateur
const A = Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0));
const B = Array.from({ length: 32 }, (_, i) => (i === 1 ? 1 : 0));
await learnVoice('Camille', A);
await learnVoice('Paul', B);
const exported = await exportVoices();
assert.equal(exported.kind, 'mia-voices');
assert.deepEqual(Object.keys(exported.voices).sort(), ['Camille', 'Paul']);
console.log('export: kind', exported.kind, '| voix', Object.keys(exported.voices).sort().join());

// Import dans une instance « Mia » qui a déjà Camille (fusion) et pas Paul (ajout)
store.voices = {};
await learnVoice('Camille', A);
const before = (await getVoices()).Camille.n;
const { added, merged } = await importVoices(exported);
const after = await getVoices();
const norm = Math.hypot(...after.Camille.vec);
console.log('import: ajoutées', added, '| fusionnées', merged, '| Paul présent', !!after.Paul, '| Camille échantillons', before, '→', after.Camille.n, '| vecteur normé', Math.abs(norm - 1) < 1e-3);
assert.equal(after.Camille.n, before + 1); assert.equal(added, 1); assert.equal(merged, 1); assert.ok(after.Paul); assert.ok(Math.abs(norm - 1) < 1e-3);

// Fichier illisible
let threw = false;
try { await importVoices({ nope: true }); } catch { threw = true; }
// un objet sans .voices est traité comme la map elle-même : « nope » n'est pas une voix valide -> 0 ajout
const r = await importVoices({});
console.log('robustesse: objet vide ->', JSON.stringify(r), '| format brut toléré:', !threw);
assert.deepEqual(r, { added: 0, merged: 0 }); assert.equal(threw, false);
console.log('OK');
