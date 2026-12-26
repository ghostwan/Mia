// Réglages de Mia depuis le chat (lib/settingstool.js) : liste blanche cohérente avec les réglages et leur page,
// réglages sensibles refusés, écriture seulement après validation, valeurs par défaut et anciens formats respectés.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

let store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
    set: async (o) => { Object.assign(store, structuredClone(o)); },
    remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
  }, onChanged: { addListener() {} } },
  runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}` },
};
const { DEFAULT_SETTINGS, getSettings } = await import('../../lib/storage.js');
const { SWITCHES, LOCKED, findSwitch, lockedWhy, searchSwitches, settingsTools } = await import('../../lib/settingstool.js');

const at = (o, key) => key.split('.').reduce((x, k) => x?.[k], o);
const html = readFileSync(new URL('../../options/options.html', import.meta.url), 'utf8');
const paneOf = (box) => {
  const i = html.search(new RegExp(`<input[^>]*id="${box}"[^>]*>`));
  if (i < 0) return null;
  return [...html.slice(0, i).matchAll(/<section class="tabpane" data-tab="(\w+)"/g)].at(-1)?.[1];
};

// Chaque interrupteur : un booléen des réglages par défaut, une case à cocher de la page, dans le bon onglet.
for (const s of SWITCHES) {
  assert.strictEqual(typeof at(DEFAULT_SETTINGS, s.key), 'boolean', `${s.key} : booléen des réglages par défaut`);
  assert.strictEqual(paneOf(s.box), s.tab, `${s.key} : case #${s.box} dans l'onglet ${s.tab}`);
  assert.ok(new RegExp(`<input[^>]*id="${s.box}"[^>]*>`).exec(html)[0].includes('checkbox'), `${s.key} : #${s.box} est une case`);
}
// Toute case de la page de réglages est soit modifiable depuis le chat, soit écartée ici pour une raison dite :
// une nouvelle case oblige à choisir (SWITCHES, ou LOCKED si elle fait sortir des données ou élargit l'agent).
const APART = {
  'gh-full': 'synchronisation', 'gh-private': 'synchronisation', 'gh-transcripts': 'synchronisation', 'gh-agenda': 'synchronisation', 'gh-voices': 'synchronisation', 'gh-secrets': 'synchronisation',
  'cli-allow-all': "autorisation de l'agent", 'cli-shell-write': "autorisation de l'agent", 'exp-terminal': 'terminal', 'exp-self-improve': 'auto-amélioration',
  'fav-chrome': 'autorisation Chrome à accorder par un clic', 'cli-workiq-off': 'case inversée (« Désactiver »)', 'self-update': 'mode développement seulement',
  'rec-voices-all': "réglage de l'enregistreur (recSettings)", 'rec-first-names': "réglage de l'enregistreur (recSettings)",
};
const boxes = [...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map((m) => /id="([^"]+)"/.exec(m[0])?.[1]);
assert.ok(boxes.every(Boolean), 'toute case des réglages a un id');
const known = new Set([...SWITCHES.map((s) => s.box), ...Object.keys(APART)]);
assert.deepStrictEqual(boxes.filter((b) => !known.has(b)), [], 'case des réglages absente de SWITCHES (lib/settingstool.js) et de APART');
assert.deepStrictEqual(SWITCHES.filter((s) => APART[s.box]).map((s) => s.box), [], 'case à la fois modifiable et écartée');
assert.strictEqual(new Set(SWITCHES.map((s) => s.key)).size, SWITCHES.length, 'identifiants uniques');
assert.strictEqual(new Set(SWITCHES.map((s) => s.box)).size, SWITCHES.length, 'cases uniques');
assert.strictEqual(new Set(SWITCHES.map((s) => s.label)).size, SWITCHES.length, 'libellés uniques');

// Jamais depuis le chat : synchronisation (jetons, empreintes vocales), autorisations de l'agent, terminal.
for (const key of ['sync.github.secrets', 'sync.github.voices', 'sync.github.private', 'sync.github.full', 'copilotCli.allowAll', 'copilotCli.shellWrite', 'experimental.terminal', 'experimental.selfImprove', 'favorites.chrome']) {
  assert.ok(lockedWhy(key), `${key} : verrouillé`);
  assert.ok(!findSwitch(key), `${key} : absent de la liste blanche`);
}
assert.ok(!SWITCHES.some((s) => LOCKED.some(([prefix]) => s.key.startsWith(prefix))), 'aucun interrupteur sous un préfixe verrouillé');
assert.ok(!SWITCHES.some((s) => /(api|app)key|secret|token$|\.pat$/i.test(s.key)), 'aucun jeton ni clé');

assert.strictEqual(findSwitch('experimental.topics').label, 'Suivi de sujets');
assert.strictEqual(findSwitch('suivi de SUJETS').key, 'experimental.topics', 'retrouvé par son libellé');
assert.deepStrictEqual(searchSwitches('recherche web').map((s) => s.key).sort(), ['favorites.google', 'webSearch']);
assert.strictEqual(searchSwitches('').length, SWITCHES.length);
assert.deepStrictEqual(searchSwitches('le suivi des sujets').map((s) => s.key), ['experimental.topics'], 'ceux qui contiennent le plus de mots');

const fn = (name, description, properties, required) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const T = settingsTools(fn);
const refused = async (a) => { try { await T.settings_set.check(a); return ''; } catch (e) { return e.message; } };

// Installation neuve.
store = {};
assert.match(await refused({ setting: 'sync.github.secrets', enabled: true }), /ne se change pas depuis le chat.*Synchronisation/);
assert.match(await refused({ setting: 'copilotCli.allowAll', enabled: true }), /ne se change pas depuis le chat/);
assert.match(await refused({ setting: 'inconnu', enabled: true }), /réglage inconnu/);
assert.match(await refused({ setting: 'experimental.topics', enabled: 'oui' }), /true .* ou false/);
assert.strictEqual(await refused({ setting: 'experimental.topics', enabled: true }), '');

const list = await T.settings_list.run({});
assert.match(list, /Réglages → Personnalisation\n/);
assert.match(list, /- experimental\.topics — Suivi de sujets \(expérimental\) : désactivé/);
assert.match(list, /- webSearch — Recherche web : laisser Mia chercher sur le web : activé/);
assert.ok(!/secrets|allowAll|shellWrite|terminal/.test(list), 'rien de verrouillé dans la liste');
assert.ok(list.length < 12000, 'liste entière sous la limite des résultats');
assert.match(await T.settings_list.run({ query: 'zzz' }), /^Aucun réglage ne correspond à « zzz »/);
assert.strictEqual((await T.settings_list.run({ query: 'sujets' })).split('\n').filter((l) => l.startsWith('- ')).length, 1);

// Carte : réglage, avant → après, où le retrouver. Rien n'est écrit avant la validation.
const card = await T.settings_set.confirm({ setting: 'experimental.topics', enabled: true });
assert.strictEqual(card.title, 'Activer ce réglage de Mia ?');
assert.deepStrictEqual(card.fields.map((f) => f.show()), ['Suivi de sujets (expérimental)', 'désactivé → activé', 'Réglages → Personnalisation']);
assert.deepStrictEqual(store, {}, 'aucune écriture avant validation');
assert.match(await T.settings_set.run({ setting: 'experimental.topics', enabled: true }), /^✓ « Suivi de sujets » \(expérimental\) activé \(Réglages → Personnalisation\)\.$/);
assert.strictEqual((await getSettings()).experimental.topics, true);
assert.strictEqual(await T.settings_set.confirm({ setting: 'experimental.topics', enabled: true }), undefined, 'déjà activé : pas de carte');
assert.match(await T.settings_set.run({ setting: 'experimental.topics', enabled: true }), /déjà activé/);

// Réglage vrai par défaut, absent des réglages enregistrés : lu activé, puis coupé.
assert.strictEqual((await T.settings_set.confirm({ setting: 'webSearch', enabled: false })).fields[1].show(), 'activé → désactivé');
await T.settings_set.run({ setting: 'webSearch', enabled: false });
assert.strictEqual((await getSettings()).webSearch, false);

// Service activé sans adresse : dit ce qui manque. Tout en conversation : repart en mode Conversation.
assert.match(await T.settings_set.run({ setting: 'services.jira.enabled', enabled: true }), /✓ « Jira » activé.*Il manque encore l'adresse de Jira/);
store.settings.convFirst = { on: false };
await T.settings_set.run({ setting: 'experimental.convFirst', enabled: true });
assert.deepStrictEqual([(await getSettings()).experimental.convFirst, (await getSettings()).convFirst.on], [true, true]);

// Réglages d'avant les modules (sans « features ») : la to-do y est lue activée ; la couper garde le reste.
store = { settings: { provider: 'custom', services: { jira: { baseUrl: 'https://jira.example' } }, customInstructions: 'Tutoie-moi.' } };
assert.strictEqual(await T.settings_set.confirm({ setting: 'features.todo', enabled: true }), undefined, 'ancien format : to-do déjà activée');
await T.settings_set.run({ setting: 'features.todo', enabled: false });
const old = await getSettings();
assert.deepStrictEqual([old.features.todo, old.services.jira.enabled, old.services.jira.baseUrl, old.customInstructions], [false, true, 'https://jira.example', 'Tutoie-moi.']);
console.log('settingstool: ok');
