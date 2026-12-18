// Ancien fournisseur « GitHub Copilot » sans la CLI (retiré) : installation neuve sur la CLI Copilot, réglages
// à l'ancien format migrés à la lecture (rien n'est écrit au démarrage).
import assert from 'node:assert';

let store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
    set: async (o) => { Object.assign(store, structuredClone(o)); },
    remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
  }, onChanged: { addListener() {} } },
  runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}` },
};
const { getSettings, saveSettings } = await import('../../lib/storage.js');

const cases = [
  ['installation neuve : CLI Copilot', undefined, 'copilot-cli'],
  ['ancien format sans fournisseur (défaut copilot jusqu\'à la 1.65) : CLI Copilot', { userName: 'A' }, 'copilot-cli'],
  ['ancien fournisseur copilot : CLI Copilot', { provider: 'copilot' }, 'copilot-cli'],
  ['ancien fournisseur copilot, case cochée : CLI Copilot', { provider: 'copilot', experimental: { copilotApi: true }, copilot: { domain: 'github.com', clientId: 'x' } }, 'copilot-cli'],
  ['ancien fournisseur copilot, case décochée : CLI Copilot', { provider: 'copilot', experimental: { copilotApi: false } }, 'copilot-cli'],
  ['autre fournisseur : gardé', { provider: 'anthropic' }, 'anthropic'],
  ['ancienne case cochée avec un autre fournisseur : gardé', { provider: 'custom', experimental: { copilotApi: true } }, 'custom'],
];
for (const [label, settings, provider] of cases) {
  store = settings ? { settings: structuredClone(settings) } : {};
  const s = await getSettings();
  assert.strictEqual(s.provider, provider, label);
  assert.deepStrictEqual(store.settings, settings, `${label} : rien n'est écrit à la lecture`);
  console.log('✓', label);
}
// Anciennes clés de connexion (copilotAuth, copilotSession) : présentes sans gêner la lecture, laissées en place.
store = { settings: { provider: 'copilot' }, copilotAuth: { oauthToken: 'gho_x', login: 'moi' }, copilotSession: { token: 't' } };
assert.strictEqual((await getSettings()).provider, 'copilot-cli');
assert.ok(store.copilotAuth && store.copilotSession, 'anciennes clés non supprimées');
console.log('✓ anciennes clés copilotAuth / copilotSession : sans effet, laissées en place');
// Le premier enregistrement fige le résultat de la migration.
store = { settings: { provider: 'copilot', experimental: { copilotApi: true } } };
await saveSettings({ userName: 'B' });
assert.strictEqual(store.settings.provider, 'copilot-cli');
console.log('✓ enregistrement : migration figée');

// Connecteurs vus dans la CLI de cet ordinateur (clé locale « cliMcp ») : lus avec les réglages, jamais réenregistrés.
const { saveMcpSeen } = await import('../../lib/storage.js');
store = { settings: { provider: 'copilot-cli' } };
await saveMcpSeen('copilot', [{ name: 'notion', label: 'Notion', status: 'connected', source: 'user', error: '' }]);
assert.deepStrictEqual((await getSettings()).mcpSeen, [{ name: 'notion', label: 'Notion', status: 'connected' }]);
await saveSettings({ userName: 'C' });
assert.ok(!('mcpSeen' in store.settings), 'pas dans les réglages enregistrés (ni synchronisés)');
assert.strictEqual((await getSettings()).mcpSeen?.length, 1);
console.log('✓ connecteurs de la CLI : joints à la lecture, jamais enregistrés');
