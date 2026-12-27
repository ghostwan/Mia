// Tableaux des réponses : nombres et dates lus, ordre des lignes, filtre, CSV.
import assert from 'node:assert/strict';
import { numberOf, dateOf, sortOrder, rowMatches, toCsv } from '../../lib/tabletools.js';

for (const [text, n] of [['12', 12], ['1 234,5 €', 1234.5], ['1 234', 1234], ['12 %', 12], ['-3,2', -3.2], ['−4', -4], ['3,2 k€', 3200], ['1,5 M€', 1500000], ['2 Md€', 2e9], ['45 ms', 45], ['5 m', 5],
  ['1,234,567', 1234567], ['1,234.5', 1234.5], ['1.234,5', 1234.5], ['$ 9', 9], ['~10', 10], ['60 km/h', 60], ['12.4', 12.4]]) assert.equal(numberOf(text), n, text);
for (const text of ['', 'abc', 'PROJ-12', '12 rue de Paris', '3 sur 5', '2026-01-13']) assert.equal(numberOf(text), null, text);

const now = new Date(2026, 5, 1);
const utc = (...a) => Date.UTC(...a);
for (const [text, at] of [['2026-01-13', utc(2026, 0, 13)], ['13/01/2026', utc(2026, 0, 13)], ['13/01/26', utc(2026, 0, 13)], ['13/01', utc(2026, 0, 13)], ['mar. 13 janv. 2026', utc(2026, 0, 13)],
  ['1er août', utc(2026, 7, 1)], ['mardi 13 juillet', utc(2026, 6, 13)], ['13/01/2026 14:30', utc(2026, 0, 13, 14, 30)], ['2026-01-13T09:05', utc(2026, 0, 13, 9, 5)], ['13 déc. 2025 à 9h05', utc(2025, 11, 13, 9, 5)]]) assert.equal(dateOf(text, now), at, text);
for (const text of ['', '12', '32/01/2026', '13/13/2026', '1.5', 'mardi', '14:30']) assert.equal(dateOf(text, now), null, text);

const by = (values, dir) => sortOrder(values.map((v) => [v]), 0, dir).map((i) => values[i]);
assert.deepEqual(by(['10', '9', '—', '100']), ['9', '10', '100', '—']);
assert.deepEqual(by(['10', '9', '', '100'], -1), ['100', '10', '9', '']); // vides à la fin dans les deux sens
assert.deepEqual(by(['3 k€', '900 €', '1,2 k€']), ['900 €', '1,2 k€', '3 k€']);
assert.deepEqual(by(['02/02/2026', '15/01/2026', '01/03/2025']), ['01/03/2025', '15/01/2026', '02/02/2026']);
assert.deepEqual(by(['1.5', '1.10', '1.2']), ['1.10', '1.2', '1.5']); // décimales, pas des dates
assert.deepEqual(by(['PROJ-10', 'PROJ-9', 'Élan', 'eau']), ['eau', 'Élan', 'PROJ-9', 'PROJ-10']);
assert.deepEqual(sortOrder([['b', 1], ['a', 2], ['b', 3]], 0), [1, 0, 2]); // égalités dans l'ordre d'origine

assert.ok(rowMatches(['PROJ-12', 'À relire', 'Léa'], 'lea relire') && !rowMatches(['PROJ-12'], 'proj paul') && rowMatches(['x'], ' '));
assert.equal(toCsv(['Clé', 'Note'], [['A;1', 'dit "oui"'], ['=1+1', '-3,5'], ['-cmd', '+33 6']]), '\uFEFFClé;Note\r\n"A;1";"dit ""oui"""\r\n\'=1+1;-3,5\r\n\'-cmd;+33 6\r\n');
console.log('tableaux : OK');
