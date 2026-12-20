// Préréglages du fournisseur « Compatible OpenAI » (services à offre gratuite) : reconnaissance par l'URL,
// clé d'un autre service effacée, modèles gratuits en tête.
import assert from 'node:assert';
const { presetOf, presetPatch, sortPresetModels } = await import('../../lib/endpoints.js');

assert.strictEqual(presetOf('https://openrouter.ai/api/v1/')?.id, 'openrouter');
assert.strictEqual(presetOf('http://localhost:11434/v1')?.id, 'ollama');
assert.strictEqual(presetOf('https://passerelle.exemple/v1'), null);
console.log('✓ préréglage déduit de l’URL (barre finale ignorée), sinon personnalisé');

const s = (baseUrl, apiKey) => ({ custom: { baseUrl, apiKey } });
assert.deepStrictEqual(presetPatch(s('https://passerelle.exemple/v1', 'cle-passerelle'), 'gemini'),
  { custom: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: '' } });
assert.strictEqual(presetPatch(s('https://openrouter.ai/api/v1', 'cle-or'), 'openrouter').custom.apiKey, 'cle-or');
assert.strictEqual(presetPatch(s('', ''), ''), null);
console.log('✓ changer de service efface la clé de l’autre ; même service : clé gardée ; personnalisé : rien');

const m = (...ids) => ids.map((id) => ({ id, name: id }));
assert.deepStrictEqual(sortPresetModels('https://openrouter.ai/api/v1', m('a/payant', 'b/libre:free')).map((x) => x.name),
  ['b/libre:free · gratuit', 'a/payant']);
assert.deepStrictEqual(sortPresetModels('https://generativelanguage.googleapis.com/v1beta/openai',
  m('models/gemini-pro', 'models/text-embedding-004', 'models/gemini-flash-lite', 'models/gemini-flash')).map((x) => x.id),
  ['models/gemini-flash', 'models/gemini-flash-lite', 'models/gemini-pro']);
assert.deepStrictEqual(sortPresetModels('https://passerelle.exemple/v1', m('z', 'a')).map((x) => x.id), ['z', 'a']);
console.log('✓ modèles : gratuits ou conseillés en tête, embeddings retirés, service personnalisé inchangé');
