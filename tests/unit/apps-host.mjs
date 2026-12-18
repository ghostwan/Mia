// Hôte natif : applications locales (liste, lancement autorisé par l'empreinte de app.json, arrêt), avec un
// vrai petit serveur Node lancé détaché. HOME temporaire : pid et journaux dans <HOME>/.mia/apps.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, '../../native/mia-host.mjs');
const root = mkdtempSync(join(tmpdir(), 'mia-apps-'));
const home = join(root, 'home'); mkdirSync(home);
const apps = join(root, 'apps');

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const port = await freePort();
const crashPort = await freePort(); // port à part : un autre test lancé en parallèle peut occuper port + 1
const app = (id, json, files = {}) => {
  mkdirSync(join(apps, id), { recursive: true });
  writeFileSync(join(apps, id, 'app.json'), typeof json === 'string' ? json : JSON.stringify(json));
  for (const [f, t] of Object.entries(files)) writeFileSync(join(apps, id, f), t);
};
app('demo', { name: 'Démo', start: ['node', 'server.mjs'], url: `http://localhost:${port}` }, {
  'server.mjs': `import { createServer } from 'node:http'; createServer((q, r) => r.end('ok')).listen(${port}, '127.0.0.1');`,
});
app('crash', { name: 'Plante', start: ['node', 'crash.mjs'], url: `http://localhost:${crashPort}` }, { 'crash.mjs': "console.error('BOOM au démarrage'); process.exit(3);" });
app('distant', { name: 'Distant', start: ['node', 'x.mjs'], url: 'https://exemple.test' });
app('casse', '{ pas du json');
mkdirSync(join(apps, 'sans-app-json'));
const sha = (id) => createHash('sha256').update(readFileSync(join(apps, id, 'app.json'))).digest('hex');

function call(req) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home } });
    let buf = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { p.stdin.end(); resolve(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString()).appsResult); }
    });
    p.on('error', reject);
    const body = Buffer.from(JSON.stringify({ apps: req }));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
}
const up = async () => { try { await fetch(`http://localhost:${port}`); return true; } catch { return false; } };

let r = await call({ op: 'list', dir: 'relatif' });
assert.ok(!r.ok && /absolu/.test(r.error), 'dossier relatif refusé');
r = await call({ op: 'list', dir: apps });
assert.ok(r.ok, r.error);
const byId = Object.fromEntries(r.apps.map((a) => [a.id, a]));
assert.deepStrictEqual(Object.keys(byId), ['casse', 'crash', 'demo', 'distant'], 'seuls les dossiers avec app.json');
assert.strictEqual(byId.demo.name, 'Démo');
assert.deepStrictEqual(byId.demo.start, ['node', 'server.mjs'], 'commande montrée pour l’autorisation');
assert.strictEqual(byId.demo.hash, sha('demo'));
assert.ok(!byId.demo.running && !byId.demo.problem && !('dir' in byId.demo));
assert.ok(/localhost/.test(byId.distant.problem), 'adresse non locale signalée');
assert.ok(/JSON/.test(byId.casse.problem), 'app.json illisible signalé');

r = await call({ op: 'start', dir: apps, id: 'demo' });
assert.ok(!r.ok && /autoris/.test(r.error), 'lancement refusé sans autorisation');
r = await call({ op: 'start', dir: apps, id: 'demo', hash: 'a'.repeat(64) });
assert.ok(!r.ok && /autoris/.test(r.error), 'lancement refusé si app.json a changé');
r = await call({ op: 'start', dir: apps, id: '../demo', hash: sha('demo') });
assert.ok(!r.ok && /invalide/.test(r.error), 'pas de sortie du dossier des apps');
r = await call({ op: 'start', dir: apps, id: 'distant', hash: sha('distant') });
assert.ok(!r.ok && /localhost/.test(r.error), 'app à adresse non locale jamais lancée');

r = await call({ op: 'start', dir: apps, id: 'demo', hash: sha('demo') });
assert.ok(r.ok, r.error);
assert.ok(r.started && r.url === `http://localhost:${port}`, 'lancée');
assert.ok(await up(), 'le serveur répond (et survit à l’hôte)');
assert.ok(existsSync(join(home, '.mia/apps/demo.pid')), 'pid gardé');
r = await call({ op: 'list', dir: apps });
const demo = r.apps.find((a) => a.id === 'demo');
assert.ok(demo.running && demo.managed, 'en marche, lancée par Mia');
r = await call({ op: 'start', dir: apps, id: 'demo', hash: sha('demo') });
assert.ok(r.ok && !r.started, 'déjà en marche : pas relancée');

r = await call({ op: 'stop', dir: apps, id: 'demo' });
assert.ok(r.ok && r.stopped, r.error);
assert.ok(!(await up()), 'arrêtée');
assert.ok(!existsSync(join(home, '.mia/apps/demo.pid')), 'pid retiré');
r = await call({ op: 'stop', dir: apps, id: 'demo' });
assert.ok(r.ok && !r.stopped, 'arrêter une app arrêtée : sans effet');

r = await call({ op: 'start', dir: apps, id: 'crash', hash: sha('crash') });
assert.ok(!r.ok && /arrêté aussitôt/.test(r.error) && /BOOM/.test(r.error), `plantage au démarrage expliqué avec la fin du journal : ${JSON.stringify(r)}`);

// Serveur lancé à la main (pas par Mia) : Mia refuse de l'arrêter.
const manual = spawn(process.execPath, [join(apps, 'demo/server.mjs')], { stdio: 'ignore' });
for (let i = 0; i < 40 && !(await up()); i++) await new Promise((ok) => setTimeout(ok, 100));
r = await call({ op: 'stop', dir: apps, id: 'demo' });
assert.ok(!r.ok && /pas été lancé par Mia/.test(r.error), 'serveur lancé à la main laissé tranquille');
manual.kill();

// App générée par Mia (create_app / update_app) : fichiers écrits par l'hôte, app.json écrit par Mia, port
// attribué, servie par le serveur statique de Mia (aucune commande de l'app).
const index = '<!doctype html><title>Suivi</title><h1>Suivi équipe</h1><script src="app.js"></script>';
r = await call({ op: 'write', create: true, dir: apps, id: 'suivi', name: 'Suivi', description: 'Suivi de l’équipe', files: [{ path: 'index.html', content: index }, { path: 'js/app.js', content: 'console.log(1)' }] });
assert.ok(r.ok, r.error);
const gen = r.app;
assert.ok(gen.static && gen.generated && /^http:\/\/localhost:4[89]\d\d$/.test(gen.url) && gen.hash === sha('suivi'), JSON.stringify(gen));
assert.deepStrictEqual(JSON.parse(readFileSync(join(apps, 'suivi/app.json'), 'utf8')).static, true);
r = await call({ op: 'write', create: true, dir: apps, id: 'suivi', files: [{ path: 'index.html', content: 'x' }] });
assert.ok(!r.ok && /existe déjà/.test(r.error), 'pas d’écrasement à la création');
for (const bad of ['../x.html', '/etc/x', 'a/../../x', 'app.json', '.']) {
  r = await call({ op: 'write', dir: apps, id: 'suivi', files: [{ path: bad, content: 'x' }] });
  assert.ok(!r.ok && /refusé/.test(r.error), `chemin refusé : ${bad}`);
}
r = await call({ op: 'write', create: true, dir: apps, id: 'vide', files: [{ path: 'style.css', content: 'x' }] });
assert.ok(!r.ok && /index\.html/.test(r.error), 'app sans serveur : index.html exigé');
r = await call({ op: 'start', dir: apps, id: 'suivi', hash: gen.hash });
assert.ok(r.ok && r.started, r.error);
const page = await (await fetch(gen.url)).text();
assert.ok(page.includes('Suivi équipe'), 'servie par Mia');
assert.strictEqual((await fetch(`${gen.url}/app.json`)).status, 404, 'app.json jamais servi');
assert.strictEqual((await fetch(`${gen.url}/%2e%2e/demo/server.mjs`)).status >= 400, true, 'pas de sortie du dossier');
// Retouche : fichier remplacé, autre retiré ; serveur arrêté (relancé à la prochaine ouverture).
r = await call({ op: 'write', dir: apps, id: 'suivi', files: [{ path: 'index.html', content: index.replace('Suivi équipe', 'Suivi v2') }], remove: ['js/app.js'], description: 'v2' });
assert.ok(r.ok && r.app.url === gen.url && r.app.description === 'v2' && r.app.static, r.error);
assert.ok(!existsSync(join(apps, 'suivi/js/app.js')), 'fichier retiré');
r = await call({ op: 'read', dir: apps, id: 'suivi' });
assert.ok(r.ok && r.files.some((f) => f.path === 'index.html' && f.content.includes('Suivi v2')) && !r.files.some((f) => f.path === 'app.json' && f.content === null), JSON.stringify(r));
r = await call({ op: 'start', dir: apps, id: 'suivi', hash: sha('suivi') });
assert.ok(r.ok && r.started && (await (await fetch(gen.url)).text()).includes('Suivi v2'), 'relancée avec la retouche');
await call({ op: 'stop', dir: apps, id: 'suivi' });
r = await call({ op: 'write', create: true, dir: apps, id: 'suivi2', files: [{ path: 'index.html', content: 'x' }] });
assert.ok(r.ok && r.app.url !== gen.url, 'chaque app a son port');

// Synchronisation : écriture limitée au dossier de chaque app (app.json compris).
for (const path of ['../evil/x', 'demo/../../x', 'demo/.git/config', 'demo', '/etc/x']) {
  r = await call({ op: 'put', dir: apps, files: [{ path, base64: 'eA==' }] });
  assert.ok(!r.ok && /refusé/.test(r.error), `chemin ${path} refusé`);
}
r = await call({ op: 'put', dir: apps, files: [{ path: 'suivi2/app.json', base64: Buffer.from('{}').toString('base64') }] });
assert.ok(r.ok && readFileSync(join(apps, 'suivi2/app.json'), 'utf8') === '{}', 'app.json reçu écrit');

console.log('apps-host: ok');
