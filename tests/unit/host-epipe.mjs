// Hôte natif : connexion coupée pendant qu'il écrit (panneau fermé, Mia rechargée), comme sous launchd où
// stdin et stdout sont un même socket. L'hôte doit s'arrêter proprement (code 0), sans trace EPIPE.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs');
const sock = join(mkdtempSync(join(tmpdir(), 'mia-epipe-')), 's');
const frame = (m) => { const b = Buffer.from(JSON.stringify(m)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };

const result = await new Promise((resolve) => {
  const srv = createServer((c) => {
    const host = spawn(process.execPath, [HOST], { stdio: [c, c, 'pipe'] });
    let err = '';
    host.stderr.on('data', (d) => { err += d; });
    c.destroy();
    host.on('exit', (code) => { srv.close(); resolve({ code, err }); });
  });
  srv.listen(sock, () => {
    const relay = connect(sock);
    relay.on('error', () => {});
    relay.on('connect', () => { relay.write(frame({ listSessions: true })); setTimeout(() => relay.destroy(), 50); });
  });
});
assert.ok(!/EPIPE/.test(result.err), `trace EPIPE : ${result.err}`);
assert.strictEqual(result.code, 0);
console.log('connexion coupée : arrêt propre', true);
