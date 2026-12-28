// Ce que Mia a consulté (lib/consulted.js) : regroupement par source, limites, libellés, et synchronisation allégée.
import assert from 'node:assert';
import { addConsulted, consultedLabel, WEB_SITE } from '../../lib/consulted.js';

const teams = (parts) => ({ site: 'Teams', url: 'https://teams.microsoft.com/v2/', parts });
let l = addConsulted(undefined, teams([{ title: 'Léa', text: 'Bonjour\n\n\n\nÇa va ?' }]));
assert.deepStrictEqual(l, [{ ...teams([{ title: 'Léa', text: 'Bonjour\n\nÇa va ?' }]) }]);
assert.deepStrictEqual(consultedLabel(l[0]), { title: 'Consulté dans Teams', detail: 'Léa' });
const before = structuredClone(l);
const l2 = addConsulted(l, teams([{ title: 'Léa', text: 'Relue' }, { title: 'Paul', text: 'Oui' }]));
assert.deepStrictEqual(l, before, 'liste de départ intacte');
assert.deepStrictEqual(l2[0].parts.map((p) => p.text), ['Relue', 'Oui'], 'relecture : remplace');
assert.strictEqual(consultedLabel(l2[0]).detail, '2 extraits');

assert.deepStrictEqual(addConsulted([], teams([{ title: 'Vide', text: '  ' }])), [], 'rien lu : pas de bloc');
const pages = addConsulted(addConsulted([], { site: WEB_SITE, url: 'https://a.fr/', parts: [{ title: 'A', url: 'https://a.fr/', text: 'a' }] }), { site: WEB_SITE, url: 'https://b.fr/', parts: [{ title: 'A', url: 'https://b.fr/', text: 'b' }] });
assert.deepStrictEqual(consultedLabel(pages[0]), { title: 'Consulté sur le web', detail: '2 pages' });
assert.ok(!('url' in addConsulted([], teams([{ title: 'x', text: 'y', url: 'javascript:alert(1)' }]))[0].parts[0]), 'adresse web seulement');

let big = [];
for (let i = 0; i < 60; i++) big = addConsulted(big, { site: `S${i % 3}`, url: '', parts: [{ title: `T${i}`, text: 'x'.repeat(9000) }] });
const total = big.flatMap((s) => s.parts).reduce((n, p) => n + p.text.length, 0);
assert.ok(total <= 40000 && big.flatMap((s) => s.parts).every((p) => p.text.length <= 3000), `taille bornée (${total})`);

globalThis.chrome = { storage: { local: {}, onChanged: { addListener() {} } }, runtime: { getURL: (x) => x, getManifest: () => ({ version: '1.0.0' }) } };
const { slimConversation } = await import('../../lib/sync.js');
assert.deepStrictEqual(slimConversation({ id: 'c', messages: [{ role: 'assistant', text: 'ok', consulted: l2 }] }).messages, [{ role: 'assistant', text: 'ok' }], 'synchronisé avec les conversations complètes seulement');
console.log('OK consulted');
