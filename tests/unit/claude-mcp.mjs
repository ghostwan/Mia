// Serveurs MCP de Claude Code : analyse de « claude mcp list », règles de coupure pour Mia, et lecture par
// l'hôte natif (faux « claude » désigné par MIA_CLAUDE_PATH).
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
const { parseClaudeMcpList, claudeSessionOptions, claudeMcpRule } = await import('../../lib/acp.js');

const SAMPLE = `Checking MCP server health…

claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ✔ Connected
claude.ai Atlassian MCP: https://mcp.atlassian.com/v2/mcp - ! Needs authentication
playwright: npx @playwright/mcp@latest - ✗ Failed to connect
mia: http://127.0.0.1:1234/mcp/x - ✔ Connected
`;

const rows = parseClaudeMcpList(SAMPLE);
assert.deepStrictEqual(rows.map((r) => [r.name, r.status, r.source]), [
  ['claude.ai Gmail', 'connected', 'claude.ai'],
  ['claude.ai Atlassian MCP', 'needs-auth', 'claude.ai'],
  ['playwright', 'failed', ''],
]);
assert.strictEqual(rows[2].error, 'Failed to connect');

assert.strictEqual(claudeMcpRule('claude.ai Gmail'), 'mcp__claude_ai_Gmail');
assert.strictEqual(claudeMcpRule('mia'), '');
const opts = claudeSessionOptions({ shellWrite: true, mcpOff: ['claude.ai Atlassian MCP', 'playwright'] });
assert.deepStrictEqual(opts.disallowedTools, ['mcp__claude_ai_Atlassian_MCP', 'mcp__playwright']);
assert.deepStrictEqual(opts.allowedTools, ['mcp__mia']);
assert.strictEqual(claudeSessionOptions({ shellWrite: true }).disallowedTools, undefined);
assert.ok(claudeSessionOptions({ mcpOff: ['x'] }).disallowedTools.includes('Bash'));

// Hôte natif : { claudeMcp } → { claudeMcpResult: { ok, text } }, sans lancer d'agent.
if (process.platform !== 'win32') {
  const HOST = join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'mia-claude-mcp-'));
  const fake = join(dir, 'claude');
  writeFileSync(fake, `#!/bin/sh\n[ "$1 $2" = "mcp list" ] || exit 3\nprintf '%s' ${JSON.stringify(SAMPLE).replace(/\n/g, '\\n')} | sed 's/\\\\n/\\n/g'\n`);
  chmodSync(fake, 0o755);
  const result = await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, MIA_CLAUDE_PATH: fake } });
    let buf = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const msg = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString());
        buf = buf.subarray(4 + buf.readUInt32LE(0));
        if (msg.claudeMcpResult) { p.stdin.end(); resolve(msg.claudeMcpResult); }
      }
    });
    p.on('error', reject);
    const body = Buffer.from(JSON.stringify({ claudeMcp: { workdir: '' } }));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
  assert.ok(result.ok, result.error);
  assert.strictEqual(parseClaudeMcpList(result.text).length, 3);
}
console.log('claude-mcp : OK');
