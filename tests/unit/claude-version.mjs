// Vérification de Claude Code : l'hôte natif donne la version de Claude Code (pas seulement celle de l'adaptateur
// ACP), et le libellé affiché est « Claude Code x.y.z (adaptateur a.b.c) ».
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.chrome = { runtime: { getManifest: () => ({ version: '0' }) } };
const { agentLabel } = await import('../../lib/acp.js');
assert.equal(agentLabel({ agentInfo: { name: 'claude-agent-acp', title: 'Claude Agent', version: '0.113.0' } }, '2.1.332', 'claude'), 'Claude Code 2.1.332 (adaptateur 0.113.0)');
assert.equal(agentLabel({ agentInfo: { title: 'Claude Agent', version: '0.113.0' } }, '', 'claude'), 'Claude Code (adaptateur 0.113.0)');
assert.equal(agentLabel({ agentInfo: { name: 'Copilot', title: 'Copilot', version: '1.0.117' } }, '', 'copilot'), 'Copilot 1.0.117');

const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'mia-claude-v-'));
const claude = join(dir, 'claude');
writeFileSync(claude, '#!/bin/sh\necho "9.9.9 (Claude Code)"\n', { mode: 0o755 });
const host = spawn(process.execPath, [join(here, '../../native/mia-host.mjs'), '--claude', claude, '--claude-acp', join(here, '../fixtures/fake-copilot.mjs')], { env: { ...process.env, FAKE_ACP_CLAUDE: '1' }, stdio: ['pipe', 'pipe', 'inherit'] });
const ready = await new Promise((resolve, reject) => {
  let buf = Buffer.alloc(0);
  const t = setTimeout(() => reject(new Error('pas de ready')), 15000);
  host.stdout.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      const m = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString()); buf = buf.subarray(4 + buf.readUInt32LE(0));
      if (m.ready || m.fatal) { clearTimeout(t); resolve(m); }
    }
  });
  const b = Buffer.from(JSON.stringify({ start: { engine: 'claude' } })); const h = Buffer.alloc(4); h.writeUInt32LE(b.length);
  host.stdin.write(Buffer.concat([h, b]));
});
host.kill();
assert.equal(ready.engineVersion, '9.9.9', JSON.stringify(ready));
console.log('claude-version : ok');
process.exit(0);
