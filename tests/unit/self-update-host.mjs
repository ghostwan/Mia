// Hôte natif : mise à jour de Mia depuis son dépôt. Dépôt distant local, copie en retard, modifiée, en avance ou détachée.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import lib from '../lib.js';
const { verify, same } = lib;
const HOST = fileURLToPath(new URL('../../native/mia-host.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'mia-selfupdate-'));
const sh = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@exemple.test', ...args], { cwd, stdio: 'pipe' }).toString().trim();
const [remote, work, copy] = ['origin.git', 'work', 'copie'].map((n) => join(root, n));
sh(root, 'init', '-q', '--bare', '-b', 'master', remote); sh(root, 'clone', '-q', remote, work);
// history : puces d'une section plus ancienne que la version qui tourne (jamais des nouveautés à tester).
const publish = (version, notes, message, history = []) => {
  mkdirSync(join(work, 'lib'), { recursive: true });
  writeFileSync(join(work, 'lib/storage.js'), '//\n');
  writeFileSync(join(work, 'manifest.json'), `{\n  "short_name": "Mia",\n  "version": "${version}"\n}\n`);
  writeFileSync(join(work, 'CHANGELOG.md'), `# Nouveautés\n\n## Prochaine version\n${notes.map((n) => `- ${n}`).join('\n')}\n${history.length ? `\n## 1.0.0 — 10/11/2026\n${history.map((n) => `- ${n}`).join('\n')}\n` : ''}`);
  sh(work, 'add', '-A'); sh(work, 'commit', '-qm', message); sh(work, 'push', '-q', 'origin', 'HEAD:master');
};
publish('2.0.0.1', ['Ancienne.'], 'Départ');
sh(root, 'clone', '-q', remote, copy);
const call = (req) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null' } });
  let buf = Buffer.alloc(0);
  p.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { p.stdin.end(); resolve(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0))).selfUpdateResult); } });
  p.on('error', reject);
  const body = Buffer.from(JSON.stringify({ selfUpdate: { dir: copy, running: '2.0.0.1', ...req } })); const head = Buffer.alloc(4); head.writeUInt32LE(body.length); p.stdin.write(Buffer.concat([head, body]));
});
const disk = () => JSON.parse(readFileSync(join(copy, 'manifest.json'), 'utf8')).version;

let r = await call({ op: 'check' });
same('rien de nouveau', [r.ok, r.state, r.to, r.notes], [true, 'uptodate', '2.0.0.1', []]);
publish('2.0.0.2', ['Ancienne.', 'Nouvelle A.'], 'Ajoute A'); publish('2.0.0.3', ['Ancienne.', 'Nouvelle A.', 'Nouvelle B.'], 'Ajoute B', ['Historique réécrit.']);
r = await call({ op: 'check' });
same('deux builds plus tard : prête, avec ses nouveautés et ses commits', [r.state, r.to, r.notes, r.commits], ['ready', '2.0.0.3', ['Nouvelle A.', 'Nouvelle B.'], ['Ajoute B', 'Ajoute A']]);
same('   le dossier n’a pas bougé', disk(), '2.0.0.1');

writeFileSync(join(copy, 'lib/storage.js'), '// en cours\n');
r = await call({ op: 'apply' });
verify('modifications locales : bloquée et dite', r.state === 'blocked' && /1 fichier modifié/.test(r.message), '| rien touché', disk() === '2.0.0.1' && readFileSync(join(copy, 'lib/storage.js'), 'utf8') === '// en cours\n');
sh(copy, 'checkout', '-q', '--', '.');
sh(copy, 'commit', '-q', '--allow-empty', '-m', 'local');
r = await call({ op: 'apply' });
verify('commit local pas poussé : bloquée et dite', r.state === 'blocked' && /1 commit pas encore poussé/.test(r.message) && disk() === '2.0.0.1');
sh(copy, 'reset', '-q', '--hard', 'HEAD~1');

writeFileSync(join(copy, '.git/hooks/post-merge'), `#!/bin/sh\ntouch "${root}/crochet"\n`, { mode: 0o755 });
writeFileSync(join(copy, 'brouillon.txt'), 'à moi');
r = await call({ op: 'apply' });
verify('appliquée', r.state === 'ready' && disk() === '2.0.0.3', '| fichier non suivi gardé', readFileSync(join(copy, 'brouillon.txt'), 'utf8') === 'à moi', '| aucun crochet git lancé', !(await import('node:fs')).existsSync(join(root, 'crochet')));
r = await call({ op: 'check' });
same('fichiers à jour, Mia pas encore rechargée (ou git pull à la main) : nouveautés quand même', [r.state, r.notes.length], ['ready', 2]);
r = await call({ op: 'check', running: '2.0.0.3' });
same('rechargée : à jour', r.state, 'uptodate');
sh(copy, 'checkout', '-q', '--detach');
r = await call({ op: 'check' });
verify('sans branche suivie : dit, sans rien tenter', !r.ok && /ne suit aucune branche/.test(r.error));
