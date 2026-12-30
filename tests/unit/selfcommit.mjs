// Mia s'améliore elle-même : ses commits passent par la carte, au nom choisi par l'utilisateur, jamais à celui d'un modèle ; sans droit
// d'écrire sur le dépôt, une branche, un fork et une pull request.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeRemote, git } from '../fixtures/fake-remote.mjs';

const store = {}; globalThis.chrome = { storage: { onChanged: { addListener() {} }, local: { get: async (k) => (k in store ? { [k]: store[k] } : {}), set: async (o) => { Object.assign(store, o); } } } };
const { isModel, commitOp } = await import('../../native/commit.mjs'); const { gitTools, cleanMessage } = await import('../../lib/codegit.js'); const { mrTools } = await import('../../lib/codemr.js'); const { selfCommit, selfImprovePrompt } = await import('../../lib/selfimprove.js'); const { authorOk } = await import('../../sidepanel/codeview.js').catch(() => ({}));

for (const a of ['Claude <x@y.fr>', 'Claude <noreply@anthropic.com>', 'Copilot <198982749+Copilot@users.noreply.github.com>', 'GitHub Copilot CLI <a@b.fr>', 'copilot-swe-agent[bot] <198982749+Copilot@users.noreply.github.com>', 'gpt-5 <a@b.c>']) { assert.ok(isModel(a), a); if (authorOk) assert.ok(!authorOk(a), a); }
for (const a of ['Mia', 'Claude Martin <claude.martin@exemple.fr>', 'Alice <alice@users.noreply.github.com>']) { assert.ok(!isModel(a), a); if (authorOk) assert.ok(authorOk(a), a); }
assert.strictEqual(cleanMessage('Titre\n\nCorps, par Claude Martin\n\nCo-authored-by: Copilot <x@y>\n🤖 Generated with [Claude Code](https://x)\nCo-authored-by: Alice <a@b.fr>'), 'Titre\n\nCorps, par Claude Martin\n\nCo-authored-by: Alice <a@b.fr>');
assert.ok(selfCommit('/d/Mia', { command: 'cd /d/Mia && git commit -m x' }) && selfCommit('/d/Mia', { command: 'git -C /d/Mia push' }) && !selfCommit('/d/Mia', { command: 'cd /d/Mia && git status' }) && !selfCommit('/d/Mia', { command: 'cd /d/autre && git commit' }) && !selfCommit('', { command: 'git commit' }));
assert.match(selfImprovePrompt('/d/Mia'), /au nom de « Mia »[\s\S]*Contributeur/);

if (process.platform === 'win32') { console.log('Commits de Mia : lecture OK (faux ssh en sh, ignoré)'); process.exit(0); }
const root = mkdtempSync(join(tmpdir(), 'mia-selfcommit-')); const home = join(root, 'home'); mkdirSync(home); Object.assign(process.env, { HOME: home, GIT_CONFIG_NOSYSTEM: '1' });
const app = join(root, 'Mia'); mkdirSync(app); const { bare } = fakeRemote({ root, app, url: 'git@github.com:ghostwan/Mia.git' });
// Identité générale de l'ordinateur, souvent professionnelle : jamais proposée ni utilisée d'office.
git(app, 'config', '--unset', 'user.name'); git(app, 'config', '--unset', 'user.email'); writeFileSync(join(home, '.gitconfig'), '[user]\n name = Pro\n email = pro@entreprise.test\n');
const GRANT = Symbol('x'); const pages = []; const tie = { GRANT, repoOf: async () => ({ name: 'Mia', dir: app, self: true }), host: async (o) => commitOp(o, () => ({}), () => {}) }; const tools = { ...gitTools((n) => n, tie), ...mrTools((n) => n, tie) };
const ctx = { settings: {}, code: { record: () => () => {}, openPage: async (u) => { pages.push(u); return true; } } }; const put = (t) => writeFileSync(join(app, 'a.kt'), t); put('val a = 2\n');
const args = { files: ['a.kt'], message: 'Une chose\n\nCo-authored-by: Claude <noreply@anthropic.com>' }; const commit = async (author) => { const c = await tools.code_commit.confirm(args, ctx); c.commit.decide('apply', { message: c.commit.message, author }); return tools.code_commit.run({ ...args, ...c.pin }, ctx); };

// Mainteneur : commit sur la branche principale permis, au nom demandé.
await tools.code_commit.check(args, ctx); assert.ok(!git(bare, 'branch').includes('verification'), 'envoi à blanc : rien de créé');
let c = await tools.code_commit.confirm(args, ctx); assert.deepStrictEqual([c.commit.self, c.commit.author, c.commit.authors, c.commit.message], [true, 'Mia', ['Mia', 'Alice Martin <alice@exemple.fr>'], 'Une chose']);
await assert.rejects(commit(''), /auteur manquant/); await assert.rejects(commit('Copilot <a@b.fr>'), /modèle/); await assert.rejects(commit('Claude'), /modèle/); assert.strictEqual(git(app, 'log', '--format=%s', '-1'), 'Départ');
await commit('Mia'); assert.strictEqual(git(app, 'log', '-1', '--format=%an <%ae>|%cn'), 'Mia <mia@mia.invalid>|Mia'); put('val a = 21\n');
await commit('Alice M <alice@perso.fr>'); assert.strictEqual(git(app, 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%B'), 'Alice M <alice@perso.fr>|Alice M <alice@perso.fr>|Une chose'); assert.strictEqual(store.selfAuthor, 'Alice M <alice@perso.fr>');
put('val a = 3\n'); c = await tools.code_commit.confirm(args, ctx); assert.strictEqual(c.commit.author, 'Alice M <alice@perso.fr>', 'retenu sur cet ordinateur');

// Sans droit d'écrire : pas de commit sur la branche principale, une branche, puis le fork.
writeFileSync(join(root, 'lecture-seule'), ''); await assert.rejects(tools.code_commit.check(args, ctx), /pas le droit[\s\S]*code_branch/);
const b = await tools.code_branch.confirm({ name: 'mia/sujet' }, ctx); await tools.code_branch.run({ ...b.pin }, ctx); await tools.code_commit.check(args, ctx); await commit(store.selfAuthor);
await assert.rejects(tools.code_push.check({}, ctx), /aucun fork n'est connu/); await assert.rejects(tools.code_push.check({ fork: 'https://ailleurs.test/x/y' }, ctx), /invalide/); await assert.rejects(tools.code_push.check({ fork: 'git@github.com:moi/Mia.git' }, ctx), /Impossible d'écrire/);
mkdirSync(join(root, 'distant/moi')); execFileSync('git', ['clone', '-q', '--bare', bare, join(root, 'distant/moi/Mia.git')]); const f = { fork: 'git@github.com:moi/Mia.git' };
const p = await tools.code_push.confirm(f, ctx); assert.match(p.note, /Sur le fork/); await tools.code_push.run({ ...f, ...p.pin }, ctx);
assert.ok(git(join(root, 'distant/moi/Mia.git'), 'branch').includes('mia/sujet') && !git(bare, 'branch').includes('mia/sujet')); assert.strictEqual(git(app, 'remote', 'get-url', 'fork'), f.fork);
const mr = { title: 'Sujet', description: '## Pourquoi\nx\n## Tests\ny' }; await tools.code_merge_request.check(mr, ctx); const m = await tools.code_merge_request.confirm(mr, ctx); await tools.code_merge_request.run({ ...mr, ...m.pin }, ctx);
assert.ok(pages[0].startsWith('https://github.com/ghostwan/Mia/compare/main...moi:mia/sujet?'), pages[0]);
put('val a = 4\n'); await commit(store.selfAuthor); assert.match((await tools.code_push.confirm({}, ctx)).note, /Sur le fork/, 'fork connu : retrouvé seul');
rmSync(join(root, 'lecture-seule')); assert.ok(existsSync(app)); console.log('Commits de Mia : OK');
