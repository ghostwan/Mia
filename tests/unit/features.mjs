// Modules de Mia (to-do, services) à la place de l'ancien « Mode Dia » : migration des réglages
// existants, installation neuve façon Dia, outils et skills selon les modules.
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
const { getSettings, saveSettings, feature, diaBase } = await import('../../lib/storage.js');
const { getAllSkills } = await import('../../lib/skills.js');

const all = { todo: true, services: true };
const none = { todo: false, services: false };
const cases = [
  ['installation neuve : socle façon Dia', {}, none],
  ['ancien réglage sans Mode Dia : tout reste activé', { settings: { provider: 'custom' } }, all],
  ['ancien Mode Dia désactivé : tout activé', { settings: { diaMode: false } }, all],
  ['ancien Mode Dia activé : aucun module', { settings: { diaMode: true } }, none],
  ['modules déjà choisis : respectés', { settings: { diaMode: true, features: { todo: true } } }, { todo: true, services: false }],
];
for (const [label, initial, expected] of cases) {
  store = structuredClone(initial);
  const s = await getSettings();
  assert.deepStrictEqual(s.features, expected, label);
  assert.strictEqual(diaBase(s), !Object.values(expected).some(Boolean), `${label} : socle`);
}

// Un enregistrement fige le choix migré (un ancien utilisateur garde tout en changeant un module).
store = { settings: { provider: 'custom' } };
await saveSettings({ features: { todo: false } });
assert.deepStrictEqual(store.settings.features, { todo: false, services: true }, 'migration figée à l’enregistrement');
assert.strictEqual(feature(await getSettings(), 'todo'), false);

// Ancien module Sprint (retiré en 1.93) seul coché : socle façon Dia, la valeur enregistrée est conservée telle quelle.
store = { settings: { features: { sprint: true, todo: false } } };
assert.strictEqual(diaBase(await getSettings()), true, 'sprint seul : socle');
await saveSettings({ language: 'fr' });
assert.strictEqual(store.settings.features.sprint, true, 'ancienne valeur gardée');

// Skills intégrés : /todo et /tache avec la to-do ; plus de /note.
store = { settings: { features: { todo: true } } };
let ids = (await getAllSkills()).map((s) => s.id);
assert.ok(ids.includes('todo') && ids.includes('tache') && !ids.includes('note'), 'skills de la to-do seulement');
store = { settings: { features: {} } };
ids = (await getAllSkills()).map((s) => s.id);
assert.ok(!ids.includes('todo') && !ids.includes('note') && ids.includes('resumer'), 'socle : skills génériques');
// Tableaux blancs Confluence : consigne pour le connecteur Atlassian, en mode Copilot CLI avec le module Services.
const { buildSystemPrompt } = await import('../../lib/prompt.js');
const board = /whiteboard/;
store = { settings: { provider: 'copilot-cli', features: { services: true }, services: { confluence: { enabled: true } } } };
assert.ok(board.test(await buildSystemPrompt(await getSettings())), 'tableau blanc : consigne en CLI avec Services');
store = { settings: { provider: 'copilot-cli', features: { todo: true } } };
assert.ok(!board.test(await buildSystemPrompt(await getSettings())), 'tableau blanc : rien sans Services');
store = { settings: { provider: 'custom', features: { services: true }, services: { confluence: { enabled: true } } } };
assert.ok(!board.test(await buildSystemPrompt(await getSettings())), 'tableau blanc : rien hors CLI');
// Applications locales : le vrai dossier et les outils de Mia sont donnés à l'agent (sinon un agent CLI cherche
// sur tout le disque ou écrit dans une ancienne copie git), avec ou sans module.
for (const features of [{ services: true }, {}]) {
  store = { settings: { provider: 'copilot-cli', features, experimental: { apps: true }, sync: { github: { repo: 'moi/mia-data' } } } };
  const withApps = await buildSystemPrompt(await getSettings(), { tools: ['list_apps', 'read_app', 'create_app', 'update_app'] });
  assert.ok(withApps.includes('~/.mia/applications/moi-mia-data') && /read_app puis create_app ou update_app/.test(withApps), `apps : dossier et outils donnés (${JSON.stringify(features)})`);
  assert.ok(!/~\/\.mia\/applications/.test(await buildSystemPrompt(await getSettings(), { tools: ['list_tabs'] })), 'apps : rien sans les outils');
}
const { boardCapture } = await import('../../lib/prompt.js');
const cli = { provider: 'copilot-cli', features: { services: true }, services: { confluence: { enabled: true } } };
assert.ok(boardCapture(cli, 'https://x.atlassian.net/wiki/spaces/SE/whiteboard/6939213885'), 'capture : tableau blanc');
assert.ok(!boardCapture(cli, 'https://x.atlassian.net/wiki/spaces/SE/pages/123'), 'capture : pas une page');
assert.ok(!boardCapture({ ...cli, provider: 'custom' }, 'https://x.atlassian.net/wiki/spaces/SE/whiteboard/1'), 'capture : hors CLI');
console.log('features: ok');
