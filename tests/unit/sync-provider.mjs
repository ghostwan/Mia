// Synchronisation : seul le dépôt GitHub existe ; choix local ; les anciennes valeurs « google » / « dropbox »
// (services retirés) sont lues comme « dépôt GitHub s'il est configuré, sinon aucun », et leurs jetons nettoyés.
import assert from 'node:assert';

let store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, store[x]])); },
    set: async (o) => { Object.assign(store, o); },
    remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
  }, onChanged: { addListener() {} } },
  runtime: { id: 'test' },
};
let fetched = 0;
globalThis.fetch = async () => { fetched++; throw new Error('réseau interdit dans ce test'); };
const { syncProvider, setSyncProvider, anySyncConfigured, syncNow } = await import('../../lib/sync.js');

const gh = { repo: 'moi/mia-data', token: 'github_pat_x' };
const old = { accessToken: 'a', expiresAt: Date.now() + 1e6 };
const cases = [
  ['rien de configuré', {}, 'none'],
  ['GitHub seul', { settings: { sync: { github: gh } } }, 'github'],
  ['ancien Google seul', { googleAuth: old, syncProvider: 'google' }, 'none'],
  ['ancien Dropbox + GitHub configuré', { dropboxAuth: old, syncProvider: 'dropbox', settings: { sync: { github: gh } } }, 'github'],
  ['ancien Google sans valeur choisie', { googleAuth: old }, 'none'],
];
for (const [label, initial, expected] of cases) {
  store = structuredClone(initial);
  assert.strictEqual(await syncProvider(), expected, label);
  for (const k of ['googleAuth', 'dropboxAuth', 'syncStatus', 'dropboxStatus']) assert.ok(!(k in store), `${label} : ${k} nettoyé`);
}
store = {};
await syncProvider();
assert.ok(!('syncProvider' in store), 'installation neuve : rien n\'est écrit');

// Choix explicite respecté.
store = { settings: { sync: { github: gh } } };
await setSyncProvider('none');
assert.strictEqual(await syncProvider(), 'none');
assert.strictEqual(await anySyncConfigured(), false, 'aucune : rien ne se synchronise');
assert.strictEqual(await syncNow(), null);
assert.strictEqual(fetched, 0, 'aucun appel réseau');
console.log('sync-provider : OK');
