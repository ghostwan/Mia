// Développer avec Mia (lib/code.js, native/code.mjs) : différence, retouches, droits, et opérations sur de vrais dépôts git.
import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, symlinkSync, existsSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOp, wantedTools, compareTools, isSecret, sameRemote, cleanUrl, why } from '../../native/code.mjs';

const store = {};
globalThis.chrome = { storage: { local: { get: async (k) => (k in store ? { [k]: structuredClone(store[k]) } : {}), set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
const { diffLines, makePatch, readPatch, patchCounts, editFile, addRepo, openRepos, codeTools, codePrompt, codeNote, filesText, checkText } = await import('../../lib/code.js');

// ---------- Différence : les deux textes se retrouvent toujours, et elle est minimale sur un cas simple ----------
const rebuild = (rows, out) => rows.filter(([s]) => s !== out).map(([, t]) => t).join('\n');
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
for (let i = 0; i < 400; i++) {
  const make = () => Array.from({ length: 1 + rnd(14) }, () => 'abcd'[rnd(4)]).join('\n');
  const [a, b] = [make(), make()]; const rows = diffLines(a, b);
  assert.strictEqual(rebuild(rows, '+'), a); assert.strictEqual(rebuild(rows, '-'), b);
}
assert.strictEqual(rebuild(diffLines('a\nb\nc', 'x\ny\nz', 1), '+'), 'a\nb\nc', 'au-delà de la limite : tout retiré, tout ajouté');
const long = Array.from({ length: 40 }, (_, i) => `l${i + 1}`);
const changed = long.with(4, 'CINQ').toSpliced(30, 1);
const patch = makePatch(long.join('\n'), changed.join('\n'));
assert.deepStrictEqual(patch.split('\n').filter((l) => l.startsWith('@@')), ['@@ -2,7 +2,7 @@', '@@ -28,7 +28,6 @@']);
assert.deepStrictEqual(patchCounts(patch), { added: 1, removed: 2 });
const rows = readPatch(patch);
assert.deepStrictEqual(rows.filter((r) => '+-@'.includes(r.kind)).map((r) => [r.kind, r.no, r.text]), [['-', 5, 'l5'], ['+', 5, 'CINQ'], ['@', '', ''], ['-', 31, 'l31']]);
assert.strictEqual(makePatch('', 'a\nb'), '@@ -0,0 +1,2 @@\n+a\n+b');
assert.deepStrictEqual(readPatch('@@ -1,1 +1,1 @@\n--- a\n+++ b').map((r) => r.text), ['-- a', '++ b'], 'une ligne qui ressemble à un en-tête reste du code');

// ---------- Retouches ----------
const file = { path: 'a.kt', text: 'val a = 1\r\nval b = 2\r\n' };
assert.strictEqual(editFile(file, { edits: [{ find: 'val a = 1\nval b', replace: 'val a = $&\nval b' }] }), 'val a = $&\r\nval b = 2\r\n', 'fins de ligne Windows gardées, $& pris au mot');
assert.throws(() => editFile(file, { edits: [{ find: 'val', replace: 'x' }] }), /2 fois/);
assert.throws(() => editFile(file, { edits: [{ find: 'absent', replace: 'x' }] }), /ne figure pas/);
assert.throws(() => editFile(file, { content: 'x' }), /existe déjà/);
assert.throws(() => editFile({ ...file, locked: true }, { edits: [{ find: 'a', replace: 'x' }] }), /UTF-8/);
assert.strictEqual(editFile({ path: 'n.kt', missing: true }, { content: 'x' }), 'x\n');

// ---------- Hôte ----------
assert.ok(['.env', 'app/.env.local', 'local.properties', 'x/release.jks', 'keystore.properties', 'id_rsa'].every(isSecret) && !['.env.example', 'Secrets.kt', 'CredentialsRepository.kt', 'gradle.properties'].some(isSecret));
assert.ok(sameRemote('git@git.exemple.fr:mobile/app.git', 'https://jeton@git.exemple.fr/mobile/app') && !sameRemote('git@a.fr:x/y.git', 'git@b.fr:x/y.git'));
assert.strictEqual(cleanUrl('https://moi:jeton@git.exemple.fr/a.git'), 'https://git.exemple.fr/a.git');

const root = realpathSync(mkdtempSync(join(tmpdir(), 'mia-code-')));
const home = join(root, 'home'); mkdirSync(home);
Object.assign(process.env, { HOME: home, GIT_CONFIG_NOSYSTEM: '1' });
for (const k of ['JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT']) delete process.env[k];
const g = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=Léa', '-c', 'user.email=lea@exemple.fr', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const src = join(root, 'source'); mkdirSync(src); g(src, 'init', '-q', '-b', 'main');
put(src, 'app/Main.kt', 'fun main() {\n  println("bonjour")\n}\n'); put(src, 'AGENTS.md', 'Tests en français.'); symlinkSync('AGENTS.md', join(src, 'CLAUDE.md'));
put(src, '.gitignore', 'local.properties\nbuild/\n'); put(src, 'config/signing.properties', 'motDePasse=secret-suivi\n');
g(src, 'add', '-A'); g(src, 'commit', '-qm', 'Départ');
const bare = join(root, 'distant', 'app.git'); mkdirSync(dirname(bare)); execFileSync('git', ['clone', '-q', '--bare', src, bare]);
const projects = join(root, 'projets'); const url = `file://${bare}`; const dir = join(projects, 'app');
let s = await codeOp({ op: 'clone', url, dest: dir });
assert.ok(s.dir === dir && s.branch === 'main' && s.remote.ok && s.behind === 0 && s.rules.length === 1 && s.rules[0].file === 'AGENTS.md', JSON.stringify(s));
await assert.rejects(codeOp({ op: 'clone', url: 'ext::sh -c touch% /tmp/x', dest: join(projects, 'mal') }), /invalide/);
await assert.rejects(codeOp({ op: 'clone', url, dest: dir }), /existe déjà/);
assert.deepStrictEqual((await codeOp({ op: 'find', root: projects, query: 'AP' })).repos, [{ dir, name: 'app' }]);

// Retard, travail en cours, mise à jour.
g(src, 'remote', 'add', 'origin', url); put(src, 'app/Neuf.kt', 'val n = 1\n'); g(src, 'add', '-A'); g(src, 'commit', '-qm', 'Neuf'); g(src, 'push', '-q', 'origin', 'main');
s = await codeOp({ op: 'open', dir: join(dir, 'app') });
assert.ok(s.dir === dir && s.behind === 1 && !existsSync(join(dir, 'app/Neuf.kt')), 'un sous-dossier mène à la racine ; ouvrir ne touche pas aux fichiers');
put(dir, 'app/Main.kt', 'fun main() {\n  println("en cours")\n}\n');
await assert.rejects(codeOp({ op: 'update', dir }), /rien n'a été touché/);
assert.match(readFileSync(join(dir, 'app/Main.kt'), 'utf8'), /en cours/);
assert.match((await codeOp({ op: 'history', dir, current: true })).patch, /^\+  println\("en cours"\)$/m);
g(dir, 'checkout', '-q', '--', '.');
s = await codeOp({ op: 'update', dir });
assert.ok(s.updated === 1 && s.behind === 0 && existsSync(join(dir, 'app/Neuf.kt')));
put(dir, 'x.txt', 'x'); g(dir, 'add', 'x.txt'); g(dir, 'mv', 'app/Neuf.kt', 'app/Autre.kt');
assert.deepStrictEqual((await codeOp({ op: 'open', dir })).dirty, ['R app/Autre.kt', 'A x.txt'], 'renommage compté une fois');
g(dir, 'reset', '-q', '--hard');

// Dépôt déplacé : l'échec est dit, l'adresse n'est changée que si la nouvelle répond.
g(dir, 'remote', 'set-url', 'origin', `file://${root}/parti.git`);
s = await codeOp({ op: 'open', dir }); assert.ok(!s.remote.ok && s.remote.error && s.branch === 'main');
await assert.rejects(codeOp({ op: 'remote', dir, url: `file://${root}/faux.git` }), /l'ancienne est gardée/);
assert.match(g(dir, 'remote', 'get-url', 'origin'), /parti/);
s = await codeOp({ op: 'remote', dir, url }); assert.ok(s.remote.ok && s.old.endsWith('parti.git') && s.url === url);

// Lire et écrire : jamais hors du dépôt, ni un secret, ni un fichier ignoré, ni .git, ni un fichier changé entre-temps.
put(dir, 'local.properties', `sdk.dir=${root}/sdk\ncle=secret-local\n`); put(dir, 'build/gen.kt', 'val x = 1'); put(root, 'dehors.txt', 'non'); symlinkSync(root, join(dir, 'lien'));
for (const [path, re] of [['../dehors.txt', /hors du dépôt/], ['lien/dehors.txt', /hors du dépôt/], ['lien/neuf.txt', /hors du dépôt/], ['/etc/hosts', /chemin/], ['local.properties', /secrets/], ['build/gen.kt', /ignoré/], ['.git/config', /internes/], ['.GIT/config', /internes|n'existe/]]) {
  await assert.rejects(codeOp({ op: 'read', dir, path }), re, path);
  await assert.rejects(codeOp({ op: 'apply', dir, path: path.replace('.GIT', '.git'), sha: '', text: 'x' }), undefined, `écrire ${path}`);
}
assert.strictEqual(readFileSync(join(root, 'dehors.txt'), 'utf8'), 'non');
const f = await codeOp({ op: 'read', dir, path: 'app/Main.kt' });
await assert.rejects(codeOp({ op: 'apply', dir, path: 'app/Main.kt', sha: 'autre', text: 'x' }), /a changé/);
await assert.rejects(codeOp({ op: 'apply', dir, path: 'app/Main.kt', sha: '', text: 'x' }), /a changé/, 'création d’un fichier qui existe');
await codeOp({ op: 'apply', dir, path: 'app/Main.kt', sha: f.sha, text: f.text.replace('bonjour', 'salut') });
await codeOp({ op: 'apply', dir, path: 'app/neuf/A.kt', sha: '', text: 'val a = 1\n' });
assert.ok(/salut/.test(readFileSync(join(dir, 'app/Main.kt'), 'utf8')) && existsSync(join(dir, 'app/neuf/A.kt')));

// Chercher, lister, historique : les secrets suivis par git n'apparaissent pas.
const hits = (await codeOp({ op: 'grep', dir, query: 'SALUT' })).hits; assert.deepStrictEqual(hits, ['app/Main.kt:2:  println("salut")']);
assert.strictEqual((await codeOp({ op: 'grep', dir, query: 'secret-' })).total, 0);
assert.deepStrictEqual((await codeOp({ op: 'files', dir, path: 'config' })).files, []);
const log = (await codeOp({ op: 'history', dir })).commits; assert.deepStrictEqual(log.map((c) => c.subject), ['Neuf', 'Départ']);
const first = (await codeOp({ op: 'history', dir, commit: log[1].id })).patch; assert.ok(/bonjour/.test(first) && !/secret-suivi/.test(first));
await assert.rejects(codeOp({ op: 'history', dir, commit: '--output=/tmp/x' }), /numéro du commit/);

// ---------- Clé d'un serveur SSH (faux ssh) ----------
if (process.platform !== 'win32') {
  const bin = join(root, 'ssh-bin'); mkdirSync(bin); const sh = (n, t) => { writeFileSync(join(bin, n), `#!/bin/sh\n${t}\n`); chmodSync(join(bin, n), 0o755); };
  sh('ssh', 'echo "hostname git.corp.invalid"; echo "port 2222"'); sh('ssh-keyscan', `[ -f "${root}/coupe" ] && exit 1; echo "# bavardage" >&2; echo "[git.corp.invalid]:2222 ssh-ed25519 $(cat ${root}/cle)"`); sh('ssh-keygen', 'if [ "$1" = -F ]; then grep -qF "$2 " "$HOME/.ssh/known_hosts" 2>/dev/null; exit $?; fi; while read a b c; do echo "256 SHA256:$c no comment (ED25519)"; done');
  writeFileSync(join(root, 'cle'), 'AAAA'); const env = () => ({ PATH: `${bin}:${process.env.PATH}`, HOME: home }); const url = 'git@alias:equipe/app.git'; const hosts = join(home, '.ssh/known_hosts');
  const k = await codeOp({ op: 'hostKey', url }, env); assert.deepStrictEqual([k.host, k.port, k.keys], ['git.corp.invalid', '2222', ['ED25519 SHA256:AAAA']]); assert.ok(!existsSync(hosts), 'regarder n’enregistre rien');
  writeFileSync(join(root, 'cle'), 'BBBB'); await assert.rejects(codeOp({ op: 'trustHost', url, keys: k.keys }, env), /plus les mêmes clés/); assert.ok(!existsSync(hosts)); writeFileSync(join(root, 'cle'), 'AAAA');
  mkdirSync(dirname(hosts), { recursive: true }); writeFileSync(hosts, 'autre ssh-rsa X'); await codeOp({ op: 'trustHost', url, keys: k.keys }, env); assert.strictEqual(readFileSync(hosts, 'utf8'), 'autre ssh-rsa X\n[git.corp.invalid]:2222 ssh-ed25519 AAAA\n'); assert.ok((await codeOp({ op: 'hostKey', url }, env)).known);
  rmSync(hosts); writeFileSync(join(root, 'coupe'), ''); await assert.rejects(codeOp({ op: 'hostKey', url }, env), /VPN/); await assert.rejects(codeOp({ op: 'hostKey', url: 'git@-oProxyCommand=x:a' }, env), /attendue/); await assert.rejects(codeOp({ op: 'hostKey', url: 'https://x.fr/a' }, env), /attendue/);
}
assert.match(why({ err: 'Host key verification failed.' }), /code_trust_host/); assert.ok(!/code_trust_host/.test(why({ err: '@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.' })), 'clé changée : jamais proposée');
// Sans dossier des projets : trouvé dans le dossier personnel, pas dans ceux que macOS protège.
for (const d of ['Dev/equipe/mobile-ios', 'Documents/mobile-prive']) { mkdirSync(join(home, d), { recursive: true }); g(join(home, d), 'init', '-q'); } assert.deepStrictEqual((await codeOp({ op: 'find', query: 'mobile' })).repos.map((r) => r.name), ['mobile-ios']);

// ---------- Poste ----------
const want = wantedTools({
  'gradle/wrapper/gradle-wrapper.properties': 'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.11.1-bin.zip',
  'gradle/libs.versions.toml': '[versions]\nagp = "8.9.0"\ncompileSdk = "36"\n# compileSdk = "30"\nndkVersion = "27.0.12077973"\n',
  'app/build.gradle.kts': 'android {\n  compileSdk = libs.versions.compileSdk.get().toInt()\n  // compileSdk = 31\n  kotlin { jvmToolchain(21) }\n}',
  'old/build.gradle': 'android { compileSdkVersion 35\n buildToolsVersion "35.0.0" }',
  'new/build.gradle.kts': 'android { compileSdk { version = release(37) } }',
});
assert.deepStrictEqual(want, { gradle: ['8.11.1'], agp: ['8.9.0'], compileSdk: ['35', '36', '37'], buildTools: ['35.0.0'], ndk: ['27.0.12077973'], jdk: ['21'] });
const have = { javaHome: '/j11', jdks: [{ home: '/j11', version: '11.0.2' }, { home: '/j17', version: '17.0.9' }], sdk: '/sdk', platforms: ['34', '35'], buildTools: ['35.0.0'], ndk: [], sdkmanager: true, adb: true, gradle: ['8.11.1'] };
const table = Object.fromEntries(compareTools(want, have).map((r) => [`${r.name} ${r.wanted}`, r]));
assert.ok(table['Plateforme Android (compileSdk) 35'].ok === true && table['Plateforme Android (compileSdk) 36'].ok === false && table['Plateforme Android (compileSdk) 36'].fix === 'sdkmanager "platforms;android-36"');
assert.ok(table['JAVA_HOME 17 ou plus (plugin Android 8.9.0)'].ok === false && /\/j17/.test(table['JAVA_HOME 17 ou plus (plugin Android 8.9.0)'].fix));
assert.ok(table['JDK du projet (toolchain) 21'].ok === null && table['Gradle 8.11.1'].ok === true);
assert.ok(compareTools(want, { ...have, sdk: '', jdks: [], javaHome: '' }).filter((r) => r.ok === false).length === 2, 'ni JDK ni SDK : deux manques, sans détail inutile');
put(dir, 'gradle/libs.versions.toml', 'agp = "8.9.0"\ncompileSdk = "36"\n'); put(dir, 'gradle/wrapper/gradle-wrapper.properties', 'distributionUrl=x/gradle-8.11.1-all.zip'); g(dir, 'add', 'gradle');
mkdirSync(join(root, 'sdk/platforms/android-35'), { recursive: true }); mkdirSync(join(home, '.gradle/wrapper/dists/gradle-8.11.1-all'), { recursive: true });
const post = await codeOp({ op: 'check', dir }, () => ({ JAVA_HOME: '/nulle-part' }));
assert.ok(post.rows.some((r) => /compileSdk/.test(r.name) && r.wanted === '36' && r.ok === false && /35/.test(r.found)), 'SDK trouvé par local.properties');
assert.ok(post.rows.some((r) => r.name === 'Gradle' && r.ok === true) && !JSON.stringify(post).includes('secret-local') && /MANQUE/.test(checkText(post.rows)));

// ---------- Outils : rien ne passe sans la carte ----------
const hosted = []; globalThis.chrome.runtime = { connectNative: () => { const on = []; return { onMessage: { addListener: (cb) => on.push(cb) }, onDisconnect: { addListener() {} }, disconnect() {}, postMessage: ({ code }) => { hosted.push(code.op); codeOp(code).then((r) => ({ ok: true, ...r }), (e) => ({ ok: false, error: e.message })).then((r) => on.forEach((cb) => cb({ codeResult: r }))); } }; } };
const tools = codeTools((name) => name); const said = [];
const ctx = { settings: { code: { dir: projects } }, code: { list: () => openRepos('c1'), add: (r) => addRepo('c1', r), record: (p) => { said.push(p); return (x) => Object.assign(p, x); } } };
await assert.rejects(tools.code_read.run({ path: 'app/Main.kt' }, ctx), /aucun dépôt ouvert/);
await assert.rejects(tools.code_open.run({ repo: 'app' }, ctx), /pas été validé/);
const card = await tools.code_open.confirm({ repo: 'app' }, ctx);
assert.ok(card.action === 'Ouvrir' && card.fields[0].show() === dir);
assert.match(await tools.code_open.run({ repo: 'app', ...card.pin }, ctx), /Dépôt « app »[\s\S]*Tests en français/);
assert.strictEqual(await tools.code_open.confirm({ repo: 'APP' }, ctx), undefined, 'déjà ouvert : pas de seconde carte');
assert.match(await tools.code_read.run({ path: 'app/Main.kt', start: 2, lines: 1 }, ctx), /lignes 2 à 2 sur 3 :\n2\t  println/);
const change = { path: 'app/Main.kt', why: 'Plus poli', edits: [{ find: 'salut', replace: 'bonjour' }] };
await assert.rejects(tools.code_propose.run(change, ctx), /pas été validé/);
await assert.rejects(tools.code_propose.run({ ...change, decision: 'apply', validé: { decision: 'apply' } }, ctx), /pas été validé/, 'le modèle ne peut pas se valider lui-même');
const propose = async (decision, comment) => { const c = await tools.code_propose.confirm(change, ctx); if (decision) c.proposal.decide(decision, comment); return tools.code_propose.run({ ...change, ...c.pin }, ctx); };
await assert.rejects(propose(''), /pas été validé/);
assert.match(await propose('discuss', 'Et en anglais ? '), /« Et en anglais \? »/); assert.match(await propose('refuse'), /Refusé/);
assert.match(readFileSync(join(dir, 'app/Main.kt'), 'utf8'), /salut/);
assert.match(await propose('apply'), /Appliqué/); assert.match(readFileSync(join(dir, 'app/Main.kt'), 'utf8'), /bonjour/);
assert.deepStrictEqual(said.map((p) => p.status), ['wait', 'discuss', 'refused', 'applied']);
assert.match(codeNote({ code: said }), /app\/app\/Main\.kt, appliquée/); assert.strictEqual(codeNote({}), '');
await assert.rejects(tools.code_set_remote.check({ url: 'https://moi:jeton@x.fr/a.git' }, ctx), /identifiant/);
assert.ok(!JSON.stringify(store).includes('secret') && (await openRepos('c2')).length === 0);
assert.strictEqual(await addRepo('c1', { name: 'app', dir: '/ailleurs/app', url: '' }), 'ailleurs/app');
assert.strictEqual(codePrompt({}), '');
{ const { sessionPreamble } = await import('../../lib/acp.js'); const t = (c) => sessionPreamble(codePrompt({ experimental: { code: c } }, []), [], { shellWrite: true }); assert.ok(/Exception : [^.]*code_\*/.test(t(true)) && !/Exception/.test(t(false)), 'le terminal permis à la CLI ne contredit pas les outils de code'); }
 assert.match(codePrompt({ experimental: { code: true } }, []), /code_open[\s\S]*pas par ton terminal[\s\S]*plus haut dans cette conversation/, 'conversation commencée avant la fonction'); assert.match(codePrompt({ experimental: { code: true } }, await openRepos('c1')), /en binôme[\s\S]*app \(/);
assert.match(filesText(Array.from({ length: 900 }, (_, i) => `m${i % 3}/src/f${i}.kt`), 900), /m0\/src\/ : 300/);

// ---------- Message de l'hôte natif ----------
const reply = await new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '../../native/mia-host.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] }); let buf = Buffer.alloc(0);
  p.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { const n = buf.readUInt32LE(0); const m = JSON.parse(buf.subarray(4, 4 + n).toString()); buf = buf.subarray(4 + n); if (m.codeResult) { p.stdin.end(); resolve(m); } } });
  p.on('error', reject);
  const body = Buffer.from(JSON.stringify({ code: { op: 'open', dir } })); const head = Buffer.alloc(4); head.writeUInt32LE(body.length); p.stdin.write(Buffer.concat([head, body]));
});
assert.ok(reply.codeResult.ok && reply.codeResult.name === 'app');
console.log('Développer avec Mia : OK');
