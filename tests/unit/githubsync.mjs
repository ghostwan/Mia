// Synchronisation avec un dépôt GitHub privé : deux appareils, un faux GitHub en mémoire (API git données).
import { createHash } from 'node:crypto';
import { withConvs } from '../fixtures/fake-github.mjs';

const ok = (label, cond) => { console.log(label, cond); if (!cond) process.exitCode = 1; };
const sha = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');

// ---------- Faux GitHub ----------
const blobs = {}, trees = {}, commits = {}, refs = {};
let calls = [];
const put = (store, value) => { const id = createHash('sha1').update(JSON.stringify(value) + Math.random()).digest('hex'); store[id] = value; return id; };
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
  const path = url.replace('https://api.github.com/repos/me/mia-data', '');
  calls.push(`${method} ${path}`);
  const data = body ? JSON.parse(body) : {};
  if (path === '') return reply(200, { private: true, default_branch: 'main', size: Object.keys(refs).length });
  if (method === 'GET' && path.startsWith('/git/ref/heads/')) return refs.main ? reply(200, { object: { sha: refs.main } }) : reply(409, { message: 'Git Repository is empty.' });
  if (method === 'PUT' && path === '/contents/README.md') {
    const text = Buffer.from(data.content, 'base64').toString();
    blobs[sha(text)] = text;
    refs.main = put(commits, { tree: put(trees, { 'README.md': sha(text) }) });
    return reply(201, {});
  }
  if (path.startsWith('/git/commits/')) return reply(200, { tree: { sha: commits[path.split('/').pop()].tree } });
  if (path.startsWith('/git/trees/')) return reply(200, { tree: Object.entries(trees[path.split('/').pop().split('?')[0]]).map(([p, s]) => ({ path: p, type: 'blob', sha: s })) });
  if (method === 'GET' && path.startsWith('/git/blobs/')) return reply(200, { content: Buffer.from(blobs[path.split('/').pop()]).toString('base64') });
  if (method === 'POST' && path === '/git/blobs') { const text = Buffer.from(data.content, 'base64').toString(); blobs[sha(text)] = text; return reply(201, { sha: sha(text) }); }
  if (method === 'POST' && path === '/git/trees') {
    const tree = { ...trees[data.base_tree] };
    for (const e of data.tree) {
      if (e.sha === null) delete tree[e.path];
      else if (e.content !== undefined) { blobs[sha(e.content)] = e.content; tree[e.path] = sha(e.content); } else tree[e.path] = e.sha;
    }
    return reply(201, { sha: put(trees, tree) });
  }
  if (method === 'POST' && path === '/git/commits') return reply(201, { sha: put(commits, { tree: data.tree, parent: data.parents[0] }) });
  if (method === 'PATCH' && path === '/git/refs/heads/main') {
    if (commits[data.sha].parent !== refs.main) return reply(422, { message: 'Update is not a fast forward' });
    refs.main = data.sha; return reply(200, {});
  }
  return reply(404, { message: `inconnu : ${method} ${path}` });
};
const file = (path) => { const t = trees[commits[refs.main].tree]; return t[path] && JSON.parse(blobs[t[path]]); };

// ---------- Deux appareils (stockage chrome séparé) ----------
const device = (data) => {
  const store = withConvs(structuredClone(data));
  const pick = (keys) => keys == null ? { ...store } : Object.fromEntries([keys].flat().filter((k) => Object.keys(store).includes(k)).map((k) => [k, structuredClone(store[k])]));
  return { identity: { getRedirectURL: () => '' }, storage: { local: {
    get: async (keys) => pick(keys), set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async (k) => { for (const x of [k].flat()) delete store[x]; },
  } }, store };
};
const github = (extra = {}) => ({ sync: { github: { repo: 'me/mia-data', token: 'ghp_secret', voices: true, private: true, full: true, secrets: true, chatDays: 0, ...extra } } });
const A = device({
  settings: { userName: 'Erwan', services: { gitlab: { token: 'glpat-A' } }, ...github() },
  conversations: [{ id: 'c/1', updatedAt: 10, messages: [{ role: 'user', content: 'Bonjour', api: 'page brute' }] }],
  meetings: [{ id: 'm1', updatedAt: 10, private: true, title: '1 to 1 Tom' }],
  voices: { Sarah: { at: 10, v: [1, 2] }, Nadia: { at: 10, v: [3] } },
  copilotAuth: { token: 'copilot-A' },
});
const B = device({ settings: { ...github() } });

globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');

let st = await githubSync();
ok('1. dépôt vide initialisé puis premier commit:', !!refs.main && !!file('state.json') && !!st.commit);
ok('   fichier par conversation (identifiant nettoyé):', file('conversations/c_1.json')?.messages[0].api === 'page brute');
ok('   1 to 1, voix et jeton Copilot envoyés (options cochées):', file('meetings/m1.json')?.private && !!file('voices.json').Sarah && file('secrets.json').copilotAuth.token === 'copilot-A');
const rawFile = (path) => { const t = trees[commits[refs.main].tree]; return t[path] ? blobs[t[path]] : ''; };
ok('   todo.md lisible, sans heure (pas de commit inutile):', rawFile('todo.md').startsWith('# To-do') && !/\d{1,2}:\d{2}/.test(rawFile('todo.md').split('\n')[2] || ''));
ok('   jamais le jeton GitHub ni la connexion Google:', !JSON.stringify(Object.values(blobs)).includes('ghp_secret') && !JSON.stringify(Object.values(blobs)).includes('google-A'));

globalThis.chrome = B;
await githubSync();
ok('2. second appareil : reçoit conversations, 1 to 1 et voix:', B.store.conversations?.length === 1 && B.store.meetings?.length === 1 && Object.keys(B.store.voices || {}).join() === 'Sarah,Nadia');
ok('   jetons reçus (il n\'en avait pas) ; garde son jeton GitHub:', B.store.copilotAuth?.token === 'copilot-A' && B.store.settings.services.gitlab.token === 'glpat-A' && B.store.settings.sync.github.token === 'ghp_secret');

// B oublie une voix et ajoute une conversation.
const { forgetVoice } = await import('../../lib/voices.js');
await forgetVoice('Nadia');
B.store.conversations = [...B.store.conversations, { id: 'c2', updatedAt: 20, messages: [{ role: 'user', content: 'Depuis B' }] }];
await githubSync();

globalThis.chrome = A;
calls = [];
await githubSync();
const fetched = calls.filter((c) => c.startsWith('GET /git/blobs/')).length;
ok('3. retour sur A : nouvelle conversation reçue, voix oubliée retirée:', A.store.conversations.length === 2 && Object.keys(A.store.voices).join() === 'Sarah');
ok(`   seuls les fichiers modifiés sont téléchargés (${fetched}) :`, fetched <= 5);
calls = [];
await githubSync();
ok('4. rien de neuf : aucun commit:', !calls.some((c) => c.startsWith('POST /git/commits')));

// Skills perso : un SKILL.md chacun, mémoire dans memories.json, modifiables à la main sur GitHub.
const raw = (path) => { const t = trees[commits[refs.main].tree]; return t[path] && blobs[t[path]]; };
const handCommit = (changes) => {
  const tree = { ...trees[commits[refs.main].tree] };
  for (const [p, text] of Object.entries(changes)) { if (text === null) delete tree[p]; else { blobs[sha(text)] = text; tree[p] = sha(text); } }
  refs.main = put(commits, { tree: put(trees, tree), parent: refs.main });
};
// Ancien format : skills et mémoire dans state.json (dépôt écrit par une version précédente).
const old = JSON.parse(raw('state.json'));
handCommit({ 'state.json': JSON.stringify({ ...old, customSkills: [{ id: 'cr', name: 'CR', description: 'Compte rendu', prompt: 'Fais le CR.' }], memories: [{ id: 'm', text: 'Équipe Orion' }], stamps: { ...old.stamps, customSkills: 50, memories: 50 } }) });
await githubSync();
ok('8. ancien format lu, réécrit en SKILL.md + memories.json:', A.store.customSkills?.[0]?.prompt === 'Fais le CR.' && /^---\nname: "CR"\ndescription: "Compte rendu"\n---\n\nFais le CR\.\n$/.test(raw('skills/cr/SKILL.md') || '') && file('memories.json')?.[0]?.text === 'Équipe Orion' && !file('state.json').customSkills && JSON.stringify(file('state.json').skillOrder) === '["cr"]');
A.store.customSkills.push({ id: 'zeta', name: 'Zeta', prompt: 'Z.', context: 'none' }, { id: 'a b', name: 'Espace', prompt: 'E.' });
await githubSync();
globalThis.chrome = B; await githubSync();
ok('   second appareil : skills dans l\'ordre, contexte et identifiant conservés:', JSON.stringify(B.store.customSkills.map((s) => s.id)) === '["cr","zeta","a b"]' && B.store.customSkills[1].context === 'none');
handCommit({ 'skills/cr/SKILL.md': '---\nname: CR\ndescription: Compte rendu\n---\n\nFais le CR en français.\n', 'skills/zeta/SKILL.md': null });
await githubSync();
ok('   modifié et supprimé à la main sur GitHub : repris:', B.store.customSkills.find((s) => s.id === 'cr')?.prompt === 'Fais le CR en français.' && !B.store.customSkills.some((s) => s.id === 'zeta'));
{ const { getCustomSkills, saveCustomSkills } = await import('../../lib/storage.js'); await getCustomSkills(); await saveCustomSkills([]); } // comme les réglages : le retrait laisse sa trace
await githubSync();
globalThis.chrome = A; await githubSync();
ok('   dernier skill supprimé : propagé:', A.store.customSkills.length === 0 && !Object.keys(trees[commits[refs.main].tree]).some((p) => p.startsWith('skills/')));

// Options décochées : conversations allégées et 1 to 1 laissé en place, rien de plus.
A.store.settings.sync.github = { ...A.store.settings.sync.github, full: false, private: false, voices: false, secrets: false, chatDays: 0 };
A.store.conversations = A.store.conversations.map((c, i) => (i ? c : { ...c, updatedAt: 30 }));
await githubSync();
ok('5. option décochée : conversation modifiée envoyée allégée:', !file('conversations/c_1.json').messages[0].api);

// Conflit : un autre appareil a poussé entre la lecture et l'écriture → nouvel essai.
const realFetch = globalThis.fetch;
let raced = false;
globalThis.fetch = async (url, opts = {}) => {
  if (!raced && opts.method === 'PATCH') { raced = true; refs.main = put(commits, { tree: commits[refs.main].tree, parent: refs.main }); }
  return realFetch(url, opts);
};
A.store.conversations = A.store.conversations.map((c, i) => (i ? c : { ...c, updatedAt: 40 }));
st = await githubSync();
ok('6. avance concurrente : synchronisation rejouée et réussie:', raced && st.commit === refs.main);
globalThis.fetch = realFetch;

// Profil déjà synchronisé avec un autre dépôt, réglages modifiés à l'instant : le dépôt l'emporte quand même.
const C = device({ settings: { userName: 'Profil C', ...github({ voices: false, private: false, full: false, secrets: false }) },
  syncStamps: { settings: Date.now() + 60_000 }, githubSyncStatus: { lastSync: 1, repo: 'me/ancien', branch: 'main' } });
globalThis.chrome = C;
st = await githubSync();
ok('9. nouveau dépôt pour ce profil : réglages du dépôt récupérés:', C.store.settings.userName === 'Erwan' && st.settingsReceived === true && C.store.settings.sync.github.token === 'ghp_secret');
C.store.settings = { ...C.store.settings, userName: 'Profil C' };
C.store.syncStamps = { ...C.store.syncStamps, settings: Date.now() + 120_000 };
st = await githubSync();
ok('   même dépôt ensuite : la modification la plus récente gagne:', file('state.json').settings.userName === 'Profil C' && st.settingsReceived === false);
globalThis.chrome = A;

// Applications locales : dossier apps/ du dépôt ↔ dossier des apps de chaque ordinateur, par le vrai hôte natif.
{
  const { spawn } = await import('node:child_process');
  const fs = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const HOST = new URL('../../native/mia-host.mjs', import.meta.url).pathname;
  // Port de messagerie native : un hôte lancé par connexion (HOME propre à l'appareil), comme Chrome.
  const nativePort = (home) => () => {
    const listeners = [];
    return {
      onMessage: { addListener: (f) => listeners.push(f) }, onDisconnect: { addListener: () => {} }, disconnect: () => {},
      postMessage(msg) {
        const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, HOME: home, USERPROFILE: home } });
        let buf = Buffer.alloc(0);
        p.stdout.on('data', (d) => {
          buf = Buffer.concat([buf, d]);
          while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
            const m = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString());
            buf = buf.subarray(4 + buf.readUInt32LE(0));
            if (m.appsResult) p.stdin.end();
            for (const f of listeners) f(m);
          }
        });
        const body = Buffer.from(JSON.stringify(msg)); const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
        p.stdin.write(Buffer.concat([head, body]));
      },
    };
  };
  const root = fs.mkdtempSync(join(tmpdir(), 'mia-appsync-'));
  const homeD = join(root, 'd'), homeE = join(root, 'e');
  const write = (path, text) => { fs.mkdirSync(join(path, '..'), { recursive: true }); fs.writeFileSync(path, text); };
  // D : réglages et dossier à l'ancien format (apps/ d'une copie git du dépôt de sauvegarde).
  const old = join(homeD, 'workspace/projects/personal/mia-data/apps');
  write(join(old, 'suivi/app.json'), '{"name":"Suivi","static":true,"url":"http://localhost:4801"}');
  write(join(old, 'suivi/index.html'), '<h1>Suivi</h1>');
  write(join(old, 'suivi/data/donnees.json'), '[1,2]');
  write(join(old, 'suivi/.DS_Store'), 'x');
  write(join(old, 'suivi/gros.bin'), 'x'.repeat(800_000));
  write(join(old, 'ancienne/app.json'), '{"name":"Ancienne","static":true,"url":"http://localhost:4802"}');
  write(join(old, 'ancienne/index.html'), 'ancienne');
  const appsOn = (dir) => ({ experimental: { apps: true }, apps: { dir, approved: { suivi: 'h1' } } });
  const D = device({ settings: { ...github({ voices: false, private: false, full: false, secrets: false }), ...appsOn('~/workspace/projects/personal/mia-data/apps') } });
  const E = device({ settings: { ...github({ voices: false, private: false, full: false, secrets: false }), ...appsOn('~/.mia/applications'), apps: { dir: '~/.mia/applications', approved: {} } } });
  D.runtime = { connectNative: nativePort(homeD) }; E.runtime = { connectNative: nativePort(homeE) };
  for (const k of Object.keys(refs)) delete refs[k]; // dépôt neuf
  const appsTree = () => Object.keys(trees[commits[refs.main].tree]).filter((p) => p.startsWith('apps/')).sort().join();
  const dirD = join(homeD, '.mia/applications/me-mia-data'), dirE = join(homeE, '.mia/applications/me-mia-data');
  const read = (path) => { try { return fs.readFileSync(path, 'utf8'); } catch { return null; } };

  globalThis.chrome = D;
  st = await githubSync();
  ok('10. apps : ancien dossier recopié dans ~/.mia/applications/<dépôt> (laissé en place) :', read(join(dirD, 'suivi/index.html')) === '<h1>Suivi</h1>' && !!read(join(old, 'suivi/index.html')));
  ok('    envoyées dans apps/ (ni fichier caché ni fichier trop gros) :', appsTree() === 'apps/ancienne/app.json,apps/ancienne/index.html,apps/suivi/app.json,apps/suivi/data/donnees.json,apps/suivi/index.html');
  ok('    état : 2 applications :', st.apps === 2 && st.appsError === '');

  globalThis.chrome = E;
  await githubSync();
  ok('11. second ordinateur : apps reçues, à autoriser ici (autorisation ni envoyée ni reçue) :', read(join(dirE, 'suivi/data/donnees.json')) === '[1,2]' && read(join(dirE, 'ancienne/app.json'))?.includes('Ancienne') && !E.store.settings.apps.approved.suivi && D.store.settings.apps.approved.suivi === 'h1' && !file('state.json').settings.apps?.approved?.suivi);
  write(join(dirE, 'suivi/index.html'), '<h1>Suivi v2</h1>');
  fs.rmSync(join(dirE, 'suivi/data/donnees.json'));
  write(join(dirE, 'nouvelle/app.json'), '{"name":"Nouvelle","static":true,"url":"http://localhost:4803"}');
  await githubSync();

  globalThis.chrome = D;
  write(join(dirD, 'ancienne/index.html'), 'ancienne retouchée sur D');
  write(join(dirD, 'suivi/.cache/x.json'), '{}');
  await githubSync();
  ok('12. retouche, suppression et nouvelle app reçues :', read(join(dirD, 'suivi/index.html')) === '<h1>Suivi v2</h1>' && read(join(dirD, 'suivi/data/donnees.json')) === null && !fs.existsSync(join(dirD, 'suivi/data')) && !!read(join(dirD, 'nouvelle/app.json')));
  ok('    retouche locale envoyée dans le même échange :', rawFile('apps/ancienne/index.html') === 'ancienne retouchée sur D');
  ok('    dossier caché ni envoyé ni effacé ; non recopié par la migration :', !appsTree().includes('.cache') && read(join(dirD, 'suivi/.cache/x.json')) === '{}' && read(join(dirD, 'suivi/.DS_Store')) === null);
  fs.rmSync(join(dirD, 'ancienne'), { recursive: true });
  st = await githubSync();
  ok('13. app disparue d’un ordinateur : gardée au dépôt, question posée :', st.appsMissing?.join() === 'ancienne' && appsTree().includes('apps/ancienne/index.html') && st.apps === 2);
  calls = [];
  st = await githubSync();
  ok('    sans réponse : toujours gardée, aucun commit :', st.appsMissing?.join() === 'ancienne' && !calls.some((c) => c.startsWith('POST /git/commits')));
  globalThis.chrome = E;
  await githubSync();
  ok('    l’autre ordinateur la garde :', fs.existsSync(join(dirE, 'ancienne')));
  const { chooseApp } = await import('../../lib/apps.js');
  globalThis.chrome = D;
  await chooseApp('ancienne', 'restore');
  st = await githubSync();
  ok('    « Remettre ici » : fichiers repris, plus de question :', read(join(dirD, 'ancienne/index.html')) === 'ancienne retouchée sur D' && !st.appsMissing && !D.store.appsGone);
  fs.rmSync(dirD, { recursive: true });
  st = await githubSync();
  ok('    dossier entier vidé : aucune app supprimée du dépôt :', st.appsMissing?.join() === 'ancienne,nouvelle,suivi' && appsTree().includes('suivi') && appsTree().includes('nouvelle'));
  for (const id of ['suivi', 'nouvelle']) await chooseApp(id, 'restore');
  await chooseApp('ancienne', 'remove');
  await githubSync();
  ok('    réponses différentes par app :', !!read(join(dirD, 'suivi/index.html')) && !!read(join(dirD, 'nouvelle/app.json')) && !fs.existsSync(join(dirD, 'ancienne')));
  globalThis.chrome = E;
  await githubSync();
  ok('    « Supprimer partout » : retirée du dépôt puis de l’autre :', !appsTree().includes('ancienne') && !fs.existsSync(join(dirE, 'ancienne')));
  calls = [];
  await githubSync();
  ok('    rien de neuf : aucun commit :', !calls.some((c) => c.startsWith('POST /git/commits')));

  // Cache HTTP du navigateur (GitHub : max-age=60) : la tête relue juste après un commit ne doit pas être périmée.
  const direct = globalThis.fetch;
  const httpCache = new Map();
  globalThis.fetch = async (url, opts = {}) => {
    if ((opts.method || 'GET') !== 'GET' || opts.cache === 'no-store') return direct(url, opts);
    if (!httpCache.has(url)) { const r = await direct(url, opts); const body = await r.json(); httpCache.set(url, { ...r, json: async () => structuredClone(body) }); }
    return httpCache.get(url);
  };
  await githubSync();
  write(join(dirE, 'suivi/index.html'), '<h1>Suivi v3</h1>');
  await githubSync();
  await githubSync().catch(() => {});
  ok('    app retouchée puis deux synchronisations de suite : la retouche reste :', read(join(dirE, 'suivi/index.html')) === '<h1>Suivi v3</h1>' && rawFile('apps/suivi/index.html') === '<h1>Suivi v3</h1>');
  globalThis.fetch = direct;

  const { planAppsSync, appsDir } = await import('../../lib/apps.js');
  ok('    dossier automatique propre au dépôt, choix manuel respecté :', appsDir({ sync: { github: { repo: 'https://github.com/moi/perso.git' } } }) === '~/.mia/applications/moi-perso' && appsDir({}) === '~/.mia/applications/local' && appsDir({ apps: { dir: '/x' } }) === '/x');
  const plan = planAppsSync({ 'a/x': 'L', 'a/w': 'W' }, { 'a/x': 'R', 'a/y': 'R2', 'a/z': 'Z' }, { 'a/x': 'B', 'a/y': 'B2', 'a/z': 'Z', 'a/w': 'W' });
  ok('    conflits : modifié des deux côtés → l’ordinateur l’emporte ; supprimé ici mais modifié ailleurs → repris :', plan.push.join() === 'a/x' && plan.pull.join() === 'a/y' && plan.removeRemote.join() === 'a/z' && plan.removeLocal.join() === 'a/w');

  E.runtime = { connectNative: () => { throw new Error('hôte absent'); } };
  E.store.conversations = [{ id: 'cx', updatedAt: 99, messages: [] }];
  st = await githubSync();
  ok('14. hôte natif absent : le reste est synchronisé, apps du dépôt intactes :', !!file('conversations/cx.json') && /hôte absent/.test(st.appsError) && appsTree().includes('apps/suivi/index.html'));
  fs.rmSync(root, { recursive: true, force: true });
  globalThis.chrome = A;
}

// Dépôt public refusé.
globalThis.fetch = async (url, opts) => url.endsWith('/mia-data') ? reply(200, { private: false }) : realFetch(url, opts);
const err = await githubSync().then(() => '', (e) => e.message);
ok('7. dépôt public refusé:', /public/.test(err));
