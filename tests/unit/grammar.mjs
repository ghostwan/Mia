// Correcteur pendant la saisie : adresse du serveur, nature des fautes, dictionnaire, limite du service public.
import assert from 'node:assert';
const g = await import('../../lib/grammar.js');

assert.strictEqual(g.grammarServer({}), g.LT_PUBLIC, 'vide → service public');
assert.strictEqual(g.grammarServer({ grammar: { server: 'http://localhost:8081/v2/check/' } }), 'http://localhost:8081');
assert.strictEqual(g.grammarServer({ grammar: { server: 'http://localhost:8081/v2' } }), 'http://localhost:8081');

assert.strictEqual(g.kindOf({ rule: { issueType: 'misspelling', category: { id: 'TYPOS' } } }), 'spelling');
assert.strictEqual(g.kindOf({ rule: { issueType: 'grammar', category: { id: 'GRAMMAR' } } }), 'grammar');
assert.strictEqual(g.kindOf({ rule: { issueType: 'style', category: { id: 'STYLE' } } }), 'style');

const on = { experimental: { grammar: true }, grammar: { server: 'http://lt.test', language: 'fr', dictionary: ['mialand'] } };
const answer = { language: { code: 'fr' }, matches: [
  { offset: 0, length: 7, message: 'Mot inconnu', rule: { id: 'R', issueType: 'misspelling', category: { id: 'TYPOS' } }, replacements: [] },
  { offset: 8, length: 7, message: 'Accord', rule: { id: 'A', issueType: 'grammar', category: { id: 'GRAMMAR' } }, replacements: [{ value: 'il est' }, { value: 'ils sont' }] },
] };
let sent;
const ok = async (url, init) => { sent = { url, body: new URLSearchParams(init.body) }; return { ok: true, status: 200, json: async () => answer }; };
const res = await g.checkGrammar('Mialand ils est là', on, ok);
assert.strictEqual(sent.url, 'http://lt.test/v2/check');
assert.strictEqual(sent.body.get('language'), 'fr');
assert.deepStrictEqual(res.matches.map((m) => [m.word, m.kind, m.replacements.join('/')]), [['ils est', 'grammar', 'il est/ils sont']], 'mot du dictionnaire écarté (casse ignorée)');

await assert.rejects(g.checkGrammar('texte', { ...on, experimental: {} }, ok), /désactivé/, 'case décochée : aucune requête');
let n = 0;
const busy = async () => { n++; return { ok: false, status: 429 }; };
await assert.rejects(g.checkGrammar('autre texte', on, busy), /Limite/);
await assert.rejects(g.checkGrammar('encore un autre', on, busy), /Limite/);
assert.strictEqual(n, 1, 'après un 429, on attend avant de relancer');
console.log('grammar ok');
