// Développer avec Mia, iOS : vrai Xcode et vrai simulateur, sur une machine macOS (.github/workflows/macos.yml). Projet généré par
// XcodeGen : préparation, compilation, erreur à sa ligne, tests (XCTest et Swift Testing), lancement, journaux, plantage.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { codeOp } from '../../native/code.mjs';
import { checkText } from '../../lib/code.js';
import { buildText } from '../../lib/coderun.js';
const { xcodeOp } = await import('../../native/xcode.mjs'); const { gradleOp } = await import('../../native/gradle.mjs');

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mia-ios-'))); const put = (f, t) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); };
put('project.yml', `name: Panier
options: { bundleIdPrefix: fr.exemple, deploymentTarget: { iOS: "17.0" } }
settings: { SWIFT_VERSION: "5.0", GENERATE_INFOPLIST_FILE: YES, CODE_SIGNING_ALLOWED: NO }
targets:
  Panier: { type: application, platform: iOS, sources: [Panier] }
  PanierTests: { type: bundle.unit-test, platform: iOS, sources: [PanierTests], dependencies: [{ target: Panier }] }
schemes:
  Panier: { build: { targets: { Panier: all } }, test: { targets: [PanierTests] } }
`);
const app = (more = '', body = 'Text("Panier")') => `import SwiftUI
import OSLog
let journal = Logger(subsystem: "fr.exemple.panier", category: "total")
func total(_ prix: [Int]) -> Int { prix.reduce(0, +) }
@main struct PanierApp: App {
  init() {
    print("bonjour depuis print, token=abc123secret")
    journal.notice("total calculé \\(total([1, 2]))")
    NSLog("bonjour depuis NSLog")
    ${more}
  }
  var body: some Scene { WindowGroup { ${body} } }
}
`;
put('Panier/PanierApp.swift', app());
const tests = (n) => `import XCTest
import Testing
@testable import Panier
final class TotalTests: XCTestCase {
  func testTotal() { XCTAssertEqual(total([1, 2]), ${n}) }
  func testVide() { XCTAssertEqual(total([]), 0) }
}
@Test("total avec Swift Testing") func moderne() { #expect(total([2, 2]) == ${n + 1}) }
`;
put('PanierTests/TotalTests.swift', tests(3)); execFileSync('git', ['-C', dir, 'init', '-q']);

let since = 0; const steps = []; const op = (o) => xcodeOp({ dir, ...o }, () => ({}), (t) => { if (steps.at(-1) !== t) { steps.push(t); since = Date.now(); console.log('  …', t); } }); const time = Date.now(); const mark = (t) => console.log(`\n== ${t} (${Math.round((Date.now() - time) / 1000)} s)`);
mark('préparation'); let i = await op({ op: 'xcode', action: 'info' }); assert.deepStrictEqual(i.steps, [['xcodegen', 'generate']]); await op({ op: 'xcode', action: 'prepare', steps: i.steps });
i = await op({ op: 'xcode', action: 'info' }); assert.deepStrictEqual(i.schemes, ['Panier'], i.note);
assert.deepStrictEqual(await op({ op: 'platform' }), { android: false, ios: true });
mark('poste'); console.log(checkText((await op({ op: 'check' })).rows)); const l = await op({ op: 'device', platform: 'ios', action: 'list' }); console.log(l.avds.slice(0, 4), l.devices);
assert.ok(!(await op({ op: 'check' })).rows.some((x) => x.name === 'Simulateur iOS' && x.ok !== true), 'simulateurs vus par la vérification du poste');
mark('système installé, aucun appareil'); execFileSync('xcrun', ['simctl', 'delete', 'all'], { stdio: 'inherit' }); const none = (await op({ op: 'check' })).rows.find((x) => x.name === 'Simulateur iOS'); console.log(none); assert.match(none.found, /aucun appareil créé/);
const look = await op({ op: 'xcode', action: 'simulators' }); console.log(look); assert.ok(look.create); console.log(await op({ op: 'xcode', action: 'create', create: look.create }));
mark('clé SSH'); const key = await codeOp({ op: 'hostKey', url: 'git@github.com:ghostwan/Mia.git' }).catch((e) => ({ error: e.message })); console.log(key);
assert.ok(key.known || key.keys?.some((x) => x.includes('SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU')), 'empreinte publiée par GitHub');
mark('compilation'); let r = await op({ op: 'xcode', action: 'build', macros: true }); assert.ok(r.done && !r.note, r.note || r.tail); r = await op({ op: 'xcode', action: 'build' }); console.log(buildText(r, 'build')); assert.ok(r.done);
mark('lancement'); let s = await op({ op: 'device', platform: 'ios', action: 'start' }); const took = Date.now() - since; console.log(took, s, readFileSync(join(homedir(), '.mia/code', execFileSync('ls', [join(homedir(), '.mia/code')]).toString().split('\n').find((n) => n.endsWith('.console'))), 'utf8')); console.log(execFileSync('sh', ['-c', 'xcrun simctl spawn booted launchctl list | grep -e PID -e exemple']).toString()); assert.ok(s.alive); assert.ok(took < 60_000, `lancement en ${took} ms`);
await new Promise((x) => setTimeout(x, 3000));
let j = await op({ op: 'device', platform: 'ios', action: 'logs' }); console.log(j.lines.join('\n')); const text = j.lines.join('\n');
assert.ok(j.alive && !j.crash); assert.match(text, /bonjour depuis print/); assert.match(text, /total calculé 3/); assert.match(text, /bonjour depuis NSLog/); assert.ok(!text.includes('abc123secret'));
mark('photo et vidéo de l’écran'); { const { captureOp, finishCapture } = await import('../../native/capture.mjs'); const seen = []; const shoot = (o) => captureOp({ op: 'capture', platform: 'ios', dir, ...o }, () => ({}), () => {}, (x) => seen.push(x));
  const photo = await shoot({}); console.log(photo); assert.ok(photo.size > 10_000); const film = shoot({ video: true }); const t = setInterval(() => { if (seen.some((x) => x.rec)) { clearInterval(t); setTimeout(() => execFileSync('xcrun', ['simctl', 'ui', 'booted', 'appearance', 'dark']), 1000); setTimeout(finishCapture, 5000); } }, 100);
  const v = await film; console.log(v); assert.ok(v.size > 5_000 && v.seconds >= 4 && v.seconds < 30); console.log(execFileSync('mdls', ['-name', 'kMDItemContentType', join(homedir(), '.mia/captures', v.file)]).toString()); }
mark('plantage'); put('Panier/PanierApp.swift', app('let vide: [Int] = []; journal.error("avant le plantage"); if total([]) == 0 { fatalError("panier vide \\(vide.count)") }'));
r = await op({ op: 'xcode', action: 'build' }); assert.ok(r.done); s = await op({ op: 'device', platform: 'ios', action: 'start' }); console.log(s.crash);
assert.ok(!s.alive); assert.match(s.crash, /panier vide/); assert.match(s.crash, /PanierApp\.swift:10/);
j = await op({ op: 'device', platform: 'ios', action: 'logs', level: 'E' }); console.log(j.lines.join('\n'), '\n--', j.alive, '\n--', j.crash, '\n--', execFileSync('sh', ['-c', 'xcrun simctl spawn booted launchctl list | grep exemple; ls -la ~/Library/Logs/DiagnosticReports || true']).toString()); assert.ok(!j.alive && /panier vide/.test(j.crash)); assert.match(j.lines.join('\n'), /avant le plantage/);
mark('erreur de compilation'); put('Panier/PanierApp.swift', app('inconnu()')); r = await op({ op: 'xcode', action: 'build' }); console.log(buildText(r, 'build')); assert.ok(!r.done); assert.deepStrictEqual(r.errors.map((e) => [e.file, e.line]), [['Panier/PanierApp.swift', 10]]);
const g = await gradleOp({ op: 'log', dir, filter: 'inconnu' }, () => ({}), () => {}); assert.ok(g.total > 0);
mark('tests'); put('Panier/PanierApp.swift', app()); r = await op({ op: 'xcode', action: 'test' }); console.log(buildText(r, 'test')); if (!r.done) console.log(r.tail); assert.ok(r.done); assert.strictEqual(r.tests.total, 3);
put('PanierTests/TotalTests.swift', tests(4)); r = await op({ op: 'xcode', action: 'test' }); console.log(buildText(r, 'test')); console.log(readFileSync(join(homedir(), '.mia/code', execFileSync('ls', [join(homedir(), '.mia/code')]).toString().split('\n').find((n) => n.endsWith('.log'))), 'utf8').split('\n').filter((x) => /[Tt]est|issue/.test(x)).slice(-25).join('\n'));
assert.ok(!r.done && r.tests.failed === 2 && r.tests.total === 3); assert.ok(r.tests.failures.some((f) => /TotalTests\.testTotal/.test(f.test) && /TotalTests\.swift:5/.test(f.at[0])));
r = await op({ op: 'xcode', action: 'test', tests: ['PanierTests/TotalTests/testVide'] }); assert.ok(r.done && r.tests.total === 1);
console.log('\niOS : OK'); process.exit(0);
