// Dictée sur le téléphone (lib/speech.js) : phrases ni répétées ni perdues, écoute reprise après un silence, bonne langue.
import assert from 'node:assert/strict';
import { speechText, speechLang, listen } from '../../lib/speech.js';
import { placeDictation } from '../../lib/dictation.js';
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
const { dictationLang } = await import('../../lib/asrcombos.js');

const res = (...t) => t.map((transcript) => [{ transcript }]);
assert.equal(speechText(res('je', 'je veux', 'je veux un', 'Je veux un résumé')), 'Je veux un résumé', 'Android : une seule fois');
assert.equal(speechText(res('rap', 'rappelle', 'rappelle-moi')), 'rappelle-moi', 'mot allongé');
assert.equal(speechText(res('je veux un résumé', ' de la réunion', 'du matin')), 'je veux un résumé de la réunion du matin');
assert.equal(speechText(res('non', '', 'le deuxième')), 'non le deuxième');
assert.equal(speechLang('fr', ['en-US', 'en']), 'fr-FR', 'téléphone en anglais : on écoute du français');
assert.equal(speechLang('fr', ['en-US', 'fr-CA']), 'fr-CA');

const combos = [{ id: 'p|', model: 'p', language: '' }, { id: 'c|en', model: 'c', language: 'en' }];
const s = (dictationComboId) => ({ transcription: { combos, comboId: 'c|en', model: 'c', language: 'en', dictationComboId } });
assert.equal(dictationLang(s('')), 'fr', 'réunions en anglais : la dictée reste en français');
assert.equal(dictationLang(s('c|en')), 'en', 'anglais choisi pour la dictée');

// Une écoute complète sur une saisie factice.
const all = [];
class Speech { constructor() { all.push(this); } start() { this.on = true; } stop() { this.onend(); } say(...t) { this.onresult({ results: res(...t) }); } }
const field = (value = '') => ({ value, write(text, live) { const p = placeDictation(this.value, live, text); if (!p) return null; this.value = p.value; return p.live; } });
const open = (f) => { all.length = 0; const seen = { ends: 0, errors: [] }; const l = listen(Speech, { lang: 'fr-FR', write: (t, v) => f.write(t, v), onError: (c) => seen.errors.push(c), onEnd: () => { seen.ends++; } }); return { l, seen }; };
{ const f = field('Note :'); const { l, seen } = open(f);
  assert.deepEqual([all[0].lang, all[0].continuous, all[0].interimResults], ['fr-FR', true, true]);
  all[0].say('résume'); all[0].say('résume', 'résume la réunion');
  assert.equal(f.value, 'Note : résume la réunion', 'écrit pendant la parole, sans répétition');
  all[0].onend(); assert.equal(all.length, 2, 'silence : l\'écoute reprend'); assert.equal(seen.ends, 0);
  all[1].say('de ce matin'); assert.equal(f.value, 'Note : résume la réunion de ce matin');
  l.stop(); assert.equal(seen.ends, 1); assert.equal(all.length, 2); }
// Rien dit : l'écoute ne tourne pas sans fin.
{ const { seen } = open(field()); all[0].onerror({ error: 'no-speech' }); all[0].onend(); assert.deepEqual([all.length, seen.ends, seen.errors.length], [1, 1, 0]); }
// Texte corrigé, puis message envoyé, pendant la dictée : rien n'est réécrit, seule la suite s'ajoute.
{ const f = field(); open(f); all[0].say('bonjour maël'); f.value = 'Bonjour Maelle'; all[0].say('bonjour maël comment vas-tu'); assert.equal(f.value, 'Bonjour Maelle comment vas-tu'); f.value = ''; all[0].say('bonjour maël comment vas-tu aujourd\'hui'); assert.equal(f.value, 'aujourd\'hui'); }
{ const { seen } = open(field()); all[0].onerror({ error: 'network' }); all[0].onend(); assert.deepEqual([seen.errors, seen.ends, all.length], [['network'], 1, 1]); }
console.log('speech : OK');
