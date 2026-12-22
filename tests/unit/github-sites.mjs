// Synchronisation GitHub : l'ancienne copie sites/ (1.65.0) n'est plus écrite, donc retirée du dépôt, et jamais relue.
import assert from 'node:assert/strict';
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p } };
const { toFiles, fromFiles } = await import('../../lib/githubsync.js');
const src = (await import('node:fs')).readFileSync(new URL('../../lib/githubsync.js', import.meta.url), 'utf8');
const pages = [{ id: 'p1', title: 'Émissions', html: '<h1>x</h1>', createdAt: 1, updatedAt: 2 }];
const files = toFiles({ pages, conversations: [], todos: [], sprints: [], meetings: [] });
assert.ok(files['pages/p1.json']);
assert.ok(!Object.keys(files).some((p) => p.startsWith('sites/')));
assert.ok(/conversations\|pages\|sprints\|meetings\|crs\|topics\|people\|usage\|sites\)/.test(src), 'sites/ reste géré : ses fichiers sont supprimés');
console.log('sites/ plus écrit, retiré du dépôt:', true);
assert.equal(fromFiles({ ...files, 'sites/a.html': '<p>x</p>' }).pages.length, 1);
console.log('sites/ jamais relu:', true);
