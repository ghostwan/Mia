// Suggestion du connecteur MCP du site visité (expérimental) : catalogue, conditions, « Ne plus proposer ».
import assert from 'node:assert';
const { mcpSuggestion, mcpPage, MCP_CATALOG } = await import('../../lib/mcpsuggest.js');

const s = (servers, extra = {}) => Object.defineProperty({ provider: 'copilot-cli', experimental: { mcpSuggest: true }, ...extra }, 'mcpSeen', { value: servers });
const id = (settings, url) => mcpSuggestion(settings, url)?.id || null;
assert.strictEqual(id(s([]), 'https://acme.atlassian.net/browse/MIA-1'), 'atlassian');
assert.strictEqual(id(s([]), 'https://www.notion.so/Page-abc'), 'notion');
assert.strictEqual(id(s([]), 'https://outlook.office.com/calendar'), 'workiq');
assert.strictEqual(id(s([]), 'https://calendar.google.com/calendar/u/0/r'), 'google');
assert.strictEqual(id(s([]), 'https://www.google.com/search?q=x'), null, 'recherche Google : rien');
assert.strictEqual(id(s([]), 'https://exemple.test/'), null, 'site inconnu');
assert.strictEqual(id(s([]), 'chrome://settings'), null);
assert.strictEqual(id(s([]), 'pas une adresse'), null);
assert.strictEqual(id(s([]), 'https://notatlassian.net/'), null, 'domaine voisin');
// Déjà dans la CLI (même coupé pour Mia, ou en connecteur GitHub reconnu par son libellé) : pas proposé.
assert.strictEqual(id(s([{ name: 'atlassian', status: 'connected' }]), 'https://acme.atlassian.net/'), null);
assert.strictEqual(id(s([{ name: 'mcp-atlassian', status: 'disabled' }]), 'https://acme.atlassian.net/'), null);
assert.strictEqual(id(s([{ name: 'github-copilot-connector-7', label: 'Work IQ', status: 'connected' }]), 'https://teams.microsoft.com/'), null);
// Conditions : case cochée, mode CLI, liste de la CLI connue, pas écarté.
assert.strictEqual(id(s([], { experimental: {} }), 'https://www.notion.so/'), null, 'désactivé par défaut');
assert.strictEqual(id(s([], { provider: 'custom' }), 'https://www.notion.so/'), null, 'hors mode CLI');
assert.strictEqual(id({ provider: 'copilot-cli', experimental: { mcpSuggest: true } }, 'https://www.notion.so/'), null, 'liste de la CLI inconnue');
assert.strictEqual(id(s([], { mcpSuggestHidden: ['notion'] }), 'https://www.notion.so/'), null, 'ne plus proposer');
assert.ok(MCP_CATALOG.every((e) => mcpPage(e).startsWith('https://github.com/mcp')), 'lien vers le registre MCP');
console.log('mcpsuggest : OK');
