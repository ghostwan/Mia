// Développer avec Mia : branche, commit, envoi et merge request (native/commit.mjs, lib/codegit.js, lib/codemr.js), sur de vrais dépôts git.
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeRemote, git, URL_SSH, TEMPLATE } from '../fixtures/fake-remote.mjs';

const { forgeOf, newMrUrl, missingSections, mrTools } = await import('../../lib/codemr.js');
const { gitTools } = await import('../../lib/codegit.js');
// ---------- Forge, adresse, modèle ----------
assert.deepStrictEqual(forgeOf(URL_SSH), { kind: 'gitlab', root: 'https://gitlab.exemple.test', project: 'mobile/app' });
assert.deepStrictEqual(forgeOf('ssh://git@ssh.exemple.fr:2222/a/b/c.git', { gitlab: 'https://code.exemple.fr/' }), { kind: 'gitlab', root: 'https://code.exemple.fr', project: 'a/b/c', known: true });
assert.deepStrictEqual(forgeOf('https://exemple.fr/git/a/b.git', { gitlab: 'https://exemple.fr/git' }), { kind: 'gitlab', root: 'https://exemple.fr/git', project: 'a/b', known: true });
assert.strictEqual(forgeOf('git@github.com:moi/app.git', { gitlab: 'https://gitlab.com' }).kind, 'github'); assert.strictEqual(forgeOf('https://bitbucket.org/a/b'), null); assert.strictEqual(forgeOf('https://code.fr/a/b', { hint: 'gitlab' }).kind, 'gitlab');
const mr = new URL(newMrUrl({ kind: 'gitlab', root: 'https://g.fr', project: 'a/b' }, { source: 'x/y#1', target: 'main', title: 'T & U', description: '## A\nb' }));
assert.ok(mr.pathname === '/a/b/-/merge_requests/new' && mr.searchParams.get('merge_request[source_branch]') === 'x/y#1' && mr.searchParams.get('merge_request[description]') === '## A\nb' && mr.searchParams.get('merge_request[title]') === 'T & U');
assert.ok(newMrUrl({ kind: 'github', root: 'https://github.com', project: 'a/b' }, { source: 'x/y', target: 'main', title: 't', description: 'd' }).startsWith('https://github.com/a/b/compare/main...x/y?quick_pull=1&title=t&body=d'));
assert.deepStrictEqual(missingSections('## Pourquoi <!-- # non -->\n# [CLÉ] Titre\n### **Tests** :\n```\n# pas un titre\n```', '## pourquoi\nx'), ['Tests']);
assert.deepStrictEqual(missingSections(TEMPLATE, '## Pourquoi\n…\n## Tests\n…'), []);

if (process.platform === 'win32') { console.log('Commit et merge request : lecture OK (git : faux ssh en sh, ignoré)'); process.exit(0); }
const { commitOp } = await import('../../native/commit.mjs');
const root = mkdtempSync(join(tmpdir(), 'mia-codegit-')); const home = join(root, 'home'); mkdirSync(home); Object.assign(process.env, { HOME: home, GIT_CONFIG_NOSYSTEM: '1' });
const app = join(root, 'app'); mkdirSync(app); const { bare } = fakeRemote({ root, app });
const op = async (o) => commitOp({ dir: app, ...o }, () => ({}), () => {}); const put = (f, t) => writeFileSync(join(app, f), t); const status = () => git(app, 'status', '--porcelain');

// ---------- Branche ----------
for (const name of ['-x', 'a..b', 'a b', 'x.lock', '', 'a@{1}']) await assert.rejects(op({ op: 'branchPlan', name }), /invalide/, name);
put('a.kt', 'val a = 2\n'); let p = await op({ op: 'branchPlan', name: 'PROJ-1/panier' }); assert.strictEqual(p.kind, 'new');
await op({ op: 'branch', name: 'PROJ-1/panier', kind: 'new' }); assert.ok(git(app, 'branch', '--show-current') === 'PROJ-1/panier' && status() === 'M a.kt', 'le travail en cours suit');
await assert.rejects(op({ op: 'branchPlan', name: 'PROJ-1/panier' }), /déjà la branche/); await assert.rejects(op({ op: 'branchPlan', name: 'z', from: '--upload-pack=x' }), /inconnu/);

// ---------- Commit : seulement ce qui est montré ----------
put('b.kt', 'val b = 2\n'); git(app, 'add', 'b.kt'); put('neuf é.kt', 'val n = 1\n'); unlinkSync(join(app, 'vieux.kt')); put('.env', 'X=1');
const files = ['a.kt', 'neuf é.kt', 'vieux.kt']; p = await op({ op: 'commitPlan', files });
assert.deepStrictEqual(p.files.map((f) => f.state), ['M', 'A', 'D']); assert.ok(p.author === 'Alice Martin · alice@exemple.fr' && !p.onMain && p.files[0].patch === '@@ -1 +1 @@\n-val a = 1\n+val a = 2');
await assert.rejects(op({ op: 'commitPlan', files: ['.env'] }), /secrets/); await assert.rejects(op({ op: 'commitPlan', files: ['../x'] }), /hors du dépôt/); await assert.rejects(op({ op: 'commitPlan', files: ['absent.kt'] }), /n'existe pas/); await assert.rejects(op({ op: 'commitPlan', files: ['.gitlab'] }), /dossier/);
unlinkSync(join(app, '.env')); put('a.kt', 'val a = 3\n'); const head = git(app, 'rev-parse', 'HEAD');
await assert.rejects(op({ op: 'commit', files, print: p.print, message: 'x' }), /ont changé depuis la carte/); assert.strictEqual(git(app, 'rev-parse', 'HEAD'), head);
// Un crochet qui refuse : rien d'enregistré, l'index comme avant.
const before = status(); mkdirSync(join(app, '.git/hooks'), { recursive: true }); writeFileSync(join(app, '.git/hooks/pre-commit'), '#!/bin/sh\necho "ktlint : 2 erreurs"\nexit 1\n', { mode: 0o755 });
p = await op({ op: 'commitPlan', files }); await assert.rejects(op({ op: 'commit', files, print: p.print, message: 'x' }), /ktlint : 2 erreurs/); assert.ok(status() === before && git(app, 'rev-parse', 'HEAD') === head, status());
unlinkSync(join(app, '.git/hooks/pre-commit'));
let r = await op({ op: 'commit', files, print: p.print, message: 'PROJ-1 : Quantité\n\n# détail' });
assert.ok(r.subject === 'PROJ-1 : Quantité' && r.author === 'Alice Martin <alice@exemple.fr>'); assert.strictEqual(git(app, 'log', '-1', '--format=%B'), 'PROJ-1 : Quantité\n\n# détail');
assert.deepStrictEqual(git(app, '-c', 'core.quotepath=off', 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['a.kt', 'neuf é.kt', 'vieux.kt']); assert.match(status(), /^M  b\.kt$/m, 'ce que l’utilisateur avait mis de côté y reste');
await assert.rejects(op({ op: 'commitPlan', files: ['a.kt'] }), /pas changé/);
put('cle.kt', `val k = "glpat-${'a'.repeat(20)}"\n`); assert.deepStrictEqual((await op({ op: 'commitPlan', files: ['cle.kt'] })).leaks, ['cle.kt']); unlinkSync(join(app, 'cle.kt'));
git(app, 'config', '--unset', 'user.email'); await assert.rejects(op({ op: 'commitPlan', files: ['b.kt'] }), /auteur/); git(app, 'config', 'user.email', 'alice@exemple.fr');
writeFileSync(join(app, '.git/MERGE_HEAD'), head); await assert.rejects(op({ op: 'commitPlan', files: ['b.kt'] }), /fusion est en cours/); unlinkSync(join(app, '.git/MERGE_HEAD'));

// Modifications en cours : les siennes, un nouveau fichier, un supprimé ; un secret est nommé, jamais montré.
{ const keep = git(app, 'stash', 'create'); put('a.kt', 'val a = 33\n'); put('neuf.txt', 'x\n'); put('.env', 'CLE=tres-secret\n'); const w = await op({ op: 'changes' }); const by = Object.fromEntries(w.files.map((f) => [f.path, f])); assert.ok(w.branch === 'PROJ-1/panier' && by['a.kt'].state === 'M' && /\+val a = 33/.test(by['a.kt'].patch) && by['neuf.txt'].state === 'A' && /secrets/.test(by['.env'].patch) && !JSON.stringify(w).includes('tres-secret'), JSON.stringify(w)); git(app, 'checkout', '-q', '--', 'a.kt'); unlinkSync(join(app, 'neuf.txt')); unlinkSync(join(app, '.env')); assert.ok(keep !== undefined); }
// ---------- Envoi ----------
let q = await op({ op: 'mrPlan' }); assert.ok(!q.pushed && q.target === 'main' && q.templates[0].name === 'Default' && q.hint === 'gitlab' && /a\.kt/.test(q.stat));
let s = await op({ op: 'pushPlan' }); assert.ok(s.isNew && !s.onMain && s.commits.length === 1 && s.url === URL_SSH);
await assert.rejects(op({ op: 'push', ...s, head: 'autre' }), /ont changé/); const sent = { op: 'push', head: s.head, branch: s.branch, print: s.print, there: s.there };
assert.strictEqual((await op(sent)).branch, 'PROJ-1/panier'); assert.strictEqual(git(bare, 'rev-parse', 'PROJ-1/panier'), s.head); assert.strictEqual(git(app, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/PROJ-1/panier');
await assert.rejects(op({ op: 'pushPlan' }), /rien à envoyer/); assert.ok((await op({ op: 'mrPlan' })).pushed);
// Un collègue a poussé sur la même branche : jamais forcé.
const other = join(root, 'autre'); git(root, 'clone', '-q', '-b', 'PROJ-1/panier', bare, other); writeFileSync(join(other, 'c.kt'), 'x'); git(other, 'add', '-A'); git(other, '-c', 'user.name=B', '-c', 'user.email=b@x.fr', 'commit', '-qm', 'B'); git(other, 'push', '-q');
p = await op({ op: 'commitPlan', files: ['b.kt'] }); await op({ op: 'commit', files: ['b.kt'], print: p.print, message: 'b' }); await assert.rejects(op({ op: 'pushPlan' }), /ne force jamais/);
assert.ok(!/--force|--no-verify|--amend/.test(readFileSync(new URL('../../native/commit.mjs', import.meta.url), 'utf8').replace(/^\/\/.*$/gm, '')));
git(app, 'switch', '-q', 'main'); await assert.rejects(op({ op: 'mrPlan' }), /branche cible/); put('a.kt', 'val a = 9\n'); assert.ok((await op({ op: 'commitPlan', files: ['a.kt'] })).onMain);

// ---------- Cartes et outils ----------
const GRANT = Symbol('x'); const kept = []; const pages = []; git(app, 'switch', '-qf', 'PROJ-1/panier'); git(app, 'reset', '-q', '--hard', 'origin/PROJ-1/panier'); put('a.kt', 'val a = 10\n');
const tie = { GRANT, repoOf: async () => ({ name: 'app', dir: app }), host: (o) => op(o) }; const tools = { ...gitTools((n) => n, tie), ...mrTools((n) => n, tie) };
const ctx = { settings: { services: { gitlab: { enabled: false } } }, code: { record: (x) => { kept.push(x); return (y) => Object.assign(x, y); }, openPage: async (...a) => { pages.push(a); return true; } } };
for (const [n, a] of [['code_branch', { name: 'x' }], ['code_commit', { files: ['a.kt'], message: 'm' }], ['code_push', {}], ['code_merge_request', { title: 't', description: 'd' }]]) await assert.rejects(tools[n].run(a, ctx), /non validé/, n);
const c1 = { files: ['a.kt'], message: 'fait par Mia' }; const card = async (d, m) => { const c = await tools.code_commit.confirm(c1, ctx); assert.ok(!c.trust); if (d) c.commit.decide(d, m); return tools.code_commit.run({ ...c1, ...c.pin }, ctx); };
await assert.rejects(card(''), /non validé/); assert.match(await card('discuss', { comment: 'et le test ?' }), /et le test/); assert.match(await card('refuse'), /aucun commit/); assert.strictEqual(status(), 'M a.kt');
assert.match(await card('apply', { message: 'corrigé par moi' }), /corrigé par moi[\s\S]*Plus rien de modifié/); assert.strictEqual(git(app, 'log', '-1', '--format=%s'), 'corrigé par moi'); assert.deepStrictEqual(kept.map((k) => k.label).slice(0, 2), ['à discuter', 'refusé']);
const text = { title: 'PROJ-1', description: '## Pourquoi\nx\n\n## Tests\n- [ ] Testé' };
await assert.rejects(tools.code_merge_request.check(text, ctx), /code_push/); const go = await tools.code_push.confirm({}, ctx); assert.ok(!go.trust); await tools.code_push.run({ ...go.pin }, ctx);
assert.match(await tools.code_mr_prepare.run({}, ctx), /<modele nom="Default">\n## Pourquoi/); await assert.rejects(tools.code_merge_request.check({ ...text, description: 'x' }, ctx), /« Pourquoi », « Tests »/); await tools.code_merge_request.check(text, ctx);
const m = await tools.code_merge_request.confirm(text, ctx); assert.ok(m.defaults.target === 'main' && /Default/.test(m.note)); assert.match(await tools.code_merge_request.run({ ...text, target: 'main', ...m.pin }, ctx), /ne dis pas que c'est fait/); assert.match(pages[0][0], /^https:\/\/gitlab\.exemple\.test\/mobile\/app\/-\/merge_requests\/new\?/); assert.strictEqual(pages[0][1], '');
await tools.code_merge_request.run({ ...text, description: 'é'.repeat(3000), ...m.pin }, ctx); assert.ok(pages[1][0].length < 1000 && pages[1][1].length === 3000, 'trop long : presse-papiers');
console.log('Commit, envoi et merge request : OK');
