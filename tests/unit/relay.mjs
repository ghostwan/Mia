// Relais macOS (native/mia-relay.mjs) : Chrome → relais → socket Unix → hôte lancé hors de Chrome (launchd),
// et repli sur le lancement direct de l'hôte quand le socket est absent.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, '../../native/mia-host.mjs');
const RELAY = join(here, '../../native/mia-relay.mjs');
const dir = mkdtempSync(join(tmpdir(), 'mia-relay-'));

/** Une trame vers l'hôte par le relais ; renvoie la réponse et le code de sortie du relais. */
function viaRelay(socket, message) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [RELAY, socket, HOST], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = Buffer.alloc(0);
    let reply;
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!reply && buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        reply = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString());
        p.stdin.end(); // Chrome ferme le port : tout doit s'arrêter
      }
    });
    p.on('error', reject);
    p.on('exit', (code) => resolve({ reply, code }));
    const body = Buffer.from(JSON.stringify(message));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
}

const request = { catalog: { op: 'legacy-skills', dir: join(dir, 'pas-un-clone') } };

// Comme launchd (inetdCompatibility) : un hôte par connexion, le socket en guise de stdin/stdout.
const hosts = [];
const sock = join(dir, 'host.sock');
const server = createServer((conn) => {
  const h = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'] });
  hosts.push(h);
  conn.pipe(h.stdin);
  h.stdout.pipe(conn);
});
await new Promise((r) => server.listen(sock, r));

let r = await viaRelay(sock, request);
assert.ok(r.reply?.catalogResult && !r.reply.catalogResult.ok && /n'est pas un clone git/.test(r.reply.catalogResult.error), 'réponse de l\'hôte relayée');
assert.strictEqual(r.code, 0, 'le relais se termine quand le port est fermé');
assert.strictEqual(hosts.length, 1, 'un hôte lancé par le service');
await new Promise((res) => (hosts[0].exitCode !== null ? res() : hosts[0].on('exit', res)));
r = await viaRelay(sock, request);
assert.ok(r.reply?.catalogResult, 'deuxième connexion : nouvel hôte');
assert.strictEqual(hosts.length, 2);
server.close();

// Agent launchd absent : l'hôte est lancé directement.
r = await viaRelay(join(dir, 'absent.sock'), request);
assert.ok(r.reply?.catalogResult && /n'est pas un clone git/.test(r.reply.catalogResult.error), 'repli : hôte lancé directement');
assert.strictEqual(r.code, 0);

console.log('relais : OK');
