// Question sur une nouveauté : découpage du guide, passages choisis, demande envoyée au chat ; essai sur le vrai guide.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { words, guideParts, guideFor, changeRequest } from '../../lib/changeask.js';

assert.deepEqual(words('Expérimental : les réunions de Mia, avec un CSV'), ['reunion', 'csv']);
const md = '# Guide\n\nIntro.\n\n## Chat\n\n### Tableaux\n\nTri, filtre et export CSV.\n\nAutre chose.\n\n## Agenda\nVos rendez-vous du jour.\n';
assert.deepEqual(guideParts(md).map((p) => p.path), ['', 'Chat › Tableaux', 'Chat › Tableaux', 'Agenda']);
assert.match(guideFor('Tableaux des réponses : tri, filtre et export CSV.', md), /^## Chat › Tableaux\n\nTri, filtre/);
assert.ok(!guideFor('Export CSV', md).includes('rendez-vous'));
assert.equal(guideFor('Zygomatique', md), '');

const known = changeRequest({ change: 'Export  CSV', version: '2.5.0', guide: md });
assert.ok(known.fresh && known.autoSend && known.newConv.id && known.newConv.title === 'Nouveauté : Export CSV');
assert.ok(known.text.includes('« Export CSV »') && known.text.includes('2.5.0') && known.attachments[0].text.includes('export CSV') && !known.text.includes('pas encore installée'));
const unknown = changeRequest({ change: 'Zygomatique', version: '9', guide: '', coming: true });
assert.ok(!unknown.attachments.length && unknown.text.includes('n\'en parle pas') && unknown.text.includes('pas encore installée'));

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
