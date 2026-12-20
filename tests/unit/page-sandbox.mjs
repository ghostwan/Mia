// Bêta Firefox : cadre des pages générées servi par l'hôte natif (Firefox n'a pas de page « sandbox » d'extension).
// La page est relue à chaque requête, marquée x-mia, et seuls les cadres d'une extension Firefox peuvent l'afficher.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs');
const file = join(mkdtempSync(join(tmpdir(), 'mia-sandbox-')), 'page-sandbox.html');
writeFileSync(file, '<p>v1</p>');
const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
const srv = spawn(process.execPath, [HOST, '--serve-sandbox', file, '--port', String(port)], { stdio: 'ignore' });
process.on('exit', () => srv.kill());

const url = `http://127.0.0.1:${port}/`;
let res;
for (let i = 0; i < 40 && !res; i++) { await new Promise((r) => setTimeout(r, 100)); res = await fetch(url).catch(() => null); }
assert.ok(res, 'le serveur répond');
assert.strictEqual(res.headers.get('x-mia'), 'sandbox');
assert.strictEqual(res.headers.get('content-security-policy'), 'frame-ancestors moz-extension:', 'affichable seulement dans une extension Firefox');
assert.strictEqual(await res.text(), '<p>v1</p>');
writeFileSync(file, '<p>v2</p>');
assert.strictEqual(await (await fetch(url)).text(), '<p>v2</p>', 'nouvelle version de Mia : page relue');
assert.strictEqual((await fetch(url, { method: 'POST' })).status, 405, 'lecture seule');
console.log('cadre des pages servi par l’hôte : ok');
process.exit(0);
