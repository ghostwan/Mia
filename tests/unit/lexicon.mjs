import assert from 'node:assert';
const { parseLexicon, formatLexicon, applyLexicon, correctMeeting } = await import('../../lib/lexicon.js');

const entries = parseLexicon(`# projets
ZIA = ZI, zi a, the eye
Jira
SSO = S S O; ess ess o
Sofiane = Sofian, Sophiane
`);
assert.deepStrictEqual(entries.map((e) => e.term), ['ZIA', 'Jira', 'SSO', 'Sofiane']);
assert.deepStrictEqual(entries[0].variants, ['ZI', 'zi a', 'the eye']);
assert.strictEqual(formatLexicon(entries).split('\n')[0], 'ZIA = ZI, zi a, the eye');
assert.deepStrictEqual(parseLexicon(formatLexicon(entries)), entries, 'aller-retour');

const lex = { enabled: true, entries };
const t = (s) => applyLexicon(s, lex);
assert.strictEqual(t('trouve les infos sur ZI demain'), 'trouve les infos sur ZIA demain');
assert.strictEqual(t('Zi A et the Eye, puis zi a.'), 'ZIA et ZIA, puis ZIA.', 'casse libre, espaces souples, plus longue variante d\'abord');
assert.strictEqual(t('un ticket jira sur le sso'), 'un ticket Jira sur le SSO', 'casse rétablie');
assert.strictEqual(t('Sofian a dit que Sophiane viendra'), 'Sofiane a dit que Sofiane viendra');
assert.strictEqual(t('la zone zip et Zimbra'), 'la zone zip et Zimbra', 'jamais au milieu d\'un mot');
assert.strictEqual(t('éZI'), 'éZI', 'accents : frontière de mot Unicode');
assert.strictEqual(t(t('ZI')), 'ZIA', 'idempotent');
assert.strictEqual(applyLexicon('ZI', { enabled: false, entries }), 'ZI', 'désactivé');
assert.strictEqual(applyLexicon('ZI', { enabled: true, entries: [] }), 'ZI', 'vide');
assert.strictEqual(applyLexicon('ZI', undefined), 'ZI', 'absent (anciens réglages)');
assert.strictEqual(applyLexicon('a (b) c', { enabled: true, entries: [{ term: 'X', variants: ['(b)'] }] }), 'a X c', 'caractères spéciaux échappés sans planter');

const m = { id: 'r', segments: [{ t: 0, speaker: 'A', text: 'on parle de ZI' }, { t: 5, text: '' }] };
assert.strictEqual(correctMeeting(m, lex).segments[0].text, 'on parle de ZIA');
assert.strictEqual(m.segments[0].text, 'on parle de ZI', 'la réunion stockée n\'est pas modifiée');
console.log('lexicon : OK');

// ---------- Apprentissage depuis une correction ----------
const { learnVariants, addToLexicon, occurrences } = await import('../../lib/lexicon.js');
const eq = (a, b, m) => assert.deepStrictEqual(a, b, m);
eq(learnVariants('on avance sur ZI cette semaine', 'on avance sur ZIA cette semaine'), [{ variant: 'ZI', term: 'ZIA' }], 'un mot remplacé');
eq(learnVariants('le the eye est prêt', 'le AI est prêt'), [{ variant: 'the eye', term: 'AI' }], 'plusieurs mots remplacés par un');
eq(learnVariants('ZI et zi a, puis the eye.', 'ZIA et ZIA, puis AI.'), [{ variant: 'ZI', term: 'ZIA' }, { variant: 'zi a', term: 'ZIA' }, { variant: 'the eye', term: 'AI' }], 'plusieurs corrections, ponctuation écartée');
eq(learnVariants('un ticket jira validé', 'un ticket Jira validé'), [{ variant: 'jira', term: 'Jira' }], 'casse seule');
eq(learnVariants('on avance cette semaine', 'on avance vite cette semaine'), [], 'mot ajouté : rien à apprendre');
eq(learnVariants('on avance vite cette semaine', 'on avance cette semaine'), [], 'mot retiré : rien à apprendre');
eq(learnVariants('bonjour à tous', 'bonjour à tous.'), [], 'ponctuation seule');
eq(learnVariants('a b c d e f', 'x y z w v u'), [], 'tout réécrit (plus de 4 mots) : pas de variante');
eq(learnVariants('Sofian est là', 'Sofiane est là'), [{ variant: 'Sofian', term: 'Sofiane' }]);

let lx = addToLexicon({ enabled: true, entries: [] }, { variant: 'ZI', term: 'ZIA' });
lx = addToLexicon(lx, { variant: 'the eye', term: 'ZIA' });
lx = addToLexicon(lx, { variant: 'zi', term: 'ZIA' });
eq(lx.entries, [{ term: 'ZIA', variants: ['ZI', 'the eye'] }], 'variantes ajoutées au même terme, sans doublon');
lx = addToLexicon(lx, { variant: 'jira', term: 'Jira' });
eq(lx.entries[1], { term: 'Jira', variants: [] }, 'casse seule : le terme suffit');
assert.strictEqual(applyLexicon('le ZI du jira', lx), 'le ZIA du Jira', 'le lexique appris s\'applique');
assert.strictEqual(occurrences(['ZI ici', 'zi a là', 'zip', 'rien'], 'ZI'), 2, 'mot entier (« zip » exclu), casse libre');
console.log('lexicon (apprentissage) : OK');

// ---------- Corrections faites dans une réponse : seules les vraies erreurs entrent au lexique ----------
const { learnFixes, removeFromLexicon } = await import('../../lib/lexicon.js');
const l1 = (a, b, o) => learnFixes(a, b, o).map((f) => `${f.variant}>${f.term}`).join();
for (const [a, b, want, o] of [
  ['pour OmniPlus Next, bêta', 'pour OmniPlay Next, bêta', 'OmniPlus>OmniPlay'],
  ['pour OmniPlus Next, bêta', 'pour Home + Next, bêta', 'OmniPlus>Home +'],
  ['pour OmniPlus Next, bêta', 'pour Home + Next, bêta', 'OmniPlus Next>Home + Next', { whole: { variant: 'OmniPlus Next', term: 'Home + Next' } }],
  ['sur Canal plus hier', 'sur Canal+ hier', 'Canal plus>Canal+'],
  ['vu avec Joff demain', 'vu avec Jofre demain', 'Joff>Jofre'],
  ['Joff a dit', 'Jofre a dit', 'Joff>Jofre'],
  ['l’Orion est', 'l’Oryon est', 'Orion>Oryon'],
  ['le the eye est', 'le ZIA est', 'the eye>ZIA'],
  ['un ticket jira', 'un ticket Jira', 'jira>Jira'],
  ['une fautte ici', 'une faute ici', 'fautte>faute'],
  ['prévu lundi', 'prévu mardi', ''], ['il en reste 12', 'il en reste 13', ''], ['Mia sont là', 'Mia ont là', ''],
  ['c’est valide', 'c’est validé', ''], ['le jour', 'les jours', ''], ['il est optimiste', 'il est pessimiste', ''],
  ['reste à voir', 'Reste à voir', ''], ['', 'ajout', ''],
  ['dit par Kevin hier', 'dit par Paul hier', '', { names: ['Kevin Durand'] }],
  ['sur ZIA hier', 'sur Kube hier', '', { lexicon: { entries: [{ term: 'ZIA', variants: ['ZI'] }] } }],
  ['vu avec Joff hier', 'vu avec Jofre hier', '', { lexicon: { entries: [{ term: 'Jofre', variants: ['Joff'] }] } }],
]) assert.strictEqual(l1(a, b, o), want, `${a} → ${b}`);
assert.strictEqual(applyLexicon('pour OmniPlus Next, bêta', addToLexicon({ entries: [{ term: 'Home', variants: ['OmniPlus'] }] }, { variant: 'OmniPlus Next', term: 'Home + Next' })), 'pour Home + Next, bêta', 'signe gardé, expression avant le mot seul');
// La dernière correction l'emporte, les variantes suivent.
eq(addToLexicon({ entries: [{ term: 'Jof', variants: ['Joff'] }] }, { variant: 'Jof', term: 'Jofre' }).entries, [{ term: 'Jofre', variants: ['Jof', 'Joff'] }]);
eq(addToLexicon({ entries: [{ term: 'A1', variants: ['x1'] }] }, { variant: 'x1', term: 'B1' }).entries, [{ term: 'A1', variants: [] }, { term: 'B1', variants: ['x1'] }]);
eq(removeFromLexicon({ entries: [{ term: 'Jofre', variants: ['Joff'] }] }, { variant: 'Joff', term: 'Jofre', created: true }).entries, []);
console.log('lexicon (corrections dans une réponse) : OK');
