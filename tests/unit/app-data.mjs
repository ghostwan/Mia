// Serveur de Mia pour les apps générées : données de l'app en data/*.json (PUT / DELETE), acceptées seulement de
// l'app elle-même ; fichiers écrits dans son dossier, donc synchronisés avec le dépôt comme le reste.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs');
const dir = mkdtempSync(join(tmpdir(), 'mia-app-data-'));
writeFileSync(join(dir, 'app.json'), '{"name":"Démo"}');
writeFileSync(join(dir, 'index.html'), '<h1>ok</h1>');
const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
const srv = spawn(process.execPath, [HOST, '--serve-static', dir, '--port', String(port)], { stdio: 'ignore' });
process.on('exit', () => srv.kill());

// Requête brute : fetch ne laisse pas fixer Host ni Origin.
const own = `http://localhost:${port}`;
const send = (method, path, { body, type = 'application/json', origin = own, host = `localhost:${port}` } = {}) => new Promise((ok, ko) => {
  const headers = { host };
  if (origin) headers.origin = origin;
  if (body != null) { headers['content-type'] = type; headers['content-length'] = Buffer.byteLength(body); }
  const r = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
    let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => ok({ status: res.statusCode, text: t }));
  });
  r.on('error', ko); if (body != null) r.write(body); r.end();
});
for (let i = 0; i < 50; i++) { try { if ((await send('GET', '/')).status === 200) break; } catch { /* pas encore prêt */ } await new Promise((r) => setTimeout(r, 100)); }

assert.strictEqual((await send('GET', '/data/notes.json')).status, 404);
console.log('✓ donnée absente : 404 (valeur par défaut côté app)');

assert.strictEqual((await send('PUT', '/data/notes.json', { body: '{"a":1}' })).status, 200);
assert.strictEqual((await send('PUT', '/data/equipe/membres.json', { body: '[1,2]', origin: `http://127.0.0.1:${port}`, host: `127.0.0.1:${port}` })).status, 200);
assert.deepStrictEqual(JSON.parse(readFileSync(join(dir, 'data/notes.json'), 'utf8')), { a: 1 });
assert.strictEqual((await send('GET', '/data/equipe/membres.json')).text, '[1,2]');
assert.deepStrictEqual(readdirSync(join(dir, 'data')).sort(), ['equipe', 'notes.json']);
console.log('✓ PUT écrit data/notes.json et un sous-dossier, relu par GET, sans fichier temporaire laissé');

const refused = [
  ['autre origine', 'PUT', '/data/x.json', { body: '{}', origin: 'https://pirate.exemple' }, 403],
  ['sans origine', 'PUT', '/data/x.json', { body: '{}', origin: '' }, 403],
  ['autre port', 'PUT', '/data/x.json', { body: '{}', origin: `http://localhost:${port + 1}` }, 403],
  ['autre hôte (rebinding DNS)', 'PUT', '/data/x.json', { body: '{}', host: `pirate.exemple:${port}` }, 403],
  ['hors de data/', 'PUT', '/index.html', { body: '{}' }, 400],
  ['app.json', 'PUT', '/app.json', { body: '{}' }, 400],
  ['remontée de dossier', 'PUT', '/data/../app.json', { body: '{}' }, 400],
  ['fichier caché', 'PUT', '/data/.cache.json', { body: '{}' }, 400],
  ['pas du JSON', 'PUT', '/data/x.json', { body: 'pas du json' }, 400],
  ['type de contenu', 'PUT', '/data/x.json', { body: '{}', type: 'text/plain' }, 415],
  ['trop gros', 'PUT', '/data/x.json', { body: JSON.stringify('x'.repeat(600_000)) }, 413],
];
for (const [label, method, path, opts, status] of refused) {
  assert.strictEqual((await send(method, path, opts)).status, status, label);
}
assert.ok(!existsSync(join(dir, 'data/x.json')));
assert.strictEqual(JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')).name, 'Démo');
console.log('✓ refusés :', refused.map(([l]) => l).join(', '));

assert.strictEqual((await send('DELETE', '/data/notes.json', { origin: 'https://pirate.exemple' })).status, 403);
assert.ok(existsSync(join(dir, 'data/notes.json')));
assert.strictEqual((await send('DELETE', '/data/notes.json')).status, 200);
assert.ok(!existsSync(join(dir, 'data/notes.json')));
console.log('✓ DELETE retire le fichier, seulement depuis l’app');
assert.strictEqual((await send('POST', '/data/notes.json', { body: '{}' })).status, 405);
console.log('✓ autres méthodes : 405');
process.exit(0);
