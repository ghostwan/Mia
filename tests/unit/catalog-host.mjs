// Hôte natif : catalogues partagés (clone géré par Mia, liste des skills / pages / apps, historique, diff, partage
// sur une branche poussée). Dépôt « distant » nu local, HOME temporaire (clones dans <HOME>/.mia/catalogues).
import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, '../../native/mia-host.mjs');
const root = mkdtempSync(join(tmpdir(), 'mia-catalog-'));
const home = join(root, 'home'); mkdirSync(home);
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
const ident = ['-c', 'user.name=Alice', '-c', 'user.email=alice@exemple.test'];

const remote = join(root, 'equipe.git');
sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
const seed = join(root, 'seed');
sh(root, 'clone', '-q', remote, seed);
const put = (path, text) => { mkdirSync(dirname(join(seed, path)), { recursive: true }); writeFileSync(join(seed, path), text); };
put('mia-catalog.json', JSON.stringify({ name: 'Équipe', roles: ['PM', 'Team lead'], tags: ['réunions', 'Jira'] }));
put('.github/skills/standup/SKILL.md', '---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "1.2.0"\nmia-roles: "PM, Team lead"\n---\n\nRésume en 3 puces.\n');
put('pages/comparatif/page.json', JSON.stringify({ title: 'Comparatif', summary: 'Trois offres', version: '1.0.0', recipe: 'Compare les offres ouvertes', roles: ['PM'], tags: ['achats'] }));
put('pages/comparatif/page.html', '<h1>Comparatif</h1>');
put('apps/suivi/app.json', JSON.stringify({ name: 'Suivi', description: 'Suivi d’équipe', static: true, version: '0.1.0' }));
put('apps/suivi/index.html', '<h1>Suivi</h1>');
sh(seed, 'add', '-A'); sh(seed, ...ident, 'commit', '-qm', 'Catalogue initial'); sh(seed, 'push', '-q', 'origin', 'main');
const first = sh(seed, 'rev-parse', 'HEAD');
put('.github/skills/standup/SKILL.md', '---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "1.3.0"\nmia-roles: "PM, Team lead"\nmia-tags: "réunions"\n---\n\nRésume en 3 puces.\nAjoute les tickets bloqués.\n');
sh(seed, 'add', '-A'); sh(seed, ...ident, 'commit', '-qm', 'Standup : ajoute les tickets bloqués'); sh(seed, 'push', '-q', 'origin', 'main');

function call(req) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home, GIT_AUTHOR_NAME: 'Bob', GIT_AUTHOR_EMAIL: 'bob@exemple.test', GIT_COMMITTER_NAME: 'Bob', GIT_COMMITTER_EMAIL: 'bob@exemple.test' } });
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

let r = await call({ op: 'sync', id: 'equipe', url: '--upload-pack=x' });
assert.ok(!r.ok && /non reconnue/.test(r.error), 'adresse qui ressemble à une option refusée');
r = await call({ op: 'list', id: 'equipe' });
assert.ok(!r.ok && /pas encore/.test(r.error), 'liste avant le premier clone');

r = await call({ op: 'sync', id: 'equipe', url: remote });
assert.ok(r.ok, r.error);
assert.strictEqual(r.branch, 'main');
assert.deepStrictEqual(r.manifest.roles, ['PM', 'Team lead']);
const by = Object.fromEntries(r.items.map((i) => [`${i.type}:${i.id}`, i]));
assert.deepStrictEqual(Object.keys(by).sort(), ['app:suivi', 'page:comparatif', 'skill:standup']);
const skill = by['skill:standup'];
assert.strictEqual(skill.version, '1.3.0');
assert.deepStrictEqual(skill.roles, ['PM', 'Team lead']);
assert.deepStrictEqual(skill.tags, ['réunions']);
assert.deepStrictEqual(r.manifest.tags, ['réunions', 'Jira']);
assert.deepStrictEqual(by['page:comparatif'].tags, ['achats']);
assert.deepStrictEqual(by['app:suivi'].tags, [], 'sans tag : liste vide');
assert.ok(skill.prompt.includes('tickets bloqués'));
assert.strictEqual(skill.author, 'Alice');
assert.ok(/^[0-9a-f]{40}$/.test(skill.commit) && /^[0-9a-f]{40}$/.test(skill.tree), 'commit et arbre');
assert.strictEqual(skill.subject, 'Standup : ajoute les tickets bloqués');
assert.strictEqual(by['page:comparatif'].recipe, 'Compare les offres ouvertes');
assert.ok(by['app:suivi'].static);
assert.ok(existsSync(join(home, '.mia', 'catalogues', 'equipe', '.git')), 'clone géré par Mia');

// Contenu à une révision passée, historique, diff.
r = await call({ op: 'get', id: 'equipe', type: 'skill', item: 'standup', rev: first });
assert.ok(r.ok, r.error);
assert.ok(!r.files[0].content.includes('tickets bloqués') && r.files[0].path === 'SKILL.md', 'version passée');
r = await call({ op: 'get', id: 'equipe', type: 'page', item: 'comparatif' });
assert.deepStrictEqual(r.files.map((f) => f.path).sort(), ['page.html', 'page.json']);
r = await call({ op: 'history', id: 'equipe', type: 'skill', item: 'standup', since: first });
assert.ok(r.ok, r.error);
assert.strictEqual(r.commits.length, 1, 'seulement depuis la version installée');
assert.strictEqual(r.commits[0].version, '1.3.0');
assert.strictEqual(r.commits[0].message, 'Standup : ajoute les tickets bloqués');
r = await call({ op: 'history', id: 'equipe', type: 'skill', item: 'standup' });
assert.deepStrictEqual(r.commits.map((c) => c.version), ['1.3.0', '1.2.0']);
r = await call({ op: 'diff', id: 'equipe', type: 'skill', item: 'standup', from: first });
assert.ok(r.diff.includes('+Ajoute les tickets bloqués.'));
r = await call({ op: 'get', id: 'equipe', type: 'skill', item: '../x' });
assert.ok(!r.ok, 'identifiant avec .. refusé');

// Partage : branche poussée, branche principale intacte.
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'skill', item: 'retro', branch: 'mia/skill-retro-1', message: 'Ajout du skill retro',
  files: [{ path: 'SKILL.md', content: '---\nname: "Rétro"\n---\n\nAnime la rétro.\n' }] });
assert.ok(r.ok, r.error);
assert.strictEqual(r.branch, 'mia/skill-retro-1');
assert.strictEqual(r.base, 'main');
assert.strictEqual(r.remote, remote);
assert.strictEqual(sh(remote, 'log', '-1', '--format=%s', 'mia/skill-retro-1'), 'Ajout du skill retro');
assert.ok(sh(remote, 'ls-tree', '-r', '--name-only', 'mia/skill-retro-1').includes('.github/skills/retro/SKILL.md'));
assert.ok(!sh(remote, 'ls-tree', '-r', '--name-only', 'main').includes('retro'), 'main intacte');
r = await call({ op: 'list', id: 'equipe' });
assert.ok(!r.items.some((i) => i.id === 'retro'), 'le clone revient sur la branche principale');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'skill', item: 'standup', branch: 'mia/skill-standup-2', files: [{ path: 'SKILL.md', content: '---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "1.3.0"\nmia-roles: "PM, Team lead"\nmia-tags: "réunions"\n---\n\nRésume en 3 puces.\nAjoute les tickets bloqués.\n' }] });
assert.ok(r.ok && r.unchanged, 'rien de changé : pas de branche');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'app', item: 'suivi', branch: 'mia/x', files: [{ path: '../evade.txt', content: 'x' }] });
assert.ok(!r.ok && /refusé/.test(r.error), 'chemin qui sort du dossier refusé');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'app', item: 'suivi', branch: 'main', files: [{ path: 'a.txt', content: 'x' }] });
assert.ok(!r.ok && /branche refusé/.test(r.error), 'jamais sur la branche principale');

// Dépôt vide : premier partage directement sur main.
const empty = join(root, 'potes.git');
sh(root, 'init', '-q', '--bare', '-b', 'main', empty);
r = await call({ op: 'sync', id: 'potes', url: empty });
assert.ok(r.ok && r.empty && !r.items.length, r.error);
r = await call({ op: 'publish', id: 'potes', url: empty, type: 'page', item: 'menu', branch: 'mia/page-menu-1', message: 'Ajout de la page menu',
  files: [{ path: 'page.json', content: '{"title":"Menu"}' }, { path: 'page.html', content: '<p>Menu</p>' }] });
assert.ok(r.ok, r.error);
assert.ok(r.direct && r.branch === 'main', 'dépôt vide : poussé sur main');
r = await call({ op: 'sync', id: 'potes', url: empty });
assert.deepStrictEqual(r.items.map((i) => i.id), ['menu']);
assert.strictEqual(r.items[0].author, 'Bob');
r = await call({ op: 'forget', id: 'potes' });
assert.ok(r.ok && !existsSync(join(home, '.mia', 'catalogues', 'potes')));
console.log('catalog-host : OK');
