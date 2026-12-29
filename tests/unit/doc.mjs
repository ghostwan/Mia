// Document Mia : retouches demandées par le modèle, insertion, versions, ce que reçoit le modèle, synchronisation, stockage.
import assert from 'node:assert/strict';
const store = {};
globalThis.chrome = { storage: { local: { get: async (k) => (k ? Object.fromEntries([k].flat().filter((x) => Object.keys(store).includes(x)).map((x) => [x, store[x]])) : { ...store }), set: async (o) => Object.assign(store, structuredClone(o)), remove: async (k) => { for (const x of [k].flat()) delete store[x]; } } }, runtime: {} };
const { applyEdits, insertAfter, pushVersion, docBlock, docTitle, docMessage, docsOn, withDoc, docTools } = await import('../../lib/doc.js');
const { beyondLimit } = await import('../../lib/pins.js');
const { mergeEdits, slimConversation } = await import('../../lib/sync.js');
const { tickConversation, getSettings } = await import('../../lib/storage.js');
const { getToolkit } = await import('../../lib/tools.js');
const { renderMarkdown } = await import('../../lib/markdown.js');

const DOC = '## Plan\n\nPremier point.\n\n- un\n- deux\n\n## Suite\nFin $& de texte.';
// Retouches
assert.equal(applyEdits(DOC, { edits: [{ find: '- deux', replace: '- deux\n- trois $1' }, { find: 'trois $1', replace: 'trois' }] }), DOC.replace('- deux', '- deux\n- trois'));
assert.equal(applyEdits(DOC, { append: '## Risques\n' }), `${DOC}\n\n## Risques`);
assert.equal(applyEdits(DOC, { content: ' neuf ' }), 'neuf');
assert.throws(() => applyEdits(DOC, { edits: [{ find: 'absent', replace: 'x' }] }), /ne figure pas/);
assert.throws(() => applyEdits(DOC, { edits: [{ find: '## ', replace: 'x' }] }), /2 fois/);
assert.throws(() => applyEdits(DOC, { edits: [{ find: ' ', replace: 'x' }] }), /find est vide/);
assert.throws(() => applyEdits(DOC, { edits: [{ find: '- un' }] }), /replace manque/);
assert.throws(() => applyEdits(DOC, { content: 'a', append: 'b' }), /pas les deux/);
assert.throws(() => applyEdits(DOC, {}), /aucun changement/);
assert.throws(() => applyEdits('a', { edits: [{ find: 'a', replace: '' }] }), /serait vide/);

// Insertion sous un bloc affiché (sans DOM : blocs de premier niveau comptés sur le HTML)
const count = (src) => { let depth = 0, n = 0; for (const [, close, tag, self] of renderMarkdown(src).matchAll(/<(\/?)([a-z][a-z0-9]*)[^>]*?(\/?)>/g)) { if (/^(br|hr|input|img|path|rect)$/.test(tag) || self) { if (!depth) n++; continue; } if (close) depth--; else if (!depth++) n++; } return n; };
assert.equal(count(DOC), 5);
assert.equal(insertAfter(DOC, 1, ' Second. ', count), DOC.replace('point.\n\n', 'point.\n\nSecond.\n\n'));
assert.equal(insertAfter(DOC, 2, '- trois', count), DOC.replace('- deux', '- deux\n- trois'), 'une puce prolonge la liste');
assert.equal(insertAfter(DOC, 3, 'Avant la fin.', count), DOC.replace('## Suite\n', '## Suite\n\nAvant la fin.\n\n'));
assert.equal(insertAfter(DOC, 4, 'Après.', count), `${DOC}\n\nAprès.`);
assert.equal(insertAfter(DOC, -1, '# Titre', count), `# Titre\n\n${DOC}`);
assert.equal(insertAfter(DOC, 4, '  ', count), DOC);
const TABLE = 'Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n\ny\n```\nfin';
assert.equal(insertAfter(TABLE, 0, 'ICI', count), TABLE.replace('Intro\n\n', 'Intro\n\nICI\n\n'), 'jamais dans le tableau');
assert.equal(insertAfter(TABLE, 1, 'ICI', count), TABLE.replace('2 |\n\n', '2 |\n\nICI\n\n'));
assert.equal(insertAfter(TABLE, 2, 'ICI', count), TABLE.replace('```\nfin', '```\n\nICI\n\nfin'), 'après le bloc de code');

// Versions : ce qu'on écrit d'affilée n'en fait qu'une ; les plus anciennes partent
let d = pushVersion({ at: 1 }, { text: 'v1', by: 'moi', label: 'e', at: 1000 });
d = pushVersion(d, { text: 'v2', by: 'moi', label: 'e', at: 2000 });
assert.deepEqual(d.versions.map((v) => v.text), ['v1']);
d = pushVersion(d, { text: 'v3', by: 'mia', label: 'Ajout', at: 3000 });
d = pushVersion(d, { text: 'v4', by: 'moi', label: 'e', at: 4000 });
assert.deepEqual(d.versions.map((v) => v.text), ['v1', 'v3', 'v4']);
for (let i = 0; i < 30; i++) d = pushVersion(d, { text: `m${i}`, by: 'mia', at: 5000 + i });
assert.equal(d.versions.length, 20); assert.equal(d.versions.at(-1).text, 'm29');

// Ce que reçoit le modèle
assert.match(docBlock('Plan', DOC), /edit_document[^]*<document>\n## Plan/);
assert.ok(!docBlock('Plan', DOC, true).includes('Premier point'));
assert.equal(withDoc('q', 'B'), 'B\n\nq');
assert.deepEqual(withDoc([{ type: 'image_url' }], 'B'), [{ type: 'text', text: 'B' }, { type: 'image_url' }]);
const conv = { id: 'c', title: 'Ma question', messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: DOC, api: DOC, filled: [2], doc: { at: 1, versions: [] } }] };
assert.equal(docTitle(conv), 'Plan');
assert.equal(docTitle({ title: 'T', messages: [{ role: 'assistant', text: 'sans titre', doc: {} }] }), 'T');
assert.equal(docMessage({ messages: [{ role: 'assistant', text: 'a' }] }), null, 'conversation d’avant : pas de document');

// Outil : seulement avec la fonction activée
const settings = await getSettings();
assert.equal(docsOn(settings), false, 'décochée par défaut');
let text = DOC;
const doc = { text: () => text, edit: (a) => { text = applyEdits(text, a); return 'Fait'; } };
assert.ok(!(await getToolkit(settings, { doc })).names.includes('edit_document'));
const kit = await getToolkit({ ...settings, experimental: { ...settings.experimental, docs: true } }, { doc });
assert.ok(kit.names.includes('edit_document'));
assert.match(await kit.check('edit_document', { edits: [{ find: 'zzz', replace: '' }] }), /ne figure pas/);
assert.equal(await kit.check('edit_document', { append: 'x' }), '');
assert.equal(await kit.confirmation('edit_document', { append: 'x' }), undefined, 'pas de carte : annulable');
assert.equal(await kit.run('edit_document', { append: 'x' }, { validated: true }), 'Fait');
text = null;
assert.match(await kit.check('edit_document', { append: 'x' }), /aucun document/);
assert.ok(docTools((name) => name).edit_document);

// Stockage : le document suit son texte, ce qui visait l'ancien est oublié ; null le rend à une simple réponse
store.conversations = [conv];
await tickConversation('c', { index: 1, before: DOC, after: 'neuf', doc: { at: 1, versions: [{ text: DOC }] } });
let m = store['conv:c'].messages[1];
assert.equal(m.text, 'neuf'); assert.equal(m.doc.versions[0].text, DOC); assert.ok(!('api' in m) && !('filled' in m) && m.origin);
await tickConversation('c', { index: 1, before: 'neuf', after: 'neuf 2' });
assert.ok(store['conv:c'].messages[1].doc, 'une correction garde le document');
await tickConversation('c', { index: 1, before: 'neuf 2', after: 'neuf 2', doc: null });
assert.ok(!('doc' in store['conv:c'].messages[1]));

// Gardée au-delà de la limite, et synchronisée avec ses versions
const many = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, messages: [{ role: 'assistant', text: 'r', ...(i === 4 ? { doc: {} } : {}) }] }));
assert.deepEqual(beyondLimit(many, 2).map((c) => c.id), ['c2', 'c3']);
const other = { ...conv, updatedAt: 1, messages: [conv.messages[0], { role: 'assistant', text: 'de là-bas', origin: (m = store['conv:c'].messages[1]).origin, editedAt: 9e12, doc: { at: 1, versions: [{ text: DOC }] } }] };
const merged = mergeEdits({ ...conv, updatedAt: 2 }, other);
assert.equal(merged.messages[1].text, 'de là-bas'); assert.equal(merged.messages[1].doc.versions.length, 1);
assert.equal(slimConversation(merged).messages[1].doc.versions.length, 1);
console.log('document : ok');
