// Combinaisons modèle + langue (1.26) : migration depuis l'ancien format (réglage unique model / language,
// combinaisons de l'enregistreur 🎙 dans recSettings), jouée une seule fois. chrome.storage simulé.
import assert from 'node:assert';

const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => Object.fromEntries([k].flat().map((key) => [key, store[key]])),
  set: async (o) => Object.assign(store, structuredClone(o)),
} } };

const { ensureCombos, migrateCombos, defaultCombo, dictationCombo, withCombo, comboKey } = await import('../../lib/asrcombos.js');

// Ancien format : Canary en anglais réglé dans les réglages, deux combinaisons dans l'enregistreur 🎙
// (dont une en double avec la liste de départ, une autre propre à l'enregistreur).
store.settings = { provider: 'copilot', transcription: { engine: 'local', model: 'nemo-canary-1b-v2', language: 'EN', voices: false, deferred: true } };
store.recSettings = { comboId: 'x', combos: [
  { id: 'a', name: 'Rapide', model: 'nemo-parakeet-tdt-0.6b-v3', language: '' },
  { id: 'b', name: 'Whisper turbo', model: 'onnx-community/whisper-large-v3-turbo', language: 'fr' },
] };
let s = await ensureCombos();
const t = s.transcription;
assert.deepEqual(t.combos.map((c) => comboKey(c)), [
  'nemo-parakeet-tdt-0.6b-v3|', 'nemo-canary-1b-v2|fr', 'onnx-community/whisper-large-v3-turbo|fr', 'nemo-canary-1b-v2|en',
]);
assert.equal(t.combos[2].name, 'Whisper turbo');
assert.equal(t.combos[3].name, 'Mon réglage');
assert.equal(defaultCombo(s).id, 'nemo-canary-1b-v2|en', "l'ancien réglage devient la combinaison par défaut");
assert.equal(t.language, 'en');
assert.equal(t.voices, false, 'les autres réglages de transcription sont préservés');
assert.equal(t.deferred, true);
assert.equal(store.recSettings.combos.length, 2, "les données de l'enregistreur ne sont pas effacées");
console.log('migration :', t.combos.map((c) => c.name).join(' | '), '— par défaut :', defaultCombo(s).name);

// Jouée une seule fois : une liste modifiée par l'utilisateur n'est plus touchée.
store.settings.transcription.combos = store.settings.transcription.combos.slice(0, 1);
s = await ensureCombos();
assert.equal(s.transcription.combos.length, 1);
assert.equal(migrateCombos(s.transcription), null);

// Ancien réglage par défaut (Parakeet, langue automatique), pas d'enregistreur : les deux premières propositions.
const fresh = migrateCombos({ model: 'nemo-parakeet-tdt-0.6b-v3', language: '' });
assert.equal(fresh.combos.length, 2);
assert.equal(fresh.comboId, 'nemo-parakeet-tdt-0.6b-v3|');

// Le moteur reçoit le modèle et la langue de la combinaison ; le moteur API garde ses réglages.
const local = { transcription: { engine: 'local', combos: fresh.combos, comboId: fresh.comboId, model: 'x', language: 'de' } };
assert.deepEqual([withCombo(local, fresh.combos[1]).transcription.model, withCombo(local, fresh.combos[1]).transcription.language], ['nemo-canary-1b-v2', 'fr']);
const api = { transcription: { ...local.transcription, engine: 'api' } };
assert.equal(withCombo(api).transcription.language, 'de');
console.log('ok');

// Dictée du chat : sa propre combinaison, qui ne suit pas celle par défaut (changée par l'enregistreur).
{
  const combos = [{ id: 'nemo-parakeet-tdt-0.6b-v3|', name: 'Rapide', model: 'nemo-parakeet-tdt-0.6b-v3', language: '' },
    { id: 'nemo-canary-1b-v2|fr', name: 'Français', model: 'nemo-canary-1b-v2', language: 'fr' },
    { id: 'nemo-canary-1b-v2|en', name: 'Anglais', model: 'nemo-canary-1b-v2', language: 'en' }];
  const base = { engine: 'local', combos, comboId: 'nemo-canary-1b-v2|en', model: 'nemo-canary-1b-v2', language: 'en' };
  // Enregistrement sans le champ (versions précédentes) ou champ vide : la dictée suit celle par défaut, comme avant.
  assert.equal(dictationCombo({ transcription: base }).id, 'nemo-canary-1b-v2|en');
  assert.equal(dictationCombo({ transcription: { ...base, dictationComboId: '' } }).id, 'nemo-canary-1b-v2|en');
  const fixed = { transcription: { ...base, dictationComboId: 'nemo-canary-1b-v2|fr' } };
  assert.equal(dictationCombo(fixed).id, 'nemo-canary-1b-v2|fr', 'la dictée garde sa combinaison');
  assert.equal(withCombo(fixed, dictationCombo(fixed)).transcription.language, 'fr');
  assert.equal(defaultCombo(fixed).id, 'nemo-canary-1b-v2|en', 'celle par défaut ne change pas');
  // Combinaison supprimée de la liste : retour à celle par défaut.
  assert.equal(dictationCombo({ transcription: { ...base, dictationComboId: 'disparue|fr' } }).id, 'nemo-canary-1b-v2|en');
  console.log('dictée : combinaison propre, repli sur celle par défaut');
}
