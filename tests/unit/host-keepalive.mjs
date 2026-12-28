// Hôte natif : la CLI Copilot abandonne un outil muet au bout de 180 s. Pendant qu'une carte de validation attend, l'hôte
// envoie des notifications d'avancement (flux SSE) ; un outil sans carte
// (même lent) répond en JSON simple et reste soumis au délai de la CLI.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs');
const agent = join(mkdtempSync(join(tmpdir(), 'mia-alive-')), 'agent.mjs');
writeFileSync(agent, '#!/usr/bin/env node\nprocess.stdin.resume();\n', { mode: 0o755 });

const host = spawn(process.execPath, [HOST, '--copilot', agent], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, MIA_MCP_ALIVE_MS: '100' } });
const post = (m) => { const b = Buffer.from(JSON.stringify(m)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); host.stdin.write(Buffer.concat([h, b])); };
const seen = []; const waiting = [];
const next = (key) => new Promise((resolve) => {
  const i = seen.findIndex((m) => m[key]);
  if (i >= 0) resolve(seen.splice(i, 1)[0][key]); else waiting.push({ key, resolve });
});
let buf = Buffer.alloc(0);
host.stdout.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
    const n = buf.readUInt32LE(0); const m = JSON.parse(buf.subarray(4, 4 + n).toString()); buf = buf.subarray(4 + n);
    const i = waiting.findIndex((w) => m[w.key]);
    if (i >= 0) { const w = waiting.splice(i, 1)[0]; w.resolve(m[w.key]); } else seen.push(m);
  }
});

try {
  post({ start: { engine: 'copilot' } });
  const url = await next('mcpUrl');
  const call = (id, { token = true, signal } = {}) => fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'x', arguments: {}, ...(token ? { _meta: { progressToken: 7 } } : {}) } }) });

  const quick = call(1); post({ mcpResult: { id: (await next('mcpCall')).id, text: 'vite' } });
  const q = await quick;
  assert.match(q.headers.get('content-type'), /json/);
  assert.equal((await q.json()).result.content[0].text, 'vite');

  const slow = call(2); const slowId = (await next('mcpCall')).id;
  post({ mcpWait: { id: slowId, on: true } });
  const s = await slow; // les en-têtes arrivent avant la réponse
  assert.match(s.headers.get('content-type'), /event-stream/);
  // Carte validée : les avancements s'arrêtent pendant que l'outil s'exécute.
  setTimeout(() => post({ mcpWait: { id: slowId, on: false } }), 350);
  setTimeout(() => post({ mcpResult: { id: slowId, text: 'validé' } }), 1350);
  const events = (await s.text()).split('\n\n').filter(Boolean).map((e) => JSON.parse(/^data: (.*)$/m.exec(e)[1]));
  const last = events.pop();
  assert.ok(events.length >= 2 && events.length <= 7 && events.every((e, i) => e.method === 'notifications/progress' && e.params.progressToken === 7 && e.params.progress === i + 1));
  assert.equal(last.id, 2); assert.equal(last.result.content[0].text, 'validé');

  // Agent qui n'a pas demandé d'avancement : JSON simple, même après une longue attente.
  const plain = call(3, { token: false }); const plainId = (await next('mcpCall')).id; post({ mcpWait: { id: plainId, on: true } });
  setTimeout(() => post({ mcpResult: { id: plainId, text: 'ok' } }), 350);
  assert.match((await plain).headers.get('content-type'), /json/);

  // Outil lent sans carte : jamais tenu en vie.
  const stuck = call(5); const stuckId = (await next('mcpCall')).id;
  setTimeout(() => post({ mcpResult: { id: stuckId, text: 'ok' } }), 350);
  assert.match((await stuck).headers.get('content-type'), /json/);

  // Abandon pendant le flux : l'extension est prévenue, la carte se retire.
  const ctl = new AbortController(); const left = call(4, { signal: ctl.signal }); const leftId = (await next('mcpCall')).id; post({ mcpWait: { id: leftId, on: true } });
  await left; ctl.abort();
  assert.equal((await next('mcpCancel')).id, leftId);
  console.log('carte en attente : appel tenu en vie, réponse finale et abandon transmis', true);
} finally { host.stdin.end(); host.kill(); }
