// Développer avec Mia, demandes d'outils (lib/codeask.js) : prompt assemblé, noms de travail retirés, pas de redite, suite gardée.
import assert from 'node:assert';
const store = {};
globalThis.chrome = { runtime: { getManifest: () => ({ version: '2.5.0.17' }) }, storage: { onChanged: { addListener() {} }, local: { get: async (k) => { if (k === null || k === undefined) return structuredClone(store); const ks = typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k); return structuredClone(Object.fromEntries(ks.filter((x) => x in store).map((x) => [x, store[x]]))); }, set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete store[x]; } } } };
const { scrub, sameAsk, askTools, pastAsks } = await import('../../lib/codeask.js'); const { settleAsk } = await import('../../lib/storage.js'); const { codeTools, codeNote } = await import('../../lib/code.js');

const repos = [{ name: 'panier-magique', dir: '/Users/alice/projets/panier-magique', url: 'git@gitlab.corp.test:mobile/panier-magique.git' }, { name: 'app', dir: '/x/app', url: '' }];
const settings = { userName: 'Alice', services: { jira: { baseUrl: 'https://jira.corp.test' }, gitlab: { projects: 'mobile/secret-projet' } } };
const out = scrub('Dans Panier-Magique (/Users/alice/projets/panier-magique/src, /Users/alice/autre), voir https://jira.corp.test/browse/X et gitlab.corp.test, projet mobile/secret-projet, dit Alice ; une app utile', { repos, settings });
assert.ok(!/panier-magique|corp\.test|alice|secret-projet/i.test(out) && /une app utile$/.test(out), out);
assert.ok(sameAsk('Capture d’écran du téléphone', [{ title: 'Capture de l’écran du téléphone' }]) && !sameAsk('Capture d’écran du téléphone', [{ title: 'Lecture de la base de données' }]));

const live = []; const ctx = { settings, code: { list: async () => repos, asked: () => live, record: (x) => { live.push(x); return () => {}; } } }; const { code_ask_tool: ask, code_tool_requests: seen } = askTools((n) => n, { names: () => ['code_open'] });
const a = { title: 'Voir l’écran de l’appareil', need: 'Voir ce que montre panier-magique', situation: 'Bug d’affichage, écrire à bob@corp.test', proposal: 'Une capture', check: 'Un bouton masqué se voit' };
assert.throws(() => ask.check({ title: 'x' }), /need manque/); assert.match(await ask.run(a, ctx), /N'essaie pas de développer/);
assert.ok(live[0].status === 'asked' && /^# Demande d'outil pour Mia : Voir l’écran/.test(live[0].prompt) && /CLAUDE\.md[\s\S]*## Ce qui manque\nVoir ce que montre \[dépôt\][\s\S]*## Comment vérifier[\s\S]*code_open[\s\S]*2\.5\.0\.17/.test(live[0].prompt) && !/panier-magique/.test(live[0].prompt)); assert.match(live[0].warn, /bob@corp\.test/);
assert.match(await ask.run({ ...a, title: 'voir l’ecran de l’appareil' }, ctx), /Déjà demandé/); assert.strictEqual(live.length, 1);

// D'une conversation à l'autre ; écartée, elle n'est pas redemandée.
Object.assign(store, { convIndex: ['c1'], 'conv:c1': { id: 'c1', title: 'Bug', updatedAt: 1, messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'r', code: [{ id: 'z', kind: 'run' }, live[0]] }] } });
assert.strictEqual(await settleAsk('c1', { ask: live[0].id, status: 'dropped' }), true); assert.strictEqual(await settleAsk('c1', { ask: 'absent', status: 'copied' }), false);
assert.deepStrictEqual(pastAsks([store['conv:c1']]).map((p) => [p.status, p.conv]), [['dropped', 'Bug']]);
const fresh = { ...ctx, code: { ...ctx.code, asked: () => [] } }; assert.match(await ask.run(a, fresh), /n’en veut pas/); assert.match(await seen.run({}, fresh), /écartée \(conversation « Bug »\)$/);
assert.match(codeNote({ code: [live[0]] }), /outil demandé à l'utilisateur : « Voir l’écran/); assert.ok('code_ask_tool' in codeTools((n) => n));
console.log('Demandes d’outils : OK');
