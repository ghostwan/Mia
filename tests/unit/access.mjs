// Proposer un accès manquant (expérimental) : adresses acceptées, outils réellement manquants, consignes du prompt.
import assert from 'node:assert';
const store = {};
globalThis.chrome = { storage: { local: { get: async () => store, set: async (v) => Object.assign(store, v) }, onChanged: { addListener() {} } }, runtime: { getURL: (p) => `chrome-extension://mia/${p}` } };
const { siteUrl, siteHost, missingTools } = await import('../../lib/access.js');
const { DEFAULT_SETTINGS } = await import('../../lib/storage.js');
const { buildSystemPrompt } = await import('../../lib/prompt.js');

assert.strictEqual(siteUrl('www.exemple.fr/commandes')?.href, 'https://www.exemple.fr/commandes');
for (const bad of ['', 'mes commandes', 'javascript:alert(1)', 'chrome://settings', 'file:///etc/passwd', 'https://moi:secret@exemple.fr/', 'exemple']) assert.strictEqual(siteUrl(bad), null, bad);
assert.strictEqual(siteHost('https://www.exemple.fr/x'), 'exemple.fr');
assert.strictEqual(siteHost('https://compte.exemple.fr/x'), 'compte.exemple.fr', 'un sous-domaine a son propre accord');

assert.strictEqual(DEFAULT_SETTINGS.experimental.proposeAccess, false, 'désactivé par défaut');
const s = (extra = {}, seen) => Object.defineProperty({ ...DEFAULT_SETTINGS, features: { todo: false, services: false }, ...extra }, 'mcpSeen', { value: seen });
const ids = (x) => missingTools(x).map((t) => t.id);
assert.ok(ids(s()).includes('todo') && ids(s()).includes('jira') && !ids(s()).includes('recherche_web'), 'seulement ce qui manque');
assert.ok(ids(s({ webSearch: false })).includes('recherche_web'));
assert.ok(!ids(s()).some((i) => i.startsWith('mcp_')), 'liste de la CLI inconnue : aucun connecteur');
const cli = { provider: 'copilot-cli' };
const seen = [{ name: 'atlassian', status: 'connected' }];
assert.ok(ids(s(cli, seen)).includes('mcp_notion') && !ids(s(cli, seen)).includes('mcp_atlassian'));
assert.ok(!ids(s(cli, seen)).includes('jira') && ids(s(cli, seen)).includes('gitlab'), 'service déjà couvert par un connecteur');
assert.ok(!ids(s({ ...cli, mcpSuggestHidden: ['notion'] }, seen)).includes('mcp_notion'), '« Ne plus proposer » respecté');
assert.ok(!ids(s({ ...cli, copilotCli: { ...DEFAULT_SETTINGS.copilotCli, workiqOff: true } }, seen)).includes('mcp_workiq'), 'Work IQ coupé : pas reproposé');

for (const features of [{ todo: false }, { todo: true }]) {
  const on = await buildSystemPrompt(s({ features }), { tools: ['propose_access', 'propose_tool', 'page_elements'] });
  assert.ok(/Accès manquant/.test(on) && /que sur un site ainsi accordé/.test(on));
  assert.ok(!/Accès manquant/.test(await buildSystemPrompt(s({ features }), { tools: ['list_tabs'] })));
}
assert.ok(!/ainsi accordé/.test(await buildSystemPrompt(s({ experimental: { pageActions: true } }), { tools: ['propose_access', 'page_elements'] })));
console.log('access : OK');
