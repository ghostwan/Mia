// « Autoriser pour cette conversation » (CLI) : clé stable par type de demande, pour que la confiance resserve.
import assert from 'node:assert';

globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
const { cliTrust, permissionPreview } = await import('../../lib/acp.js');

// Chemins hors du dossier : demandée sous l'appel shell, dont le titre annoncé change à chaque commande.
const p1 = cliTrust({ toolName: 'rm ~/.copilot/a.json', title: 'Access paths outside trusted directories', kind: 'read', rawInput: { path: '/a' } });
const p2 = cliTrust({ toolName: 'cat ~/.copilot/b.json', title: 'Access paths outside trusted directories', kind: 'read', rawInput: { path: '/b' } });
assert.strictEqual(p1.key, p2.key);
assert.strictEqual(p1.label, 'Fichiers hors du dossier de travail');

// Commandes : par identifiants, dans n'importe quel ordre.
const s1 = cliTrust({ toolName: 'x', title: 'Delete file', kind: 'execute', rawInput: { command: 'rm a; cat b', commands: ['rm', 'cat'] } });
const s2 = cliTrust({ toolName: 'y', title: 'Other', kind: 'execute', rawInput: { command: 'cat c && rm d', commands: ['cat', 'rm', 'rm'] } });
assert.strictEqual(s1.key, s2.key);
assert.strictEqual(s1.label, 'Commandes cat, rm');
assert.notStrictEqual(cliTrust({ kind: 'execute', rawInput: { commands: ['git'] } }).key, s1.key);

// Écriture, accès web par site.
assert.strictEqual(cliTrust({ toolName: 'a', title: 'Edit a.js', kind: 'edit' }).key, cliTrust({ toolName: 'b', title: 'Edit b.js', kind: 'edit' }).key);
assert.strictEqual(cliTrust({ kind: 'fetch', title: 'Access https://x.test/1', rawInput: { url: 'https://x.test/1' } }).key, 'cli:url:x.test');
assert.strictEqual(cliTrust({ kind: 'fetch', rawInput: { url: 'https://x.test/2' } }).label, 'Accès web : x.test');

// Outil MCP : par le nom annoncé « serveur-outil », libellé lisible.
const m = cliTrust({ toolName: 'mcp-atlassian-jira_create_issue', title: 'Create Issue', kind: 'other', rawInput: { issue: 'MIA-1' } });
assert.deepStrictEqual(m, { key: 'cli:mcp-atlassian-jira_create_issue', label: 'Create Issue' });
assert.strictEqual(cliTrust({}).key, 'cli:action');
console.log('cliTrust: clés stables (chemins, commandes, écriture, site, MCP)');

// Carte d'autorisation : le contenu à écrire (compte rendu…) en entier, le reste des arguments à part.
const body = `# CR\n${'ligne\n'.repeat(60)}`;
assert.deepStrictEqual(permissionPreview({ spaceId: '9', title: 'CR 02/12', body }), { key: 'body', text: body, rest: { spaceId: '9', title: 'CR 02/12' } });
assert.deepStrictEqual(permissionPreview({ title: 'court' }), { text: '', rest: { title: 'court' } });
assert.deepStrictEqual(permissionPreview(undefined), { text: '', rest: null });
console.log('permissionPreview: contenu lisible dans la carte');
