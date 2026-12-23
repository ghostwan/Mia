// Tâches de fond : sujets suivis repris après un échec (trois passages par jour au plus), un seul passage à la fois, et Mia
// ne se recharge pas pendant l'enregistrement d'une réunion.
import http from 'node:http';
import lib from '../lib.js';
const { verify, same } = lib;
let down = true; const asked = [];
const srv = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
  asked.push(/Sujet [AB]/.exec(b)?.[0]);
  if (down) { r.writeHead(500); return r.end('{}'); }
  r.writeHead(200, { 'content-type': 'text/event-stream' }); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '```json\n{"resume":"ok","etat":"ok"}\n```' } }] })}\n\ndata: [DONE]\n\n`);
}); });
await new Promise((r) => { srv.listen(0, '127.0.0.1', r); });
const store = { settings: { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${srv.address().port}/v1` }, model: { custom: 'm' }, experimental: { topics: true } }, topics: [{ id: 'a', name: 'Sujet A', createdAt: 1 }, { id: 'b', name: 'Sujet B', createdAt: 1 }, { id: 'c', name: 'Clos', archived: true }] };
let reloaded = 0; const notes = [];
const area = { get: async (k) => (k == null ? structuredClone(store) : Object.fromEntries((typeof k === 'object' && !Array.isArray(k) ? Object.keys(k) : [k].flat()).filter((x) => x in store).map((x) => [x, structuredClone(store[x])]))), set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async () => {} };
globalThis.chrome = { runtime: { getURL: (p = '') => `chrome-extension://x/${p}`, getManifest: () => ({ version: '1' }), reload: () => { reloaded++; }, sendMessage: async () => {} }, notifications: { create: (id) => notes.push(id) }, storage: { local: area, session: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }, tabs: { query: async () => [] }, windows: { getAll: async () => [] } };
const { refreshDue } = await import('../../lib/topics.js');

const [one, two] = await Promise.all([refreshDue(), refreshDue()]);
verify('deux réveils ensemble : un seul passage', two.errors.length === 0 && two.done === 0, '| les échecs sont rendus', one.errors.length === 2, '| nouvel essai annoncé', one.retry === true);
down = false;
const next = await refreshDue();
same('heure suivante : sujets en échec repris', [next.done, next.errors.length, next.retry], [2, 0, false]);
const n = asked.length; const third = await refreshDue();
verify('réussi : plus rien jusqu’au lendemain', third.done === 0 && asked.length === n);
down = true; store.topicsLastRun = 'hier';
await refreshDue(); await refreshDue(); const last = await refreshDue(); const calls = asked.length; await refreshDue();
verify('en panne toute la journée : trois passages au plus', last.retry === false && last.errors.length === 2 && asked.length === calls);

const { reloadMia } = await import('../../lib/reload.js');
const held = [{ name: 'mia-rec:m1' }];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { query: async () => ({ held }), request: async (...a) => a.at(-1)() } } });
await reloadMia();
verify('réunion en cours d’enregistrement : pas de rechargement, et c’est dit', reloaded === 0 && notes.includes('mia-reload-wait'));
held.length = 0; await reloadMia();
verify('sinon, rechargée', reloaded === 1);
srv.close();
