// Découpage de la dictée (lib/dictation.js) : rien de perdu, phrase gardée entière, texte provisoire remplacé.
import assert from 'node:assert/strict';
const { createSplitter, joinFrames, placeDictation, FRAME } = await import('../../lib/dictation.js');

const tone = (level) => Float32Array.from({ length: FRAME }, (_, i) => level * Math.SQRT2 * Math.sin(i / 5));
/** Suite de [niveau, durée en dixièmes de seconde] → événements du découpage. */
function run(...parts) {
  const s = createSplitter(); const closed = []; let pauses = 0;
  for (const [level, n] of parts) for (let i = 0; i < n; i++) { const r = s.push(tone(level)); if (r.closed) closed.push(r.closed); if (r.pause) pauses++; }
  const last = s.end(); if (last) closed.push(last);
  return { closed, pauses };
}
const SIL = 0.0004;

// Voix basse (niveau 0,007, ignorée par l'ancien seuil de 0,03), y compris dite dès le clic, sans silence avant.
assert.equal(run([SIL, 5], [0.007, 20], [SIL, 10]).closed.length, 1);
{ const { closed } = run([0.007, 20], [SIL, 10]); assert.ok(closed[0].voiced === 20, 'aucune trame perdue au départ'); }

// Hésitations d'une seconde au milieu d'une phrase : un seul passage, rafraîchi à chaque pause.
{ const { closed, pauses } = run([SIL, 5], [0.08, 12], [SIL, 10], [0.08, 12], [SIL, 10], [0.08, 12], [SIL, 10]);
  assert.equal(closed.length, 1); assert.equal(pauses, 3); assert.equal(closed[0].voiced, 36); }
// Un long silence n'est pas transcrit, et ne coupe pas la phrase.
{ const { closed } = run([0.08, 12], [SIL, 100], [0.08, 12]); assert.equal(closed.length, 1); assert.ok(closed[0].frames.length <= 36, closed[0].frames.length); }
// Bruit de fond : les pauses sont vues quand même.
assert.ok(run([0.008, 60], [0.08, 12], [0.008, 10], [0.08, 12], [0.008, 10]).pauses >= 2);
// Silence, ou claquement de touche isolé : rien à transcrire.
assert.equal(run([SIL, 50]).closed.length, 0);
assert.equal(run([SIL, 10], [0.1, 1], [SIL, 20]).closed.length, 0);

// Long passage : clos à la pause qui suit 15 s ; sans aucune pause, coupé avant 28 s au plus faible, sans rien perdre.
assert.equal(run([0.08, 160], [SIL, 10], [0.08, 20], [SIL, 10]).closed.length, 2);
{ const { closed } = run([0.08, 265], [0.03, 1], [0.08, 60]);
  assert.equal(closed.length, 2); assert.ok(closed.every((c) => c.frames.length <= 280));
  assert.equal(closed[0].frames.length, 265, 'coupé au creux'); assert.equal(closed[0].frames.length + closed[1].frames.length, 326); }
assert.equal(joinFrames([tone(1), tone(1), tone(1)], 1).length, 2 * FRAME);

// Texte provisoire : écrit au curseur, puis remplacé par la phrase entière.
let r = placeDictation('Note :', null, 'Est-ce que tu peux.', 6);
assert.deepEqual([r.value, r.caret], ['Note : Est-ce que tu peux.', 26]);
r = placeDictation(r.value, r.live, 'Est-ce que tu peux résumer ?', r.caret);
assert.deepEqual([r.value, r.caret], ['Note : Est-ce que tu peux résumer ?', 35]);
// Texte ajouté avant ou après par l'utilisateur : gardé, curseur compris.
{ const b = placeDictation('Bon. ' + r.value + ' Merci', r.live, 'Fini.', 5 + r.value.length + 6);
  assert.equal(b.value, 'Bon. Note : Fini. Merci'); assert.equal(b.caret, b.value.length); }
// Texte corrigé ou envoyé entre-temps : on n'y touche pas.
assert.equal(placeDictation('Note : Est-ce que je peux résumer ?', r.live, 'x', 5), null);
assert.equal(placeDictation('', r.live, 'x', 0), null);
console.log('dictation : OK');
