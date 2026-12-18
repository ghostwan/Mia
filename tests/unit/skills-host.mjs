// Hôte natif : dépôt de skills (lister, git pull, écrire un SKILL.md puis commit + push), contre un vrai
// dépôt git temporaire (un dépôt « distant » nu et deux clones).
import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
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
for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@exemple.test']]) sh(repo, 'config', k, v);
mkdirSync(join(repo, '.github/skills/compte-rendu'), { recursive: true });
writeFileSync(join(repo, '.github/skills/compte-rendu/SKILL.md'), '---\nname: Compte rendu\ndescription: "Rédige le CR d\'une réunion"\n---\n\nRédige un compte rendu : Décidé, Proposé, Ouvert, Actions.\n');
mkdirSync(join(repo, '.github/skills/vide'), { recursive: true });
sh(repo, 'add', '-A'); sh(repo, 'commit', '-qm', 'init'); sh(repo, 'push', '-q', 'origin', 'HEAD');

/** Un échange avec l'hôte natif, en trames « longueur + JSON » comme Chrome. */
function call(skills) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const msg = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString());
        p.stdin.end();
        resolve(msg.skillsResult);
      }
    });
    p.on('error', reject);
    const body = Buffer.from(JSON.stringify({ skills }));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
}

let r = await call({ op: 'list', repo });
assert.ok(r.ok, r.error);
assert.deepStrictEqual(r.skills.map((s) => s.id), ['compte-rendu'], 'dossier sans SKILL.md ignoré');
assert.strictEqual(r.skills[0].name, 'Compte rendu');
assert.strictEqual(r.skills[0].description, "Rédige le CR d'une réunion");
assert.ok(r.skills[0].prompt.startsWith('Rédige un compte rendu'));
assert.strictEqual(r.skills[0].path, '.github/skills/compte-rendu/SKILL.md');

r = await call({ op: 'list', repo: join(root, 'pas-un-clone') });
assert.ok(!r.ok && /n'est pas un clone git/.test(r.error));

r = await call({ op: 'save', repo, skill: { id: '../evasion', name: 'x', prompt: 'x' } });
assert.ok(!r.ok && /invalide/.test(r.error), 'pas de sortie du dépôt');

r = await call({ op: 'save', repo, skill: { id: 'brief', name: 'Brief', description: 'Mon brief: court', prompt: 'Fais court.', context: 'none' } });
assert.ok(r.ok, r.error);
assert.ok(r.created && r.pushed, `créé et poussé (${r.pushError})`);
assert.strictEqual(r.path, '.github/skills/brief/SKILL.md');
assert.ok(readFileSync(join(repo, r.path), 'utf8').includes('description: "Mon brief: court"'), 'YAML protégé');
assert.strictEqual(sh(remote, 'log', '-1', '--format=%s'), 'Ajout du skill brief (depuis Mia)', 'commit arrivé sur le dépôt distant');
const brief = r.skills.find((s) => s.id === 'brief');
assert.ok(brief && brief.context === 'none' && brief.description === 'Mon brief: court', 'relu tel quel');

r = await call({ op: 'save', repo, skill: { id: 'brief', name: 'Brief', description: 'Mon brief: court', prompt: 'Fais court.', context: 'none' } });
assert.ok(r.ok && r.unchanged, 'rien à commiter');

// Modification depuis un autre poste (ex. l'app GitHub), puis git pull.
const other = join(root, 'autre');
sh(root, 'clone', '-q', remote, other);
for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@exemple.test']]) sh(other, 'config', k, v);
writeFileSync(join(other, '.github/skills/brief/SKILL.md'), '---\nname: Brief\ndescription: Modifié ailleurs\n---\n\nTrès court.\n');
sh(other, 'commit', '-qam', 'edit'); sh(other, 'push', '-q');
r = await call({ op: 'pull', repo });
assert.ok(r.ok, r.error);
assert.strictEqual(r.skills.find((s) => s.id === 'brief').description, 'Modifié ailleurs');

// Dépôt vide : les skills sont rangés dans .github/skills/.
const fresh = join(root, 'neuf');
sh(root, 'init', '-q', fresh);
for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@exemple.test']]) sh(fresh, 'config', k, v);
r = await call({ op: 'save', repo: fresh, skill: { id: 'a', name: 'A', description: '', prompt: 'P' } });
assert.ok(r.ok && existsSync(join(fresh, '.github/skills/a/SKILL.md')) && !r.pushed, 'commit local, push impossible sans distant');
console.log('skills-host : OK');
