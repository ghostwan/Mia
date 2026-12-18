// « Qui parle » d'après Teams (expérimental) : noms Teams nettoyés et rattachés aux participants, fusion des cadres.
import assert from 'node:assert/strict';
const { cleanTeamsName, resolveTeamsName, mergeProbes } = await import('../../lib/teamsspeaker.js');

assert.equal(cleanTeamsName('Martin, Zoé (Invité)'), 'Zoé Martin');
assert.equal(cleanTeamsName('Paul Durand (Externe) [Organisateur]'), 'Paul Durand');
assert.equal(cleanTeamsName('  '), '');

const dir = [{ full: 'Alice Lebois', nick: 'Alice' }];
const opts = { people: ['Erwan', 'Alice', 'Paul Durand'], userName: 'Erwan', dir, shorten: true };
assert.deepEqual(resolveTeamsName('Vous', opts), { name: 'Erwan', known: true });
assert.deepEqual(resolveTeamsName('Erwan Pinsard', opts), { name: 'Erwan', known: true }, 'votre prénom');
assert.deepEqual(resolveTeamsName('Lebois, Alice', opts), { name: 'Alice', known: true }, 'annuaire');
assert.deepEqual(resolveTeamsName('Paul Durand (Externe)', opts), { name: 'Paul Durand', known: true });
assert.deepEqual(resolveTeamsName('Martin, Zoé (Invité)', opts), { name: 'Zoé', known: false }, 'nouvelle personne réduite au prénom');
assert.deepEqual(resolveTeamsName('Zoé Martin', { ...opts, shorten: false }), { name: 'Zoé Martin', known: false });
// « Thomas » seul sans initiale dans la liste : la personne Teams « Thomas Petit » lui est rattachée.
assert.equal(resolveTeamsName('Thomas Petit', { people: ['Thomas', 'Thomas D.'], shorten: true }).name, 'Thomas');
assert.equal(resolveTeamsName('', opts).name, '');

// Cadres : les sous-titres priment ; sinon les noms de tous les cadres réunis.
assert.deepEqual(mergeProbes([{ result: { call: true, speakers: ['A', 'B'], via: 'labels' } }, { result: { call: false, speakers: ['C'], via: 'captions' } }]), { call: true, speakers: ['C'], via: 'captions' });
assert.deepEqual(mergeProbes([{ result: { call: false, speakers: [], via: '' } }, { result: { call: true, speakers: ['A'], via: 'outline' } }, {}]), { call: true, speakers: ['A'], via: 'outline' });
assert.deepEqual(mergeProbes([]), { call: false, speakers: [], via: '' });
console.log('teams-speaker : ok');
