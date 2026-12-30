// Développer avec Mia : compiler, tester, installer un paquet du SDK, lancer l'application et lire ses journaux (native/gradle.mjs,
// lib/coderun.js), avec un faux projet Android et un faux SDK.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeAndroid, LOGCAT, APP } from '../fixtures/fake-android.mjs';

if (process.platform === 'win32') { console.log('ignoré : faux outils en sh'); process.exit(0); }
const root = realpathSync(mkdtempSync(join(tmpdir(), 'mia-coderun-'))); const home = join(root, 'home'); mkdirSync(home);
process.env.HOME = home; for (const k of ['JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'GRADLE_USER_HOME']) delete process.env[k];
const { gradleOp, parseBuild, parseTests, appLog, lastCrash, maskSecrets, stopCode } = await import('../../native/gradle.mjs');
const { localTasks, commandText, buildText, buildSummary, runTools } = await import('../../lib/coderun.js');

// ---------- Lecture des sorties ----------
const p = parseBuild(`w: file:///p/a.kt:1:1 rien
e: file:///p/app/src/Mon%20Code.kt:12:5 Unresolved reference 'x'.
e: /p/app/Old.kt: (7, 3): Type mismatch
/p/app/J.java:9: error: cannot find symbol
/p/app/J.java:9: error: cannot find symbol
ERROR: /p/app/res/layout/a.xml:4:5-20: AAPT: error: attribute x not found.
https://exemple.fr: error: pas un fichier
> Task :app:compileDebugKotlin FAILED

* What went wrong:
Execution failed.

* Try:
`, '/p');
assert.deepStrictEqual(p.errors, [{ file: 'app/src/Mon Code.kt', line: 12, col: 5, message: "Unresolved reference 'x'." }, { file: 'app/Old.kt', line: 7, col: 3, message: 'Type mismatch' }, { file: 'app/J.java', line: 9, message: 'cannot find symbol' }, { file: 'app/res/layout/a.xml', line: 4, message: 'attribute x not found.' }]);
assert.ok(p.warnings === 1 && p.wrong === 'Execution failed.' && p.failed[0] === ':app:compileDebugKotlin');
const t = parseTests(['<testsuite><testcase name="a &gt; b" classname="x.y.T"><failure message="attendu &lt;1&gt;">boum\n\tat org.junit.A(A.java:1)\n\tat x.y.T.a(T.kt:5)</failure></testcase><testcase name="b" classname="x.y.T"/><testcase name="c" classname="x.y.T"><skipped/></testcase></testsuite>']);
assert.deepStrictEqual(t, { total: 3, skipped: 1, failures: [{ test: 'x.y.T.a > b', message: 'attendu <1>', at: ['x.y.T.a(T.kt:5)'] }] });
const rows = appLog(LOGCAT, APP).rows(); assert.ok(rows.length === 5 && !rows.some((r) => /privé/.test(r.text)), 'les autres applications ne sont pas lues');
assert.match(lastCrash(rows), /IllegalStateException: panier vide\n\tat .*PanierViewModel\.kt:12/);
assert.strictEqual(appLog(LOGCAT.replaceAll(APP, `${APP}.autre`), APP).rows().length, 0, 'un identifiant plus long est une autre application');
assert.strictEqual(maskSecrets('Authorization: Bearer abc.def', false), 'Authorization: Bearer •••');
assert.ok(!/s3cret/.test(maskSecrets('{"password":"s3cret"} access_token=s3cret', true)) && /password: String/.test(maskSecrets('password: String')));

// ---------- Ce que couvre l'accord pour la conversation ----------
for (const ok of [':app:compileDebugKotlin', 'testDebugUnitTest', ':a:b:assembleDebug', 'installDebug', 'lintDebug', 'clean']) assert.ok(localTasks([ok]), ok);
for (const no of ['publish', 'assembleRelease', 'assemble', 'build', 'bundleRelease', 'uploadCrashlytics', 'connectedDebugAndroidTest', 'uninstallAll', 'maTache', 'publishToMavenLocal']) assert.ok(!localTasks([no]), no);
assert.ok(!localTasks(['clean', 'publish']) && !localTasks([]));
assert.strictEqual(commandText({ tasks: ['test'], tests: ['*A*'], options: ['--info'] }), './gradlew test --tests "*A*" --info');

// ---------- Opérations ----------
const app = join(root, 'app'); const sdk = join(root, 'sdk'); const jdk = join(home, '.sdkman/candidates/java/17.0.9-tem'); mkdirSync(join(app, 'app/src'), { recursive: true });
fakeAndroid({ app, sdk, jdk }); const code = (s) => writeFileSync(join(app, 'app/src/Main.kt'), s); code('val a = 1\n');
execFileSync('git', ['-C', app, 'init', '-q']); execFileSync('git', ['-C', app, 'add', '-A']);
const said = []; const op = (o) => gradleOp({ dir: app, ...o }, () => ({}), (x) => said.push(x)); const calls = () => readFileSync(join(sdk, 'appels.log'), 'utf8');
for (const bad of [{ tasks: ['--init-script=x'] }, { tasks: ['a;b'] }, { tasks: [] }, { tasks: ['test'], options: ['-Pa=b'] }, { tasks: ['test'], tests: ['--x'] }]) await assert.rejects(op({ op: 'build', ...bad }), /invalide|non acceptée/);
let r = await op({ op: 'build', tasks: [':app:testDebugUnitTest'], tests: ['*Panier*'] });
assert.ok(r.done && r.warnings === 1 && r.tests.total === 2 && r.tests.skipped === 1 && r.jdk.chosen && r.jdk.version === '17.0.9', JSON.stringify(r));
assert.match(calls(), /args: :app:testDebugUnitTest --tests \*Panier\* --console=plain\njava: .*17\.0\.9-tem/); assert.ok(said.includes('démarrage de Gradle') && said.some((s) => /tâche, :app:preBuild/.test(s)));
assert.match(buildText(r, 'x'), /RÉUSSI[\s\S]*JDK 17\.0\.9 choisi[\s\S]*2 lancé/); assert.match(buildSummary(r).label, /^2 tests OK · /);
code('ROUGE'); r = await op({ op: 'build', tasks: ['testDebugUnitTest'] });
assert.ok(!r.done && r.tests.failed === 1 && r.tests.failures[0].at[0].includes('PanierTest.kt:14')); assert.match(buildSummary(r).label, /1 test sur 2 en échec/);
code('\n\nval b = ERREUR'); await new Promise((x) => setTimeout(x, 60)); r = await op({ op: 'build', tasks: ['testDebugUnitTest'] });
assert.deepStrictEqual(r.errors.map((e) => [e.file, e.line]), [['app/src/Main.kt', 3]]); assert.strictEqual(r.tests.total, 0, 'les résultats d’avant ne sont pas repris');
assert.match(buildText(r, 'x'), /ÉCHEC[\s\S]*app\/src\/Main\.kt:3[\s\S]*compileDebugKotlin/);
const log = await op({ op: 'log', filter: 'unresolved' }); assert.ok(log.total === 1 && log.lines.length > 1);
code('val a = 1\n');
const slow = op({ op: 'build', tasks: ['lent'] }); setTimeout(stopCode, 700); r = await slow; assert.ok(r.stopped && r.took < 10000 && buildSummary(r).status === 'stopped', 'arrêt pris en compte');

let d = await op({ op: 'device', action: 'list' }); assert.deepStrictEqual([d.devices, d.apps], [[{ serial: 'ABC123', state: 'device', model: 'Pixel 8' }], [{ id: APP, variant: 'debug' }]]);
await assert.rejects(op({ op: 'device', action: 'logs', app: 'com.banque.perso' }), /celles de ce projet/); await assert.rejects(op({ op: 'device', action: 'start', device: 'autre' }), /Aucun appareil/);
d = await op({ op: 'device', action: 'start' }); assert.ok(!d.alive && /panier vide/.test(d.crash));
writeFileSync(join(sdk, 'vivante'), ''); assert.ok((await op({ op: 'device', action: 'start', restart: true })).alive); assert.match(calls(), /force-stop fr\.exemple\.panier/);
d = await op({ op: 'device', action: 'logs', filter: 'total calculé' }); assert.ok(d.total === 1 && !JSON.stringify(d).includes('abc123secret') && !JSON.stringify(d).includes('privé'));
// En direct : seulement l'application, jetons masqués, plantage repéré ; arrêté, plus rien ne tourne. Et la compilation, suivie pendant qu'elle s'écrit.
const flow = []; const tail = gradleOp({ dir: app, op: 'device', action: 'tail' }, () => ({}), () => {}, (x) => flow.push(x)); for (let i = 0; i < 80 && !flow.some((x) => /total calculé/.test(x.text)); i++) await new Promise((x) => setTimeout(x, 50));
writeFileSync(join(sdk, 'plante'), ''); for (let i = 0; i < 80 && flow.filter((x) => x.crash).length < 4; i++) await new Promise((x) => setTimeout(x, 50)); stopCode(); const ended = await tail;
assert.ok(ended.ended && !ended.reason && /Pixel 8/.test(flow[0].source) && flow.filter((x) => x.crash).length === 4 && !JSON.stringify(flow).includes('privé') && !JSON.stringify(flow).includes('abc123secret'), JSON.stringify(flow.slice(-6))); assert.deepStrictEqual([flow.find((x) => /total calculé/.test(x.text)).level, flow.find((x) => /total calculé/.test(x.text)).at], ['D', '10:00:00']);
code('val a = ERREUR\n'); const made = []; const seen = gradleOp({ dir: app, op: 'tailBuild' }, () => ({}), () => {}, (x) => made.push(x)); await op({ op: 'build', tasks: ['compileDebugKotlin'] }); for (let i = 0; i < 80 && !made.some((x) => x.level === 'E'); i++) await new Promise((x) => setTimeout(x, 50)); stopCode(); await seen; assert.ok(made.some((x) => x.level === 'E' && /ERREUR/.test(x.text)) && made.some((x) => /^\$ \.\/gradlew compileDebugKotlin/.test(x.text))); code('val a = 1\n');
await assert.rejects(op({ op: 'sdk', packages: ['extras;x'] }), /invalide/); await op({ op: 'sdk', packages: ['platforms;android-36'] }); assert.ok(existsSync(join(sdk, 'platforms/android-36')));
assert.strictEqual(statSync(join(home, '.mia/code')).mode & 0o77, 0); assert.strictEqual(op({ op: 'read' }), null);

// ---------- Cartes ----------
const GRANT = Symbol('x'); const kept = []; const repo = { name: 'app', dir: app };
const tools = runTools((n) => n, { GRANT, repoOf: async () => repo, host: (o) => op(o) }); const ctx = { code: { record: (x) => { kept.push(x); return (y) => Object.assign(x, y); } }, progress() {} };
const free = await tools.code_run.confirm({ tasks: ['testDebugUnitTest'] }, ctx); const hard = await tools.code_run.confirm({ tasks: ['publish'] }, ctx);
assert.ok(free.trust && !hard.trust && !(await tools.code_run.confirm({ tasks: ['connectedDebugAndroidTest'] }, ctx)).trust && (await tools.code_logs.confirm({ source: 'app' }, ctx)).trust === free.trust);
assert.ok(!(await tools.code_install_sdk.confirm({ packages: ['emulator'] }, ctx)).trust);
for (const [n, a] of [['code_run', { tasks: ['clean'] }], ['code_app', { action: 'start' }], ['code_logs', { source: 'app' }], ['code_install_sdk', { packages: ['emulator'] }]]) await assert.rejects(tools[n].run(a, ctx), /non validé/, n);
assert.match(await tools.code_run.run({ tasks: ['testDebugUnitTest'], ...free.pin }, ctx), /RÉUSSI/); assert.ok(kept[0].kind === 'run' && kept[0].status === 'done');
console.log('Compiler et essayer : OK');
