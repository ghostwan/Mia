// Tri d'une correction par le modèle : réunions concernées, passages proches, réponse vérifiée, précision ajoutée puis retirée.
import assert from 'node:assert/strict';
let store = { recMeetings: [{ id: 'mtg-1', title: 'Daily', segments: [{ t: 0, text: 'x' }] }] };
globalThis.chrome = { storage: { local: { get: async (k) => structuredClone(typeof k === 'string' ? { [k]: store[k] } : store), set: async (v) => { Object.assign(store, structuredClone(v)); } } } };
const { meetingsOf, passages, sortFix, readSort, addMeetingNote, removeMeetingNote } = await import('../../lib/fixsort.js');
const { learnFixes } = await import('../../lib/lexicon.js');

const seg = (text, speaker = 'A') => ({ text, speaker });
const recs = [{ id: 'mtg-1', segments: [seg('bonjour'), seg('le bug est sur Androïde'), seg('ok', 'B'), seg('rien à voir'), seg('fin')] }, { id: 'mtg-2', segments: [seg('autre')] }, { id: 'mtg-3', segments: [] }];
const conv = { id: 'c', contexts: [{ kind: 'meeting', ref: 'mtg-1' }], messages: [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b', steps: [{ text: 'Lecture', detail: 'x {"id":"mtg-2"}' }] }, { role: 'user', api: '(id mtg-3)' }] };
assert.deepEqual(meetingsOf(conv, 1, recs).map((m) => m.id), ['mtg-2', 'mtg-1'], 'la dernière lue d’abord');
assert.deepEqual(meetingsOf({ id: 'z', messages: [{ role: 'assistant', text: 'mtg' }] }, 0, recs), []);
assert.equal(passages(recs[0], 'Le bug est sur Android'), 'A : bonjour\nA : le bug est sur Androïde\nB : ok');
assert.ok(passages({ segments: Array.from({ length: 500 }, () => seg(`projet ${'x'.repeat(50)}`)) }, 'projet').length < 3600);

const o = { candidates: [{ variant: 'Orion', term: 'Oryon' }], meetings: [recs[0]] };
assert.deepEqual(readSort('```json\n{"lexique":[1],"precision":"","reunion":""}\n```', o), { learned: o.candidates, note: null });
assert.deepEqual(readSort('{"lexique":[2,"x"],"precision":" Le bug est\\nsur iOS. ","reunion":"faux"}', o), { learned: [], note: { meeting: 'mtg-1', text: 'Le bug est sur iOS.' } });
assert.equal(readSort('{"lexique":[],"precision":"x","reunion":"faux"}', { candidates: [], meetings: recs }).note, null, 'réunion inconnue parmi plusieurs');
assert.equal(readSort('{"precision":"x"}', { candidates: [], meetings: [] }).note, null);
assert.throws(() => readSort('Je ne sais pas', o));
let asked;
await sortFix({ before: 'Bug sur Orion', after: 'Bug sur Oryon', ...o, ask: async (s, u) => { asked = u; return '{}'; } });
assert.match(asked, /1\. « Orion » → « Oryon »[\s\S]*Réunion mtg-1/);

// Évident : sans appel au modèle. Un nom, un sigle ou un numéro : le modèle tranche.
const clear = (a, b) => learnFixes(a, b).map((f) => f.clear).join();
for (const [a, b, want] of [['une fautte', 'une faute', 'true'], ['un ticket jira', 'un ticket Jira', 'true'], ['sur Omni Plus ici', 'sur OmniPlus ici', 'true'],
  ['sur Android ici', 'sur iOS ici', 'false'], ['vu Mael ici', 'vu Maelle ici', 'false'], ['sur iOS17 ici', 'sur iOS18 ici', 'false'], ['sur Canal ici', 'sur Canal+ ici', 'false']]) assert.equal(clear(a, b), want, `${a} → ${b}`);

const one = await addMeetingNote('mtg-1', 'A'); const two = await addMeetingNote('mtg-1', 'B');
assert.ok(two.at > one.at && two.count === 2 && store.recMeetings[0].updatedAt >= two.at);
assert.equal(await removeMeetingNote('mtg-1', one.at), true); assert.deepEqual(store.recMeetings[0].notes.map((n) => n.text), ['B']);
await removeMeetingNote('mtg-1', two.at); assert.equal('notes' in store.recMeetings[0], false);
assert.equal(await removeMeetingNote('mtg-1', 1), false); assert.equal(await addMeetingNote('absente', 'x'), null);
console.log('tri des corrections : OK', true);
