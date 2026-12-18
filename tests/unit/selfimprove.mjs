// Auto-amélioration (expérimental, mode développement) : conditions, options de l'agent, consigne du prompt,
// et hôte natif (détection du dépôt de Mia, --add-dir passé à la CLI Copilot).
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
const { selfImproveDir, selfImproveOptions, selfImprovePrompt } = await import('../../lib/selfimprove.js');
const { claudeSessionOptions } = await import('../../lib/acp.js');
const { buildSystemPrompt } = await import('../../lib/prompt.js');
const { DEFAULT_SETTINGS } = await import('../../lib/storage.js');

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '../..');
const HOST = join(REPO, 'native/mia-host.mjs');

// Désactivé par défaut ; ne s'applique qu'en mode développement, avec la CLI et un dossier.
assert.strictEqual(DEFAULT_SETTINGS.experimental.selfImprove, false);
assert.strictEqual(DEFAULT_SETTINGS.selfImprove.dir, '');
const on = { provider: 'copilot-cli', experimental: { selfImprove: true }, selfImprove: { dir: '/src/mia' } };
assert.strictEqual(selfImproveDir(on, true), '/src/mia');
assert.strictEqual(selfImproveDir(on, false), '', 'version publiée : jamais');
assert.strictEqual(selfImproveDir({ ...on, provider: 'anthropic' }, true), '', 'API sans fichiers : rien');
assert.strictEqual(selfImproveDir({ ...on, experimental: {} }, true), '', 'case décochée (anciens réglages)');
assert.strictEqual(selfImproveDir({ ...on, selfImprove: undefined }, true), '', 'réglages sans le champ');
assert.deepStrictEqual(selfImproveOptions(on, true), { addDirs: ['/src/mia'], shellWrite: true });
assert.deepStrictEqual(selfImproveOptions(on, false), {});

// Consigne : dépôt, CLAUDE.md, rechargement.
const p = selfImprovePrompt('/src/mia');
assert.ok(p.includes('/src/mia/CLAUDE.md') && p.includes('reload_extension') && /corrige ça sur Mia/.test(p));
assert.strictEqual(selfImprovePrompt(''), '');
const system = await buildSystemPrompt({ ...DEFAULT_SETTINGS, memoryEnabled: false }, { selfImprove: p });
assert.ok(system.endsWith(p), 'consigne ajoutée au prompt');
assert.ok(!(await buildSystemPrompt({ ...DEFAULT_SETTINGS, memoryEnabled: false })).includes('Amélioration de Mia'));

// Claude Code : dossier supplémentaire par les options de session.
assert.deepStrictEqual(claudeSessionOptions({ addDirs: ['/src/mia'] }).additionalDirectories, ['/src/mia']);
assert.strictEqual(claudeSessionOptions({}).additionalDirectories, undefined);

// Hôte natif : une trame en entrée, première réponse portant la clé voulue.
function host(msg, key, args = [], env = {}) {
  return new Promise((ok, ko) => {
    const p = spawn(process.execPath, [HOST, ...args], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } });
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => { p.kill(); ko(new Error(`pas de réponse ${key}`)); }, 15000);
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const m = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString());
        buf = buf.subarray(4 + buf.readUInt32LE(0));
        if (m[key]) { clearTimeout(timer); p.stdin.end(); p.kill(); ok(m[key]); return; }
      }
    });
    const body = Buffer.from(JSON.stringify(msg));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
}

// Sans dossier : celui d'où l'hôte est lancé (native/ de ce dépôt).
const found = await host({ selfDir: {} }, 'selfDirResult');
assert.strictEqual(found.ok, true, found.error);
assert.strictEqual(found.dir, REPO);
assert.strictEqual(found.version, JSON.parse(readFileSync(join(REPO, 'manifest.json'), 'utf8')).version);
assert.strictEqual(found.git, existsSync(join(REPO, '.git')));
const given = await host({ selfDir: { dir: REPO } }, 'selfDirResult');
assert.strictEqual(given.dir, REPO);
const other = mkdtempSync(join(tmpdir(), 'mia-self-'));
const wrong = await host({ selfDir: { dir: other } }, 'selfDirResult');
assert.strictEqual(wrong.ok, false);
assert.match(wrong.error, /pas une copie du dépôt de Mia/);
const lite = await host({ selfDir: { dir: join(REPO, 'mia-lite') } }, 'selfDirResult');
assert.strictEqual(lite.ok, false, 'Mia Lite n\'est pas Mia');

// --add-dir : dossiers existants seulement (la fausse CLI note ses arguments puis s'arrête).
if (process.platform !== 'win32') {
  const argsFile = join(other, 'args.json');
  const fake = join(other, 'copilot.mjs');
  writeFileSync(fake, `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\n`.replace("require('node:fs')", "(await import('node:fs'))"), { mode: 0o755 });
  const res = await host({ start: { engine: 'copilot', shellWrite: true, addDirs: [REPO, join(other, 'absent'), 'relatif'] } }, 'fatal', ['--copilot', fake]).catch(() => null);
  for (let i = 0; i < 50 && !existsSync(argsFile); i++) await new Promise((r) => setTimeout(r, 100));
  const args = JSON.parse(readFileSync(argsFile, 'utf8'));
  assert.deepStrictEqual(args.filter((a) => a.startsWith('--add-dir')), [`--add-dir=${REPO}`], JSON.stringify(res));
  assert.ok(!args.includes('--deny-tool=write'));
}

console.log('selfimprove ok');
