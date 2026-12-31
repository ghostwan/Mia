// Développer avec Mia, iOS (native/xcode.mjs) : lecture des sorties d'Apple, choix du projet et de l'appareil, et parcours avec de faux
// xcodebuild et xcrun. Le vrai Xcode est essayé par tests/macos/ios.mjs (workflow « iOS »).
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'mia-codeios-'))); const home = join(root, 'home'); mkdirSync(home); process.env.HOME = home;
const { parseXcode, readCrash, simulators, phones, xcodeProjects, prepareSteps, schemesOnDisk, swiftPackages, whyPackages, missingSim, xcodeOp } = await import('../../native/xcode.mjs');
const { runTools, xcodeText, buildText } = await import('../../lib/coderun.js');
const put = (dir, f, t, mode) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); if (mode) chmodSync(join(dir, f), mode); };

// ---------- Sorties ----------
const p = parseXcode(`/p/App/A.swift:10:5: error: cannot find 'x' in scope
/p/App/A.swift:10:5: error: cannot find 'x' in scope
/p/App/B.swift:2:1: warning: inutile
Test Case '-[AppTests.T testA]' started.
/p/T/T.swift:5: error: -[AppTests.T testA] : XCTAssertEqual failed: ("3") is not equal to ("4")
Test Case '-[AppTests.T testA]' failed (0.1 seconds).
Test case 'T.testB()' passed on 'Clone 1 of iPhone 16 - App (123)' (0.0 seconds)
◇ Test moderne() started.
✘ Test moderne() recorded an issue at T.swift:8:43: Expectation failed: (1 → 1) == 2
✘ Test moderne() failed after 0.001 seconds with 1 issue.
✔ Test "avec un nom" passed after 0.001 seconds.
✘ Test run with 2 tests failed after 0.003 seconds with 1 issue.
xcodebuild: error: Unable to find a device`, '/p');
assert.deepStrictEqual(p.errors, [{ file: 'App/A.swift', line: 10, col: 5, message: "cannot find 'x' in scope" }]); assert.ok(p.warnings === 1 && /Unable to find/.test(p.wrong));
assert.deepStrictEqual([p.tests.total, p.tests.failed, p.tests.failures.map((f) => [f.test, f.at[0]])], [4, 2, [['AppTests.T.testA', 'T/T.swift:5'], ['moderne', 'T.swift:8']]]);
assert.strictEqual(parseXcode('/var/x/App/A.swift:1:2: error: raté', '/private/var/x').errors[0].file, 'App/A.swift');
assert.match(parseXcode("error: Signing for \"App\" requires a development team.").wrong, /Première fois : ouvrir le projet dans Xcode/);
const ips = `{"bundleID":"fr.exemple.App","app_name":"App"}\n${JSON.stringify({ procName: 'App', exception: { type: 'EXC_BREAKPOINT', signal: 'SIGTRAP' }, asi: { 'libswiftCore.dylib': ['App/A.swift:12: Fatal error: panier vide'] }, faultingThread: 0, threads: [{ frames: [{ imageIndex: 0, symbol: '_assertionFailure' }, { imageIndex: 1, symbol: 'PanierVue.total()', sourceFile: 'A.swift', sourceLine: 12 }] }], usedImages: [{ name: 'libswiftCore.dylib' }, { name: 'App.debug.dylib' }] })}`;
assert.ok(readCrash(ips).app === 'fr.exemple.App' && /EXC_BREAKPOINT[\s\S]*panier vide[\s\S]*code de l’application :\n  App\.debug\.dylib PanierVue\.total\(\) \(A\.swift:12\)/.test(readCrash(ips).text)); assert.strictEqual(readCrash('illisible'), null);
const sims = { devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-17-5': [{ udid: 'VIEUX-0001', name: 'iPhone 15', state: 'Shutdown', isAvailable: true }], 'com.apple.CoreSimulator.SimRuntime.iOS-18-10': [{ udid: 'IPAD-00001', name: 'iPad Air', state: 'Shutdown' }, { udid: 'NEUF-00001', name: 'iPhone 16', state: 'Shutdown' }], 'com.apple.CoreSimulator.SimRuntime.watchOS-11-0': [{ udid: 'MONTRE-01', name: 'Watch', state: 'Booted' }] } };
assert.deepStrictEqual(simulators(sims).map((s) => s.serial), ['NEUF-00001', 'IPAD-00001', 'VIEUX-0001']);
const phone = { identifier: 'CORE-00001', hardwareProperties: { udid: '00008110-0001', platform: 'iOS', marketingName: 'iPhone 15' }, deviceProperties: { name: 'iPhone d’Alice', osVersionNumber: '18.1', developerModeStatus: 'enabled' }, connectionProperties: { pairingState: 'paired', tunnelState: 'disconnected' } };
assert.strictEqual(phones({ result: { devices: [phone] } })[0].state, 'device'); assert.match(phones({ result: { devices: [{ ...phone, deviceProperties: { developerModeStatus: 'disabled' } }] } })[0].state, /mode développeur/);

// ---------- Projet ----------
const app = join(root, 'app'); put(app, 'ios/App.xcodeproj/project.pbxproj', 'IPHONEOS_DEPLOYMENT_TARGET = 17.0;'); put(app, 'ios/App.xcodeproj/project.xcworkspace/contents.xcworkspacedata', ''); put(app, 'ios/Podfile', ''); put(app, 'ios/Podfile.lock', 'v2'); put(app, 'ios/Pods/Manifest.lock', 'v1'); put(app, 'ios/Pods/Pods.xcodeproj/project.pbxproj', ''); put(app, 'Gemfile', "gem 'cocoapods'"); put(app, 'ios/App.xcworkspace/contents.xcworkspacedata', '');
execFileSync('git', ['-C', app, 'init', '-q']);
assert.deepStrictEqual([xcodeProjects(app).workspaces, xcodeProjects(app).projects], [['ios/App.xcworkspace'], ['ios/App.xcodeproj']]);
assert.deepStrictEqual(prepareSteps(app), [{ dir: '.', cmd: ['bundle', 'install'] }, { dir: 'ios', cmd: ['bundle', 'exec', 'pod', 'install'] }]);
if (process.platform === 'win32') { console.log('iOS : lecture OK (faux Xcode en sh, ignoré)'); process.exit(0); }

// Vu sur un vrai Mac (30/12/2026) : paquets Swift absents et VPN coupé, « xcodebuild -list » échoue. Les schémas se lisent sur le disque.
const spm = join(root, 'spm'); put(spm, 'App.xcworkspace/contents.xcworkspacedata', '<FileRef location = "group:App/App.xcodeproj"></FileRef><FileRef location = "group:Pods/Pods.xcodeproj"></FileRef>'); put(spm, 'App/App.xcodeproj/project.pbxproj', 'repositoryURL = "https://git.corp.invalid/ios/kit.git";'); put(spm, 'App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme', ''); put(spm, 'App/App.xcodeproj/xcshareddata/xcschemes/App Dev.xcscheme', ''); put(spm, 'App.xcworkspace/xcshareddata/swiftpm/Package.resolved', '{"pins":[{"location" : "git@git.corp.invalid:ios/log.git"}]}'); execFileSync('git', ['-C', spm, 'init', '-q']);
assert.deepStrictEqual(schemesOnDisk(spm, 'App.xcworkspace'), ['App', 'App Dev']); assert.deepStrictEqual(swiftPackages(spm), ['https://git.corp.invalid/ios/kit.git', 'git@git.corp.invalid:ios/log.git']);
assert.deepStrictEqual(prepareSteps(spm), [{ dir: '.', cmd: ['xcodebuild', '-resolvePackageDependencies', '-workspace', 'App.xcworkspace', '-scheme', 'App'] }]);
const stale = "fatal: cannot change to '/Users/x/Library/Caches/org.swift.swiftpm/repositories/kit-1a2b': No such file or directory";
assert.match(whyPackages('ssh: Could not resolve hostname git.corp'), /VPN/); assert.match(whyPackages(stale), /prepare/); assert.match(parseXcode(`xcodebuild: error: Could not resolve package dependencies:\n  ${stale}`).wrong, /repositories[\s\S]*prepare/);
// ---------- Faux Xcode ----------
const bin = join(root, 'bin'); const log = join(root, 'appels.log'); const built = join(root, 'built/App.app'); mkdirSync(built, { recursive: true });
put(bin, 'xcodebuild', `#!/bin/sh
echo "xcodebuild $*" >> "${log}"
case "$*" in
  -version) echo "Xcode 16.2"; echo "Build version X";;
  *-resolvePackageDependencies*) case "$*" in *-disablePackageRepositoryCache*) echo "Fetching kit";; *) echo "${stale}"; exit 74;; esac;;
  *-downloadPlatform*) echo "Downloading iOS 26.2 Simulator: 42.5%"; sleep 1;;
  *-list*) echo "Resolve Package Graph"; echo '{"workspace":{"name":"App","schemes":["App","AppTests","Pods-App"]}}';;
  *-showBuildSettings*) echo '[{"buildSettings":{"WRAPPER_EXTENSION":"app","PRODUCT_BUNDLE_IDENTIFIER":"fr.exemple.App","TARGET_BUILD_DIR":"${dirname(built)}","WRAPPER_NAME":"App.app","EXECUTABLE_NAME":"App"}}]'; echo "xcodebuild[1:2] [MT] avertissement" >&2;;
  *" build "*) if [ -f "${root}/macro" ]; then case "$*" in *-skipMacroValidation*) ;; *) echo 'error: Macro “Reducer” from package “kit” must be enabled before it can be used (in target)'; exit 65;; esac; fi; echo "SwiftCompile normal arm64 /p/A.swift (in target 'App' from project 'App')"; [ -f "${root}/casse" ] && { echo "${app}/ios/A.swift:3:9: error: raté"; exit 65; }; echo "** BUILD SUCCEEDED **";;
esac
exit 0
`, 0o755);
put(bin, 'xcrun', `#!/bin/sh
echo "xcrun $*" >> "${log}"
case "$*" in
  "simctl list -j") echo '${JSON.stringify({ runtimes: [{ identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-26-2', isAvailable: true, supportedDeviceTypes: [{ name: 'iPhone 17', identifier: 'type.17' }, { name: 'iPhone 9', identifier: 'type.9' }, { name: 'iPad', identifier: 'type.ipad' }] }] })}';;
  "simctl create"*) rm -f "${root}/vide"; echo NEUF-00001;;
  "simctl list"*) [ -f "${root}/vide" ] && { echo '{"devices":{}}'; exit 0; }; echo "2026 avertissement" >&2; echo '${JSON.stringify(sims)}';;
  "devicectl list"*) while [ $# -gt 0 ]; do [ "$1" = --json-output ] && echo '${JSON.stringify({ result: { devices: [phone] } })}' > "$2"; shift; done;;
  *"launchctl list"*) [ -f "${root}/processus" ] && cat "${root}/processus";;
  *"simctl launch"*) [ -f "${root}/muet" ] && exit 0; echo "fr.exemple.App: $$"; echo "bonjour token=abc123secret"; if [ -f "${root}/plante" ]; then mkdir -p "$HOME/Library/Logs/DiagnosticReports"; cp "${root}/plante" "$HOME/Library/Logs/DiagnosticReports/App-1.ips"; exit 0; fi; exec sleep 30;;
  *"devicectl device process launch"*) echo "Launched application with fr.exemple.App bundle identifier."; echo "Fatal error: sur le téléphone"; exit 1;;
  *"log show"*) echo "Timestamp"; echo "2026-12-30 10:00:00.000 E  App[1:2] [fr.exemple.App:x] oups";;
esac
exit 0
`, 0o755);
put(bin, 'open', '#!/bin/sh\nexit 0\n', 0o755); process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
const said = []; const op = (o) => xcodeOp({ dir: app, ...o }, () => ({}), (t) => said.push(t)); const calls = () => execFileSync('cat', [log]).toString();
assert.strictEqual(op({ op: 'device', action: 'list' }), null, 'sans platform ios : côté Android'); assert.deepStrictEqual(await op({ op: 'platform' }), { android: false, ios: true });
const rows = (await op({ op: 'check' })).rows; const row = (n) => rows.find((r) => r.name === n); assert.ok(row('Xcode').ok && row('Simulateur iOS').ok && row('Dépendances CocoaPods').ok === false && row('Dépendances CocoaPods').found === 'en retard' && /iPhone d’Alice/.test(row('iPhone').found));
await assert.rejects(op({ op: 'device', platform: 'ios', action: 'start' }), /Aucune application construite/); await assert.rejects(op({ op: 'xcode', action: 'build', scheme: '-exportArchive' }), /Schéma inconnu/); await assert.rejects(op({ op: 'xcode', action: 'test', tests: ['-x'] }), /invalide/); await assert.rejects(op({ op: 'xcode', action: 'build', configuration: '--x' }), /invalide/);
await assert.rejects(op({ op: 'xcode', action: 'prepare', steps: [['rm']] }), /a changé/);
let r = await op({ op: 'xcode', action: 'build' }); assert.ok(r.done && r.scheme === 'App' && r.serial === 'NEUF-00001' && said.includes('compilation de A.swift')); assert.match(calls(), /-workspace ios\/App\.xcworkspace -scheme App -destination id=NEUF-00001 build/);
let s = await op({ op: 'device', platform: 'ios', action: 'start' }); assert.ok(s.alive && s.app === 'fr.exemple.App', JSON.stringify(s));
let l = await op({ op: 'device', platform: 'ios', action: 'logs' }); assert.ok(l.alive && /bonjour/.test(l.lines.join()) && /oups/.test(l.lines.join()) && !/abc123secret/.test(l.lines.join()));
try { process.kill(Number(/fr\.exemple\.App: (\d+)/.exec(execFileSync('sh', ['-c', `cat "${home}"/.mia/code/*.console`]).toString())[1])); } catch { /* finie */ }
writeFileSync(join(root, 'plante'), ips); s = await op({ op: 'device', platform: 'ios', action: 'start' }); assert.ok(!s.alive && /panier vide/.test(s.crash), JSON.stringify(s)); rmSync(join(root, 'plante'));
await op({ op: 'xcode', action: 'build', device: '00008110-0001' }); s = await op({ op: 'device', platform: 'ios', action: 'start', device: '00008110-0001' }); assert.ok(!s.alive && /sur le téléphone/.test(s.crash)); assert.match(calls(), /devicectl device install app --device CORE-00001/);
writeFileSync(join(root, 'casse'), ''); r = await op({ op: 'xcode', action: 'build' }); assert.deepStrictEqual([r.done, r.errors[0].file, r.errors[0].line], [false, 'ios/A.swift', 3]);

const inSpm = (o) => xcodeOp({ dir: spm, ...o }, () => ({}), (t) => said.push(t)); const look = await inSpm({ op: 'xcode', action: 'info' }); assert.deepStrictEqual([look.schemes, look.steps.length, look.note], [['App', 'App Dev'], 1, '']);
assert.ok((await inSpm({ op: 'check' })).rows.some((x) => x.name === 'Paquets Swift' && x.ok === false && /git\.corp\.invalid/.test(x.found) && /VPN/.test(x.fix))); assert.ok((await inSpm({ op: 'xcode', action: 'prepare', steps: look.steps })).ran.length === 1); assert.match(calls(), /-scheme App -disablePackageRepositoryCache/, 'cache incomplet : refait sans lui');
assert.ok((await inSpm({ op: 'xcode', action: 'simulator' })).sims.length && said.includes('42.5 %'));
// Vu sur un vrai Mac (31/12/2026) : système installé sans appareil, macros à accepter, numéro de l'application jamais lu.
assert.strictEqual(missingSim({ runtimes: [] }, []), null); writeFileSync(join(root, 'vide'), '');
{ const row = (await op({ op: 'check' })).rows.find((x) => x.name === 'Simulateur iOS'); assert.ok(row.ok === false && /26\.2 installé, aucun appareil/.test(row.found) && !/Go/.test(row.fix)); }
await assert.rejects(op({ op: 'xcode', action: 'build' }), /aucun iPhone simulé n'est créé/);
const simTools = runTools((n) => n, { GRANT: 'g', repoOf: async () => ({ name: 'app', dir: app }), host: op }); const simCtx = { code: { record: () => () => {} } };
{ const c = await simTools.code_xcode.confirm({ action: 'simulator' }, simCtx); assert.ok(c.action === 'Créer' && /create "iPhone 17" type\.17/.test(c.fields[0].show())); assert.match(await simTools.code_xcode.run({ action: 'simulator', ...c.pin }, simCtx), /iPhone 16/); assert.match(calls(), /simctl create iPhone 17 type\.17 com\.apple\.CoreSimulator\.SimRuntime\.iOS-26-2/); }
rmSync(join(root, 'casse')); writeFileSync(join(root, 'macro'), ''); r = await op({ op: 'xcode', action: 'build' }); assert.deepStrictEqual(r.macros, ['Reducer (paquet kit)']); assert.match(buildText(r, 'x'), /macros: true/);
{ const c = await simTools.code_xcode.confirm({ action: 'build', macros: true }, simCtx); assert.ok(!c.trust && c.fields[0].show() === 'Reducer (paquet kit)'); assert.match(await simTools.code_xcode.run({ action: 'build', ...c.pin }, simCtx), /RÉUSSI/); }
assert.ok(!(await op({ op: 'xcode', action: 'build' })).done, 'sans versions retenues : accord non gardé'); put(app, 'ios/App.xcworkspace/xcshareddata/swiftpm/Package.resolved', 'v1'); await op({ op: 'xcode', action: 'build', macros: true }); assert.ok((await op({ op: 'xcode', action: 'build' })).done); put(app, 'ios/App.xcworkspace/xcshareddata/swiftpm/Package.resolved', 'v2'); assert.ok(!(await op({ op: 'xcode', action: 'build' })).done, 'paquets changés : redemandé'); rmSync(join(root, 'macro'));
await assert.rejects(simTools.code_xcode.confirm({ action: 'build', macros: true }, simCtx).then(async () => { await op({ op: 'xcode', action: 'build' }); return simTools.code_xcode.confirm({ action: 'build', macros: true }, simCtx); }), /refusé aucune macro/);
writeFileSync(join(root, 'muet'), ''); const listed = (pid) => writeFileSync(join(root, 'processus'), `PID\tStatus\tLabel\n${pid}\t0\tUIKitApplication:fr.exemple.App[6a][rb-legacy]\n`);
listed(4321); const quick = Date.now(); s = await op({ op: 'device', platform: 'ios', action: 'start', device: 'NEUF-00001' }); assert.ok(s.alive, 'le simulateur dit qu’elle tourne'); assert.ok(Date.now() - quick < 15000); l = await op({ op: 'device', platform: 'ios', action: 'logs' }); assert.ok(l.alive && /console/.test(l.notes.join()));
listed('-'); l = await op({ op: 'device', platform: 'ios', action: 'logs' }); assert.ok(!l.alive); 
for (const f of readdirSync(join(home, 'Library/Logs/DiagnosticReports'))) rmSync(join(home, 'Library/Logs/DiagnosticReports', f)); listed('-'); s = await op({ op: 'device', platform: 'ios', action: 'start', device: 'NEUF-00001' }); assert.ok(!s.alive && !s.crash && s.said !== undefined); rmSync(join(root, 'muet')); rmSync(join(root, 'processus')); assert.ok(!(await op({ op: 'device', platform: 'ios', action: 'logs' })).alive, 'numéro jamais lu : pas « en cours »'); writeFileSync(join(root, 'casse'), '');
// ---------- Cartes ----------
const GRANT = Symbol('x'); const kept = []; const tools = runTools((n) => n, { GRANT, repoOf: async () => ({ name: 'app', dir: app }), host: op }); const ctx = { code: { record: (x) => { kept.push(x); return (y) => Object.assign(x, y); } } };
const run = await tools.code_xcode.confirm({ action: 'run' }, ctx); assert.ok(run.trust && !(await tools.code_xcode.confirm({ action: 'build', configuration: 'Release' }, ctx)).trust);
const prep = await tools.code_xcode.confirm({ action: 'prepare' }, ctx); assert.ok(!prep.trust && prep.fields[0].show() === 'bundle install\nbundle exec pod install'); assert.strictEqual(await tools.code_xcode.confirm({ action: 'info' }, ctx), undefined);
await assert.rejects(tools.code_xcode.run({ action: 'run' }, ctx), /non validé/); assert.match(await tools.code_xcode.run({ action: 'run', ...run.pin }, ctx), /ÉCHEC[\s\S]*ios\/A\.swift:3/); assert.strictEqual(kept[0].status, 'failed');
assert.match(await tools.code_app.run({ action: 'list' }, ctx), /iPhone d’Alice[\s\S]*iPhone 16, iOS 18\.10/); assert.strictEqual(xcodeText({ action: 'test', tests: ['A/B'] }), 'xcodebuild test -only-testing:A/B');
console.log('iOS : OK'); process.exit(0);
