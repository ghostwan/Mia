// Question sur une nouveauté : découpage du guide, passages choisis, version retrouvée, fichiers joints ; essai sur le vrai guide.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { words, guideParts, guideFor, versionOf, changeFiles } from '../../lib/changeask.js';

assert.deepEqual(words('Expérimental : les réunions de Mia, avec un CSV'), ['reunion', 'csv']);
const md = '# Guide\n\nIntro.\n\n## Chat\n\n### Tableaux\n\nTri, filtre et export CSV.\n\nAutre chose.\n\n## Agenda\nVos rendez-vous du jour.\n';
assert.deepEqual(guideParts(md).map((p) => p.path), ['', 'Chat › Tableaux', 'Chat › Tableaux', 'Agenda']);
assert.match(guideFor('Tableaux des réponses : tri, filtre et export CSV.', md), /^## Chat › Tableaux\n\nTri, filtre/);
assert.ok(!guideFor('Export CSV', md).includes('rendez-vous'));
assert.equal(guideFor('Zygomatique', md), '');

const changelog = '# T\n\n## Prochaine version\n- Neuf : un\n  essai de `code`.\n\n## 2.5.0 — 29/12/2026\n- Export CSV\n';
assert.equal(versionOf('Export CSV', changelog), '2.5.0 — 29/12/2026');
assert.equal(versionOf('Neuf : un essai de code.', changelog), 'Prochaine version');
assert.equal(versionOf('Export', changelog), '');
const known = changeFiles('Export CSV', { guide: md, changelog });
assert.ok(known.length === 2 && known[0].text.includes('2.5.0') && known[1].text.includes('export CSV'));
const unknown = changeFiles('Zygomatique', { guide: md, changelog });
assert.ok(unknown.length === 1 && unknown[0].text.includes('mise à jour à venir'));

// Vrai guide : le bon passage est joint, et l'extrait reste court.
const guide = fs.readFileSync(new URL('../../docs/GUIDE.md', import.meta.url), 'utf8');
for (const [change, expected] of [
  ['Conversation temporaire : rien n\'en est gardé.', /temporaire/i],
  ['Expérimental : avancement d\'une transcription sur l\'icône de l\'onglet.', /anneau qui se remplit/],
  ['Tempo : proposition chaque soir du temps de la journée.', /Tempo/],
  ['Minuteur pour mesurer le temps passé sur un ticket.', /minuteur/i],
]) {
  const got = guideFor(change, guide);
  assert.match(got, expected, change);
  assert.ok(got.length < 12000, `${change} : ${got.length}`);
}
console.log('changeask : ok');
