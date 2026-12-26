import assert from 'node:assert';
const { parseLexicon, formatLexicon, applyLexicon, correctMeeting } = await import('../../lib/lexicon.js');

const entries = parseLexicon(`# projets
ZHA = ZH, zh a, the hache
Jira
SSO = S S O; ess ess o
Sofiane = Sofian, Sophiane
`);
assert.deepStrictEqual(entries.map((e) => e.term), ['ZHA', 'Jira', 'SSO', 'Sofiane']);
assert.deepStrictEqual(entries[0].variants, ['ZH', 'zh a', 'the hache']);
assert.strictEqual(formatLexicon(entries).split('\n')[0], 'ZHA = ZH, zh a, the hache');
assert.deepStrictEqual(parseLexicon(formatLexicon(entries)), entries, 'aller-retour');

const lex = { enabled: true, entries };
const t = (s) => applyLexicon(s, lex);
assert.strictEqual(t('trouve les infos sur ZH demain'), 'trouve les infos sur ZHA demain');
assert.strictEqual(t('Zh A et the Hache, puis zh a.'), 'ZHA et ZHA, puis ZHA.', 'casse libre, espaces souples, plus longue variante d\'abord');
assert.strictEqual(t('un ticket jira sur le sso'), 'un ticket Jira sur le SSO', 'casse rétablie');
assert.strictEqual(t('Sofian a dit que Sophiane viendra'), 'Sofiane a dit que Sofiane viendra');
assert.strictEqual(t('la zone zip et Zimbra'), 'la zone zip et Zimbra', 'jamais au milieu d\'un mot');
assert.strictEqual(t('éZH'), 'éZH', 'accents : frontière de mot Unicode');
assert.strictEqual(t(t('ZH')), 'ZHA', 'idempotent');
assert.strictEqual(applyLexicon('ZH', { enabled: false, entries }), 'ZH', 'désactivé');
assert.strictEqual(applyLexicon('ZH', { enabled: true, entries: [] }), 'ZH', 'vide');
assert.strictEqual(applyLexicon('ZH', undefined), 'ZH', 'absent (anciens réglages)');
assert.strictEqual(applyLexicon('a (b) c', { enabled: true, entries: [{ term: 'X', variants: ['(b)'] }] }), 'a X c', 'caractères spéciaux échappés sans planter');

const m = { id: 'r', segments: [{ t: 0, speaker: 'A', text: 'on parle de ZH' }, { t: 5, text: '' }] };
assert.strictEqual(correctMeeting(m, lex).segments[0].text, 'on parle de ZHA');
assert.strictEqual(m.segments[0].text, 'on parle de ZH', 'la réunion stockée n\'est pas modifiée');
console.log('lexicon : OK');

// ---------- Apprentissage depuis une correction ----------
const { learnVariants, addToLexicon, occurrences } = await import('../../lib/lexicon.js');
const eq = (a, b, m) => assert.deepStrictEqual(a, b, m);
eq(learnVariants('on avance sur ZH cette semaine', 'on avance sur ZHA cette semaine'), [{ variant: 'ZH', term: 'ZHA' }], 'un mot remplacé');
eq(learnVariants('le the hache est prêt', 'le AI est prêt'), [{ variant: 'the hache', term: 'AI' }], 'plusieurs mots remplacés par un');
eq(learnVariants('ZH et zh a, puis the hache.', 'ZHA et ZHA, puis AI.'), [{ variant: 'ZH', term: 'ZHA' }, { variant: 'zh a', term: 'ZHA' }, { variant: 'the hache', term: 'AI' }], 'plusieurs corrections, ponctuation écartée');
eq(learnVariants('un ticket jira validé', 'un ticket Jira validé'), [{ variant: 'jira', term: 'Jira' }], 'casse seule');
eq(learnVariants('on avance cette semaine', 'on avance vite cette semaine'), [], 'mot ajouté : rien à apprendre');
eq(learnVariants('on avance vite cette semaine', 'on avance cette semaine'), [], 'mot retiré : rien à apprendre');
eq(learnVariants('bonjour à tous', 'bonjour à tous.'), [], 'ponctuation seule');
eq(learnVariants('a b c d e f', 'x y z w v u'), [], 'tout réécrit (plus de 4 mots) : pas de variante');
eq(learnVariants('Sofian est là', 'Sofiane est là'), [{ variant: 'Sofian', term: 'Sofiane' }]);

let lx = addToLexicon({ enabled: true, entries: [] }, { variant: 'ZH', term: 'ZHA' });
lx = addToLexicon(lx, { variant: 'the hache', term: 'ZHA' });
lx = addToLexicon(lx, { variant: 'zh', term: 'ZHA' });
eq(lx.entries, [{ term: 'ZHA', variants: ['ZH', 'the hache'] }], 'variantes ajoutées au même terme, sans doublon');
lx = addToLexicon(lx, { variant: 'jira', term: 'Jira' });
eq(lx.entries[1], { term: 'Jira', variants: [] }, 'casse seule : le terme suffit');
assert.strictEqual(applyLexicon('le ZH du jira', lx), 'le ZHA du Jira', 'le lexique appris s\'applique');
assert.strictEqual(occurrences(['ZH ici', 'zh a là', 'zhou', 'rien'], 'ZH'), 2, 'mot entier (« zhou » exclu), casse libre');
console.log('lexicon (apprentissage) : OK');

// ---------- Corrections faites dans une réponse : seules les vraies erreurs entrent au lexique ----------
const { learnFixes, removeFromLexicon } = await import('../../lib/lexicon.js');
const l1 = (a, b, o) => learnFixes(a, b, o).map((f) => `${f.variant}>${f.term}`).join();
for (const [a, b, want, o] of [
  ['pour OmniPlus Security, bêta', 'pour OmniPlay Security, bêta', 'OmniPlus>OmniPlay'],
  ['pour OmniPlus Security, bêta', 'pour Home + Security, bêta', 'OmniPlus>Home +'],
  ['pour OmniPlus Security, bêta', 'pour Home + Security, bêta', 'OmniPlus Security>Home + Security', { whole: { variant: 'OmniPlus Security', term: 'Home + Security' } }],
  ['sur Canal plus hier', 'sur Canal+ hier', 'Canal plus>Canal+'],
  ['vu avec Mael demain', 'vu avec Maelle demain', 'Mael>Maelle'],
  ['Mael a dit', 'Maelle a dit', 'Mael>Maelle'],
  ['l’Orion est', 'l’Oryon est', 'Orion>Oryon'],
  ['le the hache est', 'le ZHA est', 'the hache>ZHA'],
  ['un ticket jira', 'un ticket Jira', 'jira>Jira'],
  ['une fautte ici', 'une faute ici', 'fautte>faute'],
  ['prévu lundi', 'prévu mardi', ''], ['il en reste 12', 'il en reste 13', ''], ['Mia sont là', 'Mia ont là', ''],
  ['c’est valide', 'c’est validé', ''], ['le jour', 'les jours', ''], ['il est optimiste', 'il est pessimiste', ''],
  ['reste à voir', 'Reste à voir', ''], ['', 'ajout', ''],
  ['dit par Kevin hier', 'dit par Paul hier', '', { names: ['Kevin Durand'] }],
  ['sur ZHA hier', 'sur Kube hier', '', { lexicon: { entries: [{ term: 'ZHA', variants: ['ZH'] }] } }],
  ['vu avec Mael hier', 'vu avec Maelle hier', '', { lexicon: { entries: [{ term: 'Maelle', variants: ['Mael'] }] } }],
]) assert.strictEqual(l1(a, b, o), want, `${a} → ${b}`);
assert.strictEqual(applyLexicon('pour OmniPlus Security, bêta', addToLexicon({ entries: [{ term: 'Home', variants: ['OmniPlus'] }] }, { variant: 'OmniPlus Security', term: 'Home + Security' })), 'pour Home + Security, bêta', 'signe gardé, expression avant le mot seul');
// La dernière correction l'emporte, les variantes suivent.
eq(addToLexicon({ entries: [{ term: 'Mae', variants: ['Mael'] }] }, { variant: 'Mae', term: 'Maelle' }).entries, [{ term: 'Maelle', variants: ['Mae', 'Mael'] }]);
eq(addToLexicon({ entries: [{ term: 'A1', variants: ['x1'] }] }, { variant: 'x1', term: 'B1' }).entries, [{ term: 'A1', variants: [] }, { term: 'B1', variants: ['x1'] }]);
eq(removeFromLexicon({ entries: [{ term: 'Maelle', variants: ['Mael'] }] }, { variant: 'Mael', term: 'Maelle', created: true }).entries, []);
console.log('lexicon (corrections dans une réponse) : OK');
