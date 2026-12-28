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

// Puces : retirée avec ses sous-points, puis remise à l'identique.
import { removeItem, insertItem } from '../../lib/markdown.js';
const L = '## Points\n- un\n- deux\n  suite\n  - sous\n    ```bash\n    - pas une puce\n    ```\n- trois\n\nFin\n\n1. a\n2. b\n   - b1\n3. c\n4. d\n\n> - [ ] q1\n>   - q2\n> - q3';
for (const [at, count] of [[1, 1], [2, 6], [4, 4], [8, 1], [12, 1], [13, 2], [16, 1], [18, 2], [20, 1]]) {
  const r = removeItem(L, at);
  assert.equal(r.count, count, `ligne ${at}`);
  assert.deepEqual(insertItem(r.text, at, r.cut), { text: L, line: at });
}
for (const n of [0, 3, 9, 10, 99]) assert.equal(removeItem(L, n), null);
assert.match(removeItem(L, 13).text, /1\. a\n2\. c\n3\. d/);          // numéros resserrés
assert.equal(removeItem(L, 18).label, 'q1 (et ce qui est dessous)');
assert.equal(removeItem('1. a\n1. b\n1. c', 0).text, '1. b\n1. c');   // tous à « 1. » : laissés
const moved = removeItem(L, 8);
assert.equal(insertItem(`Ajout\n${moved.text}`, 8, moved.cut).text, `Ajout\n${L}`); // lignes décalées entre-temps
assert.equal(insertItem('autre\ntexte', 8, moved.cut), null);
assert.deepEqual([...renderMarkdown(L, { tasks: true }).matchAll(/<li[^>]*data-item="(\d+)"/g)].map((m) => +m[1]), [1, 2, 4, 8, 12, 13, 14, 15, 16, 18, 19, 20]);
assert.ok(!/<li[^>]*data-item/.test(renderMarkdown(L)));
console.log('puces : tout est bon', true);
