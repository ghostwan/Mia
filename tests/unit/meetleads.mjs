// Pistes de recherche pendant une réunion : quand relire, ce qui est envoyé, réponse du modèle nettoyée.
import assert from 'node:assert';
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p, getManifest: () => ({ version: '0' }), onMessage: { addListener() {} } } };
const { leadsDue, leadsPrompt, parseLeads, LEADS_EVERY, LEADS_MIN } = await import('../../lib/meetleads.js');

const long = 'a'.repeat(LEADS_MIN);
const segs = [{ speaker: 'Paul', text: 'AVANT' }, { speaker: 'Mia', text: 'REPONSE_MIA' }, { speaker: '', text: long }];
const now = 10 * LEADS_EVERY;
assert.equal(leadsDue(segs, {}, now), true);
assert.equal(leadsDue(segs, { from: 3 }, now), false, 'rien de nouveau');
assert.equal(leadsDue(segs.slice(0, 2), {}, now), false, 'trop peu de choses dites');
assert.equal(leadsDue(segs, { at: now - LEADS_EVERY + 1 }, now), false, 'trop tôt');

const p = leadsPrompt(segs, 2, [{ label: 'Quota', question: 'Quel quota ?' }]);
assert.ok(p.indexOf('Paul : AVANT') < p.indexOf('Ce qui vient de se dire') && p.includes(long) && p.includes('Quota : Quel quota ?') && !p.includes('REPONSE_MIA'));
assert.ok(!leadsPrompt(segs, 0).includes('Juste avant'));

const ok = { label: 'Quota  API', question: 'Quel est le quota ?' };
assert.deepEqual(parseLeads('```json\n' + JSON.stringify([ok, { label: 'x' }, ok]) + '\n```'), [{ label: 'Quota API', question: 'Quel est le quota ?' }]);
assert.deepEqual(parseLeads(JSON.stringify([{ label: 'quota api', question: 'Autre' }]), [{ label: 'Quota API', question: 'z' }]), [], 'déjà proposée');
assert.equal(parseLeads(JSON.stringify([1, 2, 3].map((n) => ({ label: `L${n}`, question: `Q${n}` })))).length, 2);
for (const bad of ['[]', '', 'Rien à signaler.', '[oups', null]) assert.deepEqual(parseLeads(bad), []);
console.log('meetleads : ok');
