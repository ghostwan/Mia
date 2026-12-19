// Hôte natif : lecture de l'ancien dépôt de skills, pour sa migration vers un catalogue (adresse « origin » et
// skills, rangés dans .github/skills/, skills/ ou à la racine). Aucune écriture.
import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs');
const root = mkdtempSync(join(tmpdir(), 'mia-skills-'));
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
const remote = join(root, 'remote.git');
sh(root, 'init', '-q', '--bare', remote);
const repo = join(root, 'clone');
sh(root, 'clone', '-q', remote, repo);
mkdirSync(join(repo, '.github/skills/compte-rendu'), { recursive: true });
writeFileSync(join(repo, '.github/skills/compte-rendu/SKILL.md'), '---\nname: Compte rendu\ndescription: "Rédige le CR d\'une réunion"\nmia-context: tabs\n---\n\nRédige un compte rendu.\n');
mkdirSync(join(repo, '.github/skills/vide'), { recursive: true });
// Dépôt sans adresse distante, skills à la racine.
const local = join(root, 'local');
mkdirSync(join(local, 'bilan'), { recursive: true });
sh(local, 'init', '-q');
writeFileSync(join(local, 'bilan/SKILL.md'), '---\nname: Bilan\ndescription: Bilan de sprint\n---\n\nFais le bilan.\n');

function call(req) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { p.stdin.end(); resolve(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString()).catalogResult); }
    });
    p.on('error', reject);
    const body = Buffer.from(JSON.stringify({ catalog: req }));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
}

let r = await call({ op: 'legacy-skills', dir: repo });
assert.ok(r.ok, r.error);
assert.strictEqual(r.url, remote, 'adresse du dépôt (origin)');
assert.deepStrictEqual(r.skills.map((s) => s.id), ['compte-rendu'], 'dossier sans SKILL.md ignoré');
assert.strictEqual(r.skills[0].description, "Rédige le CR d'une réunion");
assert.strictEqual(r.skills[0].context, 'tabs');
r = await call({ op: 'legacy-skills', dir: local });
assert.ok(r.ok && r.url === '' && r.skills[0]?.id === 'bilan', 'sans adresse, skills à la racine');
r = await call({ op: 'legacy-skills', dir: join(root, 'absent') });
assert.ok(!r.ok && /pas un clone git/.test(r.error));
r = await call({ op: 'save', dir: repo });
assert.ok(!r.ok, 'plus aucune écriture');
console.log('skills-host : OK');
