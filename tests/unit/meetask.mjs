// Questions à Mia en réunion : repérage du nom dans la transcription, tâches distinguées, texte lu à voix haute,
// voix locale seulement.
import assert from 'node:assert';
import { parseAsk, recentTranscript, askPrompt, speakable, pickVoice, localVoices, speechChunks } from '../../lib/meetask.js';

const names = ['Mia', 'Jean-Michel'];
assert.deepEqual(parseAsk('Mia, quelle est la date de la prochaine démo ?', names), { kind: 'ask', question: 'quelle est la date de la prochaine démo ?' });
assert.deepEqual(parseAsk('Mya cherche le ticket du paiement', names), { kind: 'ask', question: 'cherche le ticket du paiement' });
assert.deepEqual(parseAsk('Jean-Michel, rappelle-moi de relancer Paul', names), { kind: 'todo', question: 'rappelle-moi de relancer Paul' });
assert.deepEqual(parseAsk('jean michel : note qu’on livre jeudi', names)?.kind, 'todo');
assert.deepEqual(parseAsk('Mia.', names), { kind: 'name', question: '' });
assert.equal(parseAsk('On a parlé de Mia hier', names), null);
assert.equal(parseAsk('Maria, tu peux partager ton écran ?', names), null);
assert.equal(parseAsk('', names), null);
// En cours de prise de parole : début de phrase ou interpellation, nom exact ; parler de Mia ne la réveille pas.
assert.deepEqual(parseAsk('On ne sait plus. Mia, cherche la date de la démo.', names), { kind: 'ask', question: 'cherche la date de la démo.' });
assert.deepEqual(parseAsk('Attends, Mia, cherche le ticket du paiement', names), { kind: 'ask', question: 'cherche le ticket du paiement' });
assert.deepEqual(parseAsk('Bon. Jean-Michel, rappelle-moi de relancer Paul', names)?.kind, 'todo');
assert.equal(parseAsk('Avec Paul, Mia et Léa on a revu la maquette', names), null);
assert.equal(parseAsk('On passe par là. Via le portail client, bien sûr', names), null);

const segs = [{ t: 10, speaker: 'Paul', text: 'Ancien' }, { t: 700, speaker: '', text: 'Récent' }, { t: 750, speaker: 'Léa', text: 'Dernier' }];
assert.equal(recentTranscript(segs, 800), 'Récent\nLéa : Dernier');
assert.ok(/lue à voix haute/.test(askPrompt('x', { voice: true })) && !/voix haute :/.test(askPrompt('x', { voice: false })));

assert.equal(speakable('La démo est **jeudi** à 14 h.\n\n- détail\n- [lien](https://x.y)'), 'La démo est jeudi à 14 h.');
assert.equal(speakable('Voir [le ticket](https://jira/x) https://a.b/c'), 'Voir le ticket');
assert.ok(speakable('a '.repeat(400)).length <= 322);

const voices = [{ name: 'Google français', lang: 'fr-FR', localService: false }, { name: 'Thomas', lang: 'fr-FR', localService: true }, { name: 'Alex', lang: 'en-US', localService: true, default: true }];
assert.equal(pickVoice(voices, 'fr').name, 'Thomas');
assert.equal(pickVoice([voices[0]], 'fr'), null, 'jamais de voix en ligne');
assert.equal(pickVoice(voices, 'en').name, 'Alex');
// Voix la plus naturelle, de préférence féminine ; voix choisie dans les réglages en priorité.
const mac = [{ name: 'Thomas', lang: 'fr-FR', localService: true, default: true }, { name: 'Amélie', lang: 'fr-CA', localService: true }, { name: 'Audrey (Premium)', lang: 'fr-FR', localService: true }, { name: 'Jacques (Enhanced)', lang: 'fr-FR', localService: true }];
assert.equal(pickVoice(mac, 'fr').name, 'Audrey (Premium)');
assert.equal(pickVoice(mac.slice(0, 2), 'fr').name, 'Amélie', 'féminine plutôt que la voix par défaut');
assert.equal(pickVoice(mac, 'fr', 'Thomas').name, 'Thomas', 'choix des réglages');
assert.equal(pickVoice([{ name: 'Microsoft Paul', lang: 'fr-FR', localService: true }, { name: 'Microsoft Hortense', lang: 'fr-FR', localService: true }], 'fr').name, 'Microsoft Hortense');
assert.deepEqual(localVoices(mac, 'fr').map((v) => v.name), ['Audrey (Premium)', 'Jacques (Enhanced)', 'Amélie', 'Thomas']);
// Réponse entière lue : sans Markdown ni adresses, en morceaux d'au plus 220 caractères.
assert.deepEqual(speechChunks('La démo est **jeudi**.\n\n- Salle [Ada](https://x.y)\n\n```js\nx()\n```'), ['La démo est jeudi. Salle Ada. (bloc de code)']);
const long = speechChunks('Phrase numéro un assez longue pour remplir. '.repeat(20));
assert.ok(long.length > 1 && long.every((c) => c.length <= 220));
console.log('meetask : ok');
