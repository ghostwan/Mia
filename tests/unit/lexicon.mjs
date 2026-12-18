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
