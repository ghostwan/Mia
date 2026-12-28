// Participants : prénoms seuls, initiale du nom pour deux mêmes prénoms, noms des voix apprises gardés.
import assert from 'node:assert';

globalThis.chrome = { storage: { local: { get: async () => ({}) } } };
const { firstNames, nameParts, unique, splitPeople } = await import('../../lib/people.js');

assert.deepStrictEqual(nameParts('Jean Dupont'), { first: 'Jean', last: 'Dupont' });
assert.deepStrictEqual(nameParts('Dupont, Jean'), { first: 'Jean', last: 'Dupont' });
assert.deepStrictEqual(nameParts('DUPONT Jean-Marc'), { first: 'Jean-Marc', last: 'DUPONT' });
assert.strictEqual(nameParts('jean.dupont@exemple.fr').first, 'Jean');
assert.strictEqual(nameParts('Camille Martin (Externe)').first, 'Camille');

assert.deepStrictEqual(firstNames(['Camille Martin', 'Paul Durand', 'Sarah']), ['Camille', 'Paul', 'Sarah']);
assert.deepStrictEqual(firstNames(['Thomas Dubois', 'Thomas Martin', 'Inès Roy']), ['Thomas D.', 'Thomas M.', 'Inès']);
// Voix apprises : le nom exact est gardé, et un prénom qui en est une reprend sa graphie.
assert.deepStrictEqual(firstNames(['Paul Durand', 'ines roy'], ['Paul Durand', 'Inès']), ['Paul Durand', 'Inès']);
assert.deepStrictEqual(unique(['Inès', 'ines', 'Paul']), ['Inès', 'Paul']);
assert.deepStrictEqual(splitPeople('Camille\nPaul, Sarah;Camille'), ['Camille', 'Paul', 'Sarah']);
// Annuaire (« Nom complet = nom affiché ») : identité des voix ; migration des voix rangées sous un prénom.
const { parseDirectory, formatDirectory, voiceKey, displayOfKey, voiceCandidates, linkVoices } = await import('../../lib/people.js');
const dir = parseDirectory('Camille Martin = Camille\nligne sans égal\nInès Durand → Inès\ncamille martin = Doublon');
assert.deepStrictEqual(dir, [{ full: 'Camille Martin', nick: 'Camille' }, { full: 'Inès Durand', nick: 'Inès' }], 'ancien format lu tel quel, doublon ignoré');
assert.strictEqual(formatDirectory(dir), 'Camille Martin = Camille\nInès Durand = Inès');
assert.strictEqual(voiceKey('camille', dir), 'Camille Martin');
assert.strictEqual(voiceKey('Paul', dir), 'Paul', 'hors annuaire : nom tel quel');
assert.strictEqual(displayOfKey('Inès Durand', dir), 'Inès');
assert.deepStrictEqual([...voiceCandidates(['Camille', 'Inès', 'Paul', 'Zoé'], dir, { 'Camille Martin': {}, Inès: {}, Paul: {} })],
  [['Camille Martin', 'Camille'], ['Inès', 'Inès'], ['Paul', 'Paul']], 'identité, ou voix encore sous le prénom (ancien format)');
// Données d'avant l'annuaire : voix sous des prénoms, noms complets connus par l'agenda.
const agenda = ['Paul Durand', 'Thomas Dubois', 'Thomas Martin', 'Sofia Rossi', 'Inès Durand'];
const { dir: linked, renames } = linkVoices(['Paul', 'Thomas', 'Inès', 'Zoé', 'Sofia Rossi', 'Thomas D.'], dir, agenda);
assert.deepStrictEqual(renames, [['Paul', 'Paul Durand'], ['Inès', 'Inès Durand'], ['Thomas D.', 'Thomas Dubois']], 'une seule personne possible : rattachée');
assert.ok(linked.some((p) => p.full === 'Paul Durand' && p.nick === 'Paul') && linked.some((p) => p.full === 'Thomas Dubois' && p.nick === 'Thomas D.'), 'entrée dans l’annuaire');
assert.ok(!linked.some((p) => p.nick === 'Thomas' || p.nick === 'Zoé'), 'ambiguë (deux Thomas) ou inconnue : laissée');
assert.ok(!linked.some((p) => p.full === 'Sofia Rossi' && p.nick === 'Sofia Rossi'), 'voix déjà sous un nom complet : rien à faire');
assert.deepStrictEqual(linkVoices(['Paul', 'Paul Durand'], [], ['Paul Durand']).renames, [], 'identité déjà prise par une autre voix : pas de fusion automatique');
assert.deepStrictEqual(linkVoices(['Camille Martin'], dir, agenda), { dir, renames: [] }, 'déjà migrée : rien');

// Légende jointe à la transcription : seulement les personnes qui parlent et dont le nom affiché diffère.
const { peopleLegend, fullText } = await import('../../record/text.js');
const segs = [{ t: 0, speaker: 'Camille', text: 'a' }, { t: 1, speaker: 'Paul', text: 'b' }];
assert.strictEqual(peopleLegend(segs, dir), 'Personnes (nom affiché = nom complet) : Camille = Camille Martin');
assert.ok(fullText({ title: 'X', startedAt: 0, segments: segs }, { people: dir }).includes('Camille = Camille Martin'));
assert.ok(!fullText({ title: 'X', startedAt: 0, segments: segs }).includes('Personnes'), 'sans annuaire : inchangé');
// Noms comparés sans ordre ni casse : « Erwan LEMOAL », « LEMOAL Erwan », « Lemoal, Erwan ».
const { nameKey, sameName, findPerson: fp, voiceCandidates: vc, linkVoices: lv } = await import('../../lib/people.js');
assert.strictEqual(nameKey('Lemoal, Erwan'), nameKey('erwan LEMOAL'));
assert.ok(sameName('LEMOAL Erwan', 'Erwan Lemoal') && sameName('Julien B.', 'julien b') && !sameName('Erwan', 'Erwan Lemoal') && !sameName('', ''));
const d2 = [{ full: 'LEMOAL Erwan', nick: 'Erwan' }];
assert.strictEqual(fp('Erwan Lemoal', d2)?.nick, 'Erwan', 'annuaire en « NOM Prénom », agenda en « Prénom Nom »');
assert.deepStrictEqual([...vc(['Erwan'], d2, { 'Erwan LEMOAL': {} })], [['Erwan LEMOAL', 'Erwan']], 'voix retrouvée quel que soit l’ordre');
assert.deepStrictEqual(lv(['Paul'], [], ['DURAND Paul']).renames, [['Paul', 'DURAND Paul']], 'agenda en « NOM Prénom »');
assert.deepStrictEqual(lv(['Paul Durand'], [{ full: 'durand paul', nick: 'Paul' }], []).renames, [], 'déjà l’identité, autre ordre');
const { parseDirectory: pd } = await import('../../lib/people.js');
assert.deepStrictEqual(pd('Erwan LEMOAL = Erwan\nLemoal, Erwan = Autre\nsans égal\nLéa Roy → Léa'), [{ full: 'Erwan LEMOAL', nick: 'Erwan' }, { full: 'Léa Roy', nick: 'Léa' }], 'annuaire : première ligne gardée par personne');
console.log('people: ok');
