import assert from 'node:assert';
const { tokens, wer, termRecall, evaluate } = await import('../tools/asr-eval.mjs');
const { parseLexicon } = await import('../../lib/lexicon.js');

assert.deepStrictEqual(tokens('[00:05] Erwan : Bonjour, à tous !\n[01:10:02] On avance.'), ['bonjour', 'a', 'tous', 'on', 'avance']);
assert.strictEqual(wer('un deux trois quatre', 'un deux trois quatre'), 0);
assert.strictEqual(wer('un deux trois quatre', 'un deux quatre'), 0.25, 'une suppression sur 4 mots');
assert.strictEqual(wer('un deux', 'un trois quatre'), 1, 'une substitution + une insertion sur 2 mots');
assert.strictEqual(wer('', ''), 0);

const ref = 'On avance sur ZHA. Le ticket Jira de ZHA est validé. Merci.';
const hyp = 'On avance sur ZH. Le ticket Jira de the hache est validé. Merci.';
assert.strictEqual(termRecall(ref, hyp, 'ZHA'), 0, 'aucune des 2 occurrences retrouvée');
assert.strictEqual(termRecall(ref, hyp, 'Jira'), 1);
assert.strictEqual(termRecall(ref, hyp, 'Absent'), null, 'terme absent de la référence : ignoré');
const lexicon = { enabled: true, entries: parseLexicon('ZHA = ZH, the hache\nJira') };
const r = evaluate(ref, hyp, lexicon);
assert.ok(r.wer > 0 && r.werLexicon === 0, 'le lexique ramène le WER à 0 ici');
assert.deepStrictEqual(r.terms.map((t) => [t.term, t.raw, t.lexicon]), [['ZHA', 0, 1], ['Jira', 1, 1]]);
console.log('asr-eval : OK');
