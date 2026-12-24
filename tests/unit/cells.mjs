// Tableaux à remplir : lecture et écriture d'une cellule dans le Markdown, statuts, avancement.
import assert from 'node:assert/strict';
import { setCell, removeRow, insertRow, tableAt, tableRow, renderMarkdown, nextStatus, cellStatus, clipboardHtml } from '../../lib/markdown.js';
import { taskProgress } from '../../lib/pins.js';

const T = 'Voici | ceci\n\n| Test | Statut | Note |\n|---|:--:|---|\n| Login | ☐ | |\n| A \\| B | [x] | `x` |\n\nFin';
assert.deepEqual(tableAt(T, 5), { start: 2, end: 6, head: ['Test', 'Statut', 'Note'] });
assert.equal(tableAt(T, 0), null);
assert.equal(tableAt(T, 7), null);
assert.deepEqual(tableRow(T, 5), ['A \\| B', '[x]', '`x`']);
const a = setCell(T, 4, 2, '  ok | sauf\n tablette ');
assert.equal(a.text.split('\n')[4], '| Login | ☐ | ok \\| sauf tablette |');
assert.equal(a.before, '');
assert.equal(a.text.split('\n').toSpliced(4, 1).join('\n'), T.split('\n').toSpliced(4, 1).join('\n'));
assert.equal(setCell(T, 4, 1, '☐').text, T);           // inchangée : texte intact
for (const [l, c] of [[2, 0], [3, 0], [4, 3], [4, -1], [0, 0], [99, 0]]) assert.equal(setCell(T, l, c, 'x'), null);
// Ligne retirée puis remise : texte d'origine à l'identique ; ni l'en-tête ni le séparateur ne partent.
for (const n of [4, 5]) { const r = removeRow(T, n); assert.equal(r.start, 2); assert.equal(insertRow(r.text, n, r.raw), T); }
assert.equal(removeRow(T, 5).label, 'A \\| B | [x] | `x`');
for (const n of [0, 2, 3, 6, 99]) assert.equal(removeRow(T, n), null);
const none = removeRow(removeRow(T, 5).text, 4);
assert.deepEqual(tableAt(none.text, 2), { start: 2, end: 4, head: ['Test', 'Statut', 'Note'] });
assert.equal(insertRow('plus de tableau', 4, '| a |'), null);
const back = setCell(T, 4, 2, 'fin \\');               // la bordure n'est pas échappée
assert.equal(tableRow(back.text, 4).length, 3);
// Ligne incomplète, sans bordures, et tableau dans une citation.
assert.equal(setCell('a | b | c\n--|--|--\n1 | 2', 2, 2, 'z').text.split('\n')[2], '| 1 | 2 | z |');
const Q = '> | a | b |\n> |---|---|\n> | 1 | ☐ |';
assert.equal(setCell(Q, 2, 1, '☑').text.split('\n')[2], '> | 1 | ☑ |');
assert.match(renderMarkdown(Q, { tasks: true }), /data-line="2" data-col="1"/);
// Statuts : seulement une cellule qui ne contient que lui.
assert.deepEqual(['☐', '☑', '☒', '[ ]'].map(nextStatus), ['☑', '☒', '☐', '☑']);
assert.equal(cellStatus('☐ à voir'), null);
assert.equal(cellStatus('constructor'), null);
assert.ok(!/<button|data-/.test(renderMarkdown(T)) && /<td>A \| B<\/td>/.test(renderMarkdown(T)));
assert.ok(!/<button/.test(clipboardHtml(T)));
assert.ok(!/<img/.test(renderMarkdown(setCell(T, 4, 2, '"><img src=x onerror=1>').text, { tasks: true })));
assert.deepEqual(taskProgress(`${setCell(T, 4, 1, '☒').text}\n- [ ] reste`), { done: 2, total: 3, ko: 1 });
console.log('tableaux : tout est bon', true);
