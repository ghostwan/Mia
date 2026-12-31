// Développer avec Mia : photo et vidéo de l'écran d'un appareil (native/capture.mjs, lib/codecapture.js), avec de faux adb et simctl.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fakeAndroid } from '../fixtures/fake-android.mjs';

if (process.platform === 'win32') { console.log('ignoré : faux outils en sh'); process.exit(0); }
const root = realpathSync(mkdtempSync(join(tmpdir(), 'mia-capture-'))); const home = join(root, 'home'); mkdirSync(home);
process.env.HOME = home; for (const k of ['JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT']) delete process.env[k];
const { captureOp, captureName, finishCapture } = await import('../../native/capture.mjs'); const { stopCode } = await import('../../native/gradle.mjs');
const { captureTools, clock, recording } = await import('../../lib/codecapture.js'); const { codeNote } = await import('../../lib/code.js');
const { mrTools } = await import('../../lib/codemr.js');

assert.strictEqual(captureName('/x/Mon appli é', true, new Date(2026, 0, 2, 3, 4, 5)), 'Monapplie-2026-01-02-03h04-05.mp4'); assert.strictEqual(clock(125), '2:05');

const app = join(root, 'app'); const sdk = join(root, 'sdk'); fakeAndroid({ app, sdk, jdk: join(home, '.sdkman/candidates/java/17') }); execFileSync('git', ['-C', app, 'init', '-q']);
const folder = join(home, '.mia/captures'); const calls = () => readFileSync(join(sdk, 'appels.log'), 'utf8');
const op = (o, emit = Object.assign(() => {}, { data() {} }), dir = app) => captureOp({ dir, ...o }, () => ({}), () => {}, emit);
const until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => { setTimeout(r, 50); }); assert.ok(f(), String(f)); };

// ---------- Android ----------
let r = await op({ op: 'capture', platform: 'android' }); assert.ok(/^app-.*\.png$/.test(r.file) && r.device === 'Pixel 8' && r.size > 50, JSON.stringify(r));
assert.strictEqual(readFileSync(join(folder, r.file)).subarray(1, 4).toString(), 'PNG'); assert.strictEqual(statSync(folder).mode & 0o77, 0);
const parts = []; await op({ op: 'captureRead', file: r.file }, Object.assign(() => {}, { data: (b) => parts.push(Buffer.from(b, 'base64')) })); assert.deepStrictEqual(Buffer.concat(parts), readFileSync(join(folder, r.file)));
for (const bad of ['../../.ssh/id_rsa', '/etc/passwd', 'a/b.png', '']) await assert.rejects(op({ op: 'captureRead', file: bad }), /invalide/);
await assert.rejects(op({ op: 'captureRead', file: 'ailleurs.png' }), /pas sur cet ordinateur/);

let seen = []; const film = () => { seen = []; return op({ op: 'capture', platform: 'android', video: true }, (x) => seen.push(x)); };
let going = film(); await until(() => seen.some((x) => x.rec)); finishCapture(); r = await going;
assert.ok(/\.mp4$/.test(r.file) && r.seconds === 0 && !r.full && readFileSync(join(folder, r.file), 'utf8').includes('moov')); assert.match(calls(), /screenrecord --time-limit 180 --bit-rate 4000000/); assert.match(calls(), /kill -2 5151/); assert.match(calls(), /rm -f \/data\/local\/tmp\/mia-capture-\d+\.mp4/);
writeFileSync(join(sdk, 'sans-video'), ''); await assert.rejects(film(), /ne filme pas[\s\S]*output buffers/); rmSync(join(sdk, 'sans-video'));
const kept = readdirSync(folder).length; going = film(); await until(() => seen.some((x) => x.rec)); stopCode(); assert.ok((await going).stopped); assert.strictEqual(readdirSync(folder).length, kept, 'coupée net : rien n’est gardé'); rmSync(join(sdk, 'filme'), { force: true });

// ---------- iOS ----------
const bin = join(root, 'bin'); mkdirSync(bin); const ios = join(root, 'ios'); mkdirSync(join(ios, 'App.xcodeproj'), { recursive: true }); execFileSync('git', ['-C', ios, 'init', '-q']);
const sims = (state) => JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-18-1': [{ udid: 'AAAA-1111', name: 'iPhone 16', state, isAvailable: true }] } });
const phone = JSON.stringify({ result: { devices: [{ identifier: 'CORE-1', hardwareProperties: { platform: 'iOS', udid: '00008130-00ABCDEF' }, connectionProperties: { pairingState: 'paired' }, deviceProperties: { name: 'iPhone' } }] } });
writeFileSync(join(bin, 'xcodebuild'), '#!/bin/sh\necho "Xcode 16.2"\n', { mode: 0o755 });
writeFileSync(join(bin, 'xcrun'), `#!/bin/sh
echo "$*" >> "${root}/xcrun.log"; for f in "$@"; do :; done
case "$*" in
  "simctl list"*) cat "${root}/sims.json";;
  "devicectl list"*) while [ $# -gt 0 ]; do [ "$1" = --json-output ] && echo '${phone}' > "$2"; shift; done;;
  *screenshot*) echo image > "$f";;
  *recordVideo*) trap 'printf "ftyp moov" > "$f"; exit 0' INT; echo "Recording started" >&2; while :; do sleep 0.1; done;;
esac
`, { mode: 0o755 }); process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
const iosOp = (o, emit) => op({ op: 'capture', platform: 'ios', ...o }, emit, ios);
writeFileSync(join(root, 'sims.json'), sims('Shutdown')); await assert.rejects(iosOp({}), /éteint/); writeFileSync(join(root, 'sims.json'), sims('Booted'));
await assert.rejects(iosOp({ device: '00008130-00ABCDEF' }), /QuickTime/); r = await iosOp({}); assert.ok(/^ios-.*png$/.test(r.file) && /iPhone 16, iOS 18\.1/.test(r.device));
seen = []; going = iosOp({ video: true }, (x) => seen.push(x)); await until(() => seen.some((x) => x.rec)); finishCapture(); r = await going; assert.ok(/mp4$/.test(r.file)); assert.match(readFileSync(join(root, 'xcrun.log'), 'utf8'), /simctl io AAAA-1111 recordVideo --codec h264 --force/);

// ---------- Outil ----------
const GRANT = Symbol('x'); const repo = { name: 'app', dir: app }; const list = [];
const host = (req, { signal, finish, onLog } = {}) => { signal?.addEventListener('abort', stopCode); finish?.addEventListener('abort', finishCapture); return req.op === 'platform' ? Promise.resolve({ android: true }) : captureOp(req, () => ({}), () => {}, (x) => onLog?.({ rows: [x] })); };
const tool = captureTools((n) => n, { GRANT, repoOf: async () => repo, host }).code_capture; const chat = new AbortController();
const ctx = { signal: chat.signal, progress() {}, code: { record: (x) => { list.push(x); return (y) => Object.assign(x, y); }, captures: () => list.filter((p) => p.status === 'done') } };
const card = await tool.confirm({ media: 'video' }, ctx); assert.ok(!card.trust && /notifications/.test(card.note)); await assert.rejects(tool.run({ media: 'video' }, ctx), /non validé/); await assert.rejects(tool.check({ media: 'son' }, ctx), /photo ou video/);
let said = tool.run({ media: 'video', ...card.pin }, ctx); await until(() => recording.size === 1); assert.strictEqual(list[0].status, 'rec'); [...recording.values()][0].end();
assert.match(await said, /Vidéo prise sur Pixel 8 : app-.*mp4[\s\S]*Tu ne l'as pas vue/); assert.ok(list[0].status === 'done' && /^0:0\d · 1 Ko$/.test(list[0].label) && !recording.size, JSON.stringify(list[0]));
assert.match(codeNote({ code: list }), /Vidéo de l’écran \(app\)[\s\S]*fichier app-/);
// Bouton d'arrêt du chat : la vidéo en cours est gardée.
said = tool.run({ media: 'video', ...card.pin }, ctx); await until(() => recording.size === 1); chat.abort(); await said; assert.strictEqual(list[1].status, 'done'); assert.ok(existsSync(join(folder, list[1].file)));

// ---------- Merge request : les captures de ce dépôt y sont annoncées ----------
const pages = []; const mr = mrTools((n) => n, { GRANT, repoOf: async () => repo, host: async () => ({ url: 'git@github.com:moi/app.git', branch: 'b', target: 'main', commits: ['c'], stat: 'x', templates: [], pushed: true }) });
const mctx = { settings: {}, signal: chat.signal, code: { ...ctx.code, captures: () => [...list, { ...list[0], repo: 'autre', file: 'autre.mp4' }].filter((p) => p.status === 'done'), openPage: async (u) => { pages.push(u); return false; } } };
const told = await mr.code_mr_prepare.run({}, mctx); assert.ok(told.includes(list[0].file) && /À glisser ici/.test(told) && !told.includes('autre.mp4'));
const c2 = await mr.code_merge_request.confirm({ title: 't', description: 'd' }, mctx); assert.ok(c2.note.includes(list[0].file)); assert.match(await mr.code_merge_request.run({ title: 't', description: 'd', ...c2.pin }, mctx), /Rappelle-lui de glisser/); assert.strictEqual(pages.length, 1);
console.log('Capture d’écran d’un appareil : OK'); process.exit(0);
