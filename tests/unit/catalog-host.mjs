// Hôte natif : catalogues partagés (clone géré par Mia, liste des skills / pages / apps, historique, diff, partage
// sur une branche poussée). Dépôt « distant » nu local, HOME temporaire (clones dans <HOME>/.mia/catalogues).
import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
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
put('skills/revue/SKILL.md', '---\nname: "Revue"\ndescription: "Relire une PR"\n---\n\nRelis la PR.\n');
put('pages/comparatif/page.json', JSON.stringify({ title: 'Comparatif', summary: 'Trois offres', version: '1.0.0', recipe: 'Compare les offres ouvertes', roles: ['PM'], tags: ['achats'] }));
put('pages/comparatif/page.html', '<h1>Comparatif</h1>');
put('apps/suivi/app.json', JSON.stringify({ name: 'Suivi', description: 'Suivi d’équipe', static: true, version: '0.1.0' }));
put('apps/suivi/index.html', '<h1>Suivi</h1>');
put('apps/suivi/README.md', '# Suivi\n\nTableau de suivi de l’équipe.\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
put('apps/suivi/screenshots/1-accueil.png', PNG);
put('apps/suivi/screenshots/notes.txt', 'pas une image');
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
assert.deepStrictEqual(Object.keys(by).sort(), ['app:suivi', 'page:comparatif', 'skill:revue', 'skill:standup'], 'skills lus dans skills/ et dans l’ancien .github/skills/');
const skill = by['skill:standup'];
assert.strictEqual(skill.version, '1.3.0');
assert.deepStrictEqual(skill.roles, ['PM', 'Team lead']);
assert.deepStrictEqual(skill.tags, ['réunions']);
assert.deepStrictEqual(r.manifest.tags, ['réunions', 'Jira']);
assert.deepStrictEqual(by['page:comparatif'].tags, ['achats']);
assert.deepStrictEqual(by['app:suivi'].tags, [], 'sans tag : liste vide');
assert.ok(by['app:suivi'].readme.includes('Tableau de suivi'), 'descriptif (README.md) lu');
assert.deepStrictEqual(by['app:suivi'].shots, ['1-accueil.png'], 'captures : images seulement');
assert.ok(!by['skill:standup'].readme && !by['skill:standup'].shots, 'sans descriptif ni capture');
let media = await call({ op: 'media', id: 'equipe', type: 'app', item: 'suivi' });
assert.ok(media.ok, media.error);
assert.deepStrictEqual(media.shots.map((x) => [x.path, x.mime]), [['screenshots/1-accueil.png', 'image/png']]);
assert.ok(Buffer.from(media.shots[0].base64, 'base64').equals(PNG), 'capture rendue à l’octet près');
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
assert.ok(sh(remote, 'ls-tree', '-r', '--name-only', 'mia/skill-retro-1').includes('\nskills/retro/SKILL.md') && !sh(remote, 'ls-tree', '-r', '--name-only', 'mia/skill-retro-1').includes('.github/skills/retro'), 'nouveau skill dans skills/');
assert.ok(!sh(remote, 'ls-tree', '-r', '--name-only', 'main').includes('retro'), 'main intacte');
r = await call({ op: 'list', id: 'equipe' });
assert.ok(!r.items.some((i) => i.id === 'retro'), 'le clone revient sur la branche principale');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'skill', item: 'standup', branch: 'mia/skill-standup-2', files: [{ path: 'SKILL.md', content: '---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "1.3.0"\nmia-roles: "PM, Team lead"\nmia-tags: "réunions"\n---\n\nRésume en 3 puces.\nAjoute les tickets bloqués.\n' }] });
assert.ok(r.ok && !r.unchanged, r.error);
let moved = sh(remote, 'ls-tree', '-r', '--name-only', 'mia/skill-standup-2');
assert.ok(moved.includes('skills/standup/SKILL.md') && !moved.includes('.github/skills/standup'), 'skill repartagé : déplacé de .github/skills vers skills/');
// Fusion du déplacement : historique, version passée et diff suivent le skill à travers les deux dossiers.
sh(seed, 'pull', '-q', 'origin', 'main'); sh(seed, 'fetch', '-q', 'origin', 'mia/skill-standup-2'); sh(seed, 'merge', '-q', '--ff-only', 'FETCH_HEAD'); sh(seed, 'push', '-q', 'origin', 'main');
r = await call({ op: 'sync', id: 'equipe', url: remote });
assert.ok(r.items.some((i) => i.id === 'standup' && i.path === 'skills/standup'), 'lu à son nouvel emplacement');
r = await call({ op: 'history', id: 'equipe', type: 'skill', item: 'standup', since: first });
assert.strictEqual(r.commits.length, 2, 'historique à travers le déplacement');
r = await call({ op: 'get', id: 'equipe', type: 'skill', item: 'standup', rev: first });
assert.ok(r.ok && r.files[0].content.includes('1.2.0'), 'version d’avant le déplacement relue');
r = await call({ op: 'diff', id: 'equipe', type: 'skill', item: 'standup', from: first });
assert.ok(r.diff.includes('+Ajoute les tickets bloqués.'), 'diff à travers le déplacement');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'skill', item: 'standup', branch: 'mia/skill-standup-3', files: [{ path: 'SKILL.md', content: '---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "1.3.0"\nmia-roles: "PM, Team lead"\nmia-tags: "réunions"\n---\n\nRésume en 3 puces.\nAjoute les tickets bloqués.\n' }] });
assert.ok(r.ok && r.unchanged, 'rien de changé : pas de branche');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'app', item: 'suivi', branch: 'mia/x', files: [{ path: 'evil.sh', base64: 'eA==' }] });
assert.ok(!r.ok && /binaire refusé/.test(r.error), 'binaire hors des captures refusé');
// Repartager l'app en renvoyant sa capture telle quelle et un descriptif modifié.
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'app', item: 'suivi', branch: 'mia/app-suivi-2', files: [
  { path: 'app.json', content: JSON.stringify({ name: 'Suivi', description: 'Suivi d’équipe', static: true, version: '0.1.0' }) },
  { path: 'index.html', content: '<h1>Suivi</h1>' }, { path: 'README.md', content: '# Suivi\n\nNouveau descriptif.\n' },
  { path: 'screenshots/1-accueil.png', base64: media.shots[0].base64 }] });
assert.ok(r.ok && !r.unchanged, r.error);
assert.ok(sh(remote, 'ls-tree', '-r', '--name-only', 'mia/app-suivi-2').includes('apps/suivi/screenshots/1-accueil.png'), 'capture poussée');
assert.ok(execFileSync('git', ['show', 'mia/app-suivi-2:apps/suivi/screenshots/1-accueil.png'], { cwd: remote }).equals(PNG), 'capture identique');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'app', item: 'suivi', branch: 'mia/x', files: [{ path: '../evade.txt', content: 'x' }] });
assert.ok(!r.ok && /refusé/.test(r.error), 'chemin qui sort du dossier refusé');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'app', item: 'suivi', branch: 'main', files: [{ path: 'a.txt', content: 'x' }] });
assert.ok(!r.ok && /branche refusé/.test(r.error), 'jamais sur la branche principale');

// Mode de publication choisi par qui gère le catalogue : direct sur main, sinon pull request.
r = await call({ op: 'configure', id: 'equipe', url: remote, publish: 'direct' });
assert.ok(r.ok && r.publish === 'direct' && r.manifest.publish === 'direct', r.error);
assert.strictEqual(JSON.parse(sh(remote, 'show', 'main:mia-catalog.json')).publish, 'direct', 'réglage écrit dans le dépôt');
assert.deepStrictEqual(JSON.parse(sh(remote, 'show', 'main:mia-catalog.json')).tags, ['réunions', 'Jira'], 'le reste du manifeste gardé');
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'skill', item: 'direct', branch: 'mia/skill-direct-1', message: 'Ajout du skill direct',
  files: [{ path: 'SKILL.md', content: '---\nname: "Direct"\ndescription: "d"\n---\n\nPublié tout de suite.\n' }] });
assert.ok(r.ok && r.direct && r.branch === 'main', r.error);
assert.strictEqual(sh(remote, 'log', '-1', '--format=%s', 'main'), 'Ajout du skill direct');
assert.ok(!sh(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').includes('mia/skill-direct'), 'pas de branche');
// Branche principale protégée (crochet du dépôt) : repli sur la pull request.
writeFileSync(join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\nwhile read o n ref; do [ "$ref" = refs/heads/main ] && { echo "main protégée" >&2; exit 1; }; done\nexit 0\n', { mode: 0o755 });
r = await call({ op: 'publish', id: 'equipe', url: remote, type: 'skill', item: 'direct', branch: 'mia/skill-direct-2', message: 'Direct : précision',
  files: [{ path: 'SKILL.md', content: '---\nname: "Direct"\ndescription: "d"\n---\n\nPublié tout de suite, précisé.\n' }] });
assert.ok(r.ok && !r.direct && r.branch === 'mia/skill-direct-2' && /protégée/.test(r.directRefused), JSON.stringify(r));
r = await call({ op: 'configure', id: 'equipe', url: remote, publish: 'review' });
assert.ok(!r.ok && /Réglage refusé/.test(r.error), 'réglage refusé sans droit sur main');
rmSync(join(remote, 'hooks', 'pre-receive'));
r = await call({ op: 'configure', id: 'equipe', url: remote, publish: 'review' });
assert.ok(r.ok && !r.manifest.publish, r.error);
r = await call({ op: 'configure', id: 'equipe', url: remote, publish: 'review' });
assert.ok(r.ok && r.unchanged, 'déjà réglé : rien de poussé');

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
