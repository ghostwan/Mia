// Développer avec Mia (lib/code.js), seconde partie : compiler et tester un projet Gradle, installer un paquet du SDK, lancer l'application
// sur un appareil et lire ses journaux. L'extension fait valider ce qui se lance ; ici, seules des formes connues sont acceptées (tâche
// Gradle, option de la liste, paquet du SDK, application du projet), et rien ne passe par un shell.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { rootOf, inspect, jdkFor } from './code.mjs';
import { findExe, launchSpec, withPath } from './platform.mjs';

const WIN = process.platform === 'win32';
const BUILD_MS = 60 * 60_000;
const KEEP = 3_000_000; // sortie gardée en mémoire (la fin)
const TASK = /^:?[A-Za-z][\w.-]*(:[\w.-]+)*$/;
const OPTIONS = new Set(['--stacktrace', '--info', '--continue', '--offline', '--rerun-tasks', '--refresh-dependencies', '--no-build-cache']);
const TESTS = /^[\w.*$ -]{1,200}$/;
const PACKAGE = /^(platforms;android-[\w.-]+|build-tools;[\d.]+(-rc\d+)?|ndk;[\d.]+|cmake;[\d.]+|platform-tools|emulator)$/;
const APP_ID = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;
const SERIAL = /^[\w.:-]{1,100}$/;

// ---------- Lancement, avancement, arrêt ----------

const running = new Set();
/** Arrête ce qui tourne (bouton d'arrêt, liaison coupée) avec tous ses enfants. */
export function stopCode() {
  for (const p of running) {
    p.miaStopped = true;
    if (!p.pid) continue; // simple attente (stoppable) : aucun processus, et kill(0) viserait l'hôte lui-même
    try { if (WIN) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-p.pid, p.miaSoft || 'SIGTERM'); } catch { /* déjà fini */ }
  }
}
/** `interrupt` : signal qui demande au programme de finir proprement (sa fin normale, pas « arrêté ») ; `soft` : signal envoyé alors, et à l'arrêt. */
export function run(command, args, { cwd, env, input = '', timeout = 60_000, onLine, soft = '', interrupt } = {}) {
  return new Promise((done) => {
    const spec = launchSpec(command, args, { dirs: withPath(env).dirs, env });
    let p; try { p = spawn(spec.command, spec.args, { cwd, env, shell: spec.shell, detached: !WIN, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { done({ code: -1, out: e.message }); return; }
    running.add(p); p.miaSoft = soft;
    interrupt?.addEventListener('abort', () => { try { process.kill(-p.pid, soft || 'SIGINT'); } catch { /* déjà fini */ } }, { once: true });
    let out = ''; let std = ''; let rest = ''; let ended = false; let late = false;
    const finish = (code, error = '') => { if (ended) return; ended = true; clearTimeout(timer); running.delete(p); done({ code, out: out + error, std, stopped: !!p.miaStopped, late }); };
    const timer = setTimeout(() => { late = true; try { if (WIN) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-p.pid, 'SIGKILL'); } catch { /* fini */ } }, timeout);
    for (const s of [p.stdout, p.stderr]) {
      const dec = new StringDecoder('utf8');
      s.on('data', (d) => {
        const t = dec.write(d); if (s === p.stdout) { std += t; if (std.length > KEEP * 1.5) std = std.slice(-KEEP); } out += t; if (out.length > KEEP * 1.5) out = out.slice(-KEEP);
        if (!onLine) return;
        const lines = (rest + t).split(/\r?\n/); rest = lines.pop().slice(-2000); lines.forEach(onLine);
      });
    }
    p.stdin.on('error', () => { /* ne lit pas son entrée */ }); p.stdin.end(input);
    p.on('error', (e) => finish(-1, e.code === 'ENOENT' ? `${basename(command)} introuvable.` : e.message));
    // « close » attend que la sortie soit fermée ; un serveur laissé en arrière-plan (adb, Gradle) peut la garder ouverte.
    p.on('exit', (code) => setTimeout(() => finish(code ?? -1), 1500)); p.on('close', (code) => finish(code ?? -1));
  });
}

// ---------- Ce que dit la sortie de Gradle ----------

/** Jetons de connexion masqués ; `strict` (journaux d'une application) : aussi « password=… », « token: … ». */
export function maskSecrets(text, strict = false) {
  const t = text.replace(/(authorization["']?\s*[:=]\s*["']?(?:bearer|basic)\s+)[^\s"',]+/gi, '$1•••').replace(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, '•••');
  return strict ? t.replace(/((?:access|refresh|id|auth|session)?[_-]?(?:token|api[_-]?key|secret|password|passwd|pwd|cookie)["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi, '$1•••') : t;
}
/** Sortie de compilation → erreurs ramenées à leur ligne, tâche en échec, cause donnée par Gradle. */
export function parseBuild(out, root = '') {
  const errors = []; const seen = new Set(); let warnings = 0;
  const short = (f) => { let p = f.replace(/^file:\/\/(?=\/)/, ''); try { p = decodeURI(p); } catch { /* tel quel */ } p = p.replace(/^\/(?=[A-Za-z]:)/, ''); const r = root && relative(root, p); return r && !r.startsWith('..') ? r.split(sep).join('/') : p; };
  const add = (file, line, col, message) => { const e = { file: short(file), line: Number(line), ...(col ? { col: Number(col) } : {}), message: message.trim().slice(0, 500) }; const k = `${e.file}:${e.line}:${e.message}`; if (!seen.has(k)) { seen.add(k); errors.push(e); } };
  for (const l of out.split(/\r?\n/)) {
    if (/^w: |: warning: /.test(l)) { warnings++; continue; }
    let m = /^e: (?:file:\/\/)?(.+?\.\w+):(?: \((\d+), (\d+)\):|(\d+):(\d+):?) ?(.*)$/.exec(l);
    if (m) { add(m[1], m[2] || m[4], m[3] || m[5], m[6]); continue; }
    m = /^(?:ERROR: ?)?((?:[A-Za-z]:)?[^:\s][^:]*\.(?:java|kt|kts|xml|gradle)):(\d+)(?::\d+(?:-\d+)*)?: (?:AAPT: )?(?:error|erreur)\s?: (.*)$/.exec(l);
    if (m) add(m[1], m[2], '', m[3]);
  }
  const wrong = [...out.matchAll(/^\* What went wrong:\r?\n([\s\S]*?)(?=^\* (?:Try|Exception|Get more))/gm)].map((m) => m[1].trim()).join('\n').slice(0, 3000);
  return { errors: errors.slice(0, 40), errorCount: errors.length, warnings, failed: [...out.matchAll(/^> Task (\S+) FAILED/gm)].map((m) => m[1]), wrong };
}

const entity = (s) => s.replace(/&#(x?)([\da-f]+);/gi, (_, x, n) => { try { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); } catch { return ''; } }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Fichiers de résultats JUnit → { total, skipped, failures: [{ test, message, at }] }. */
export function parseTests(files) {
  const r = { total: 0, skipped: 0, failures: [] };
  for (const xml of files) {
    for (const m of xml.matchAll(/<testcase\b((?:[^>"]|"[^"]*")*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
      r.total++;
      const attr = (n) => entity(new RegExp(`\\b${n}="([^"]*)"`).exec(m[1])?.[1] || '');
      const body = m[3] || '';
      if (/<skipped\b/.test(body)) { r.skipped++; continue; }
      const f = /<(?:failure|error)\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/(?:failure|error)>)/.exec(body); if (!f) continue;
      const cls = attr('classname').replace(/^.*?class /, ''); const text = entity((f[2] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''));
      const message = entity(/\bmessage="([^"]*)"/.exec(f[1])?.[1] || '') || text.split('\n')[0];
      // La ligne du test (ou de sa classe) dans la pile, pas celles du cadre de test.
      const pack = cls.split('.').slice(0, -1).join('.') || cls;
      const at = text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at ')); const own = at.filter((l) => l.includes(`${pack}.`));
      r.failures.push({ test: `${cls}.${attr('name')}`, message: message.slice(0, 600), at: (own.length ? own : at).slice(0, 4).map((l) => l.slice(3)) });
    }
  }
  return r;
}

/** Fichiers sous les dossiers build/ des modules ; `sub` : début du chemin dans build/. */
function builtFiles(root, sub, match, since = 0) {
  const out = [];
  const take = (dir, depth) => { let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of list) { const f = join(dir, e.name); if (e.isDirectory()) { if (depth < 8) take(f, depth + 1); } else if (match.test(e.name)) { const at = statSync(f).mtimeMs; if (at >= since) out.push({ file: f, at }); } } };
  const walk = (dir, depth) => {
    let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'src') {
      if (e.name === 'build') for (const s of sub) take(join(dir, 'build', s), 0); else if (depth < 6) walk(join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  return out.sort((a, b) => b.at - a.at);
}

// ---------- Compiler, tester ----------

const logFile = (root) => join(homedir(), '.mia', 'code', `${createHash('sha256').update(root).digest('hex').slice(0, 16)}.log`);

const LOG_MAX = 20_000_000;
/**
 * Journal de la compilation, écrit au fil de l'eau dans un fichier : l'onglet « Journaux » le suit depuis un autre processus de l'hôte, et
 * code_logs le relit. `end()` à la fin.
 */
export function liveLog(root) {
  const file = logFile(root); let buf = ''; let timer = null; let size = 0;
  const flush = () => { clearTimeout(timer); timer = null; const t = buf; buf = ''; if (!t || size > LOG_MAX) return; size += t.length; try { appendFileSync(file, t); } catch { /* journal non gardé : le résumé suffit */ } };
  try { mkdirSync(join(homedir(), '.mia', 'code'), { recursive: true, mode: 0o700 }); writeFileSync(file, `# ${new Date().toISOString()}\n`, { mode: 0o600 }); } catch { /* de même */ }
  const live = (l) => { buf += `${maskSecrets(l)}\n`; timer ||= setTimeout(flush, 200); }; live.end = flush; return live;
}

/** Environnement de Gradle et d'adb : JDK et SDK retrouvés sur le disque quand l'ordinateur ne les donne pas à Mia. */
async function toolEnv(root, shellEnv) {
  const { want, have } = await inspect(root, shellEnv);
  const env = withPath(shellEnv).env; const jdk = jdkFor(want, have);
  if (jdk) env.JAVA_HOME = jdk.home;
  if (have.sdk) env.ANDROID_HOME = have.sdk;
  return { env, have, jdk: jdk ? { version: jdk.version, home: jdk.home, chosen: jdk.home !== have.javaHome } : null };
}

async function build(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const list = (v) => (Array.isArray(v) ? v.map(String) : []);
  const [tasks, tests, options] = [list(req.tasks), list(req.tests), list(req.options)];
  if (!tasks.length || !tasks.every((t) => TASK.test(t))) throw new Error('Tâche Gradle invalide.');
  if (!tests.every((t) => TESTS.test(t) && !t.startsWith('-'))) throw new Error('Filtre de tests invalide.');
  const no = options.find((o) => !OPTIONS.has(o)); if (no) throw new Error(`Option non acceptée : ${no}`);
  const wrapper = join(root, WIN ? 'gradlew.bat' : 'gradlew');
  if (!existsSync(wrapper)) throw new Error("Pas de gradlew à la racine de ce dépôt : Mia ne compile que les projets Gradle qui en ont un.");
  const { env, jdk } = await toolEnv(root, shellEnv);
  if (!jdk) throw new Error('Aucun JDK utilisable sur cet ordinateur : lance code_check pour savoir lequel installer.');
  if (req.device) { if (!SERIAL.test(req.device)) throw new Error('Appareil invalide.'); env.ANDROID_SERIAL = req.device; }
  const args = [...tasks, ...tests.flatMap((t) => ['--tests', t]), ...options, '--console=plain'];
  const start = Date.now(); let count = 0; const live = liveLog(root); live(`$ ./gradlew ${args.join(' ')}`);
  const onLine = (l) => {
    live(l);
    const t = /^> Task (\S+)(?: (\S+))?/.exec(l);
    if (t) { count++; progress(`${count} tâche${count > 1 ? 's' : ''}, ${t[1]}`); } else if (/^Downloading https?:/.test(l)) progress('téléchargement de Gradle'); else if (/^> Configure project/.test(l)) progress('préparation du projet');
  };
  progress('démarrage de Gradle');
  // Par « sh » : gradlew n'est pas toujours exécutable, et le chemin n'est jamais interprété.
  const r = await run(WIN ? wrapper : 'sh', WIN ? args : [wrapper, ...args], { cwd: root, env, timeout: BUILD_MS, onLine });
  live.end(); const out = maskSecrets(r.out);
  const asked = tasks.some((t) => /test|check|^:?(\w+:)*build$/i.test(t));
  const results = asked ? builtFiles(root, ['test-results', 'outputs/androidTest-results'], /^TEST-.*\.xml$/, start - 20).slice(0, 2000) : [];
  const t = parseTests(results.map((f) => readFileSync(f.file, 'utf8')));
  return {
    done: r.code === 0, stopped: r.stopped, late: r.late, took: Date.now() - start, jdk, ...parseBuild(out, root),
    ...(asked ? { tests: { ...t, failures: t.failures.slice(0, 20), failed: t.failures.length } } : {}),
    tail: r.code === 0 ? '' : out.trimEnd().split('\n').slice(-40).join('\n').slice(-4000),
  };
}

/** Passages du dernier journal de compilation. */
async function buildLog(req) {
  const file = logFile(await rootOf(req.dir));
  if (!existsSync(file)) throw new Error('Aucune compilation gardée pour ce dépôt.');
  return { ...pick(readFileSync(file, 'utf8').split('\n'), req), at: statSync(file).mtimeMs };
}
/** Dernières lignes, ou celles qui contiennent `filter` avec deux lignes autour. */
export function pick(lines, { filter = '', lines: max }) {
  const n = Math.min(400, Math.max(10, Math.round(Number(max) || 150))); const f = String(filter).toLowerCase();
  if (!f) return { lines: lines.slice(-n).map((l) => l.slice(0, 1000)), total: lines.length };
  const keep = new Set(); let hits = 0;
  lines.forEach((l, i) => { if (l.toLowerCase().includes(f)) { hits++; for (let k = i - 2; k <= i + 2; k++) if (k >= 0 && k < lines.length) keep.add(k); } });
  return { lines: [...keep].sort((a, b) => a - b).slice(-n).map((i) => lines[i].slice(0, 1000)), total: hits };
}

async function installSdk(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const packages = (Array.isArray(req.packages) ? req.packages : []).map(String);
  if (!packages.length || !packages.every((p) => PACKAGE.test(p))) throw new Error('Paquet du SDK invalide.');
  const { env, have } = await toolEnv(root, shellEnv);
  if (!have.sdk) throw new Error('SDK Android introuvable.');
  if (!have.sdkmanager) throw new Error("sdkmanager n'est pas installé (paquet « Android SDK Command-line Tools »). L'utilisateur peut installer ce qui manque dans Android Studio, SDK Manager.");
  const tools = join(have.sdk, 'cmdline-tools'); const exe = WIN ? 'sdkmanager.bat' : 'sdkmanager';
  const dir = ['latest', ...readdirSync(tools).sort().reverse()].find((v) => existsSync(join(tools, v, 'bin', exe)));
  // « y » : les licences, que la carte de validation annonce.
  const r = await run(join(tools, dir, 'bin', exe), [`--sdk_root=${have.sdk}`, ...packages], { env, input: 'y\n'.repeat(50), timeout: BUILD_MS, onLine: (l) => { const m = /(\d+)%\s*(.*)$/.exec(l); if (m) progress(`${m[1]} % ${m[2]}`.trim()); } });
  if (r.stopped) return { stopped: true };
  if (r.code !== 0) throw new Error(`Installation impossible : ${r.out.trim().split('\n').slice(-5).join('\n')}`);
  return { sdk: have.sdk };
}

// ---------- Suivre un journal en direct (onglet « Journaux ») ----------

/** Attente qui s'arrête avec le bouton d'arrêt ou la liaison : { stopped }. */
export function stoppable() { const m = { stopped: false, pid: 0, set miaStopped(v) { this.stopped = v; }, end() { running.delete(m); } }; running.add(m); return m; }
/** Ajouts d'un fichier au fil de l'eau ; `onReset` quand il recommence (nouvelle compilation, nouveau lancement). Finit à l'arrêt. */
export async function follow(file, onLine, { onReset = () => {}, until = () => false } = {}) {
  const mark = stoppable(); let at = 0; let rest = ''; let head = Buffer.alloc(0); const dec = { now: new StringDecoder('utf8') };
  try {
    while (!mark.stopped && !until()) {
      let s = null; try { s = statSync(file); } catch { /* pas encore là */ }
      if (s) {
        const slice = (from, size) => { const buf = Buffer.alloc(size); const fd = openSync(file, 'r'); try { return buf.subarray(0, readSync(fd, buf, 0, size, from)); } finally { closeSync(fd); } };
        // Recommencé : plus court, ou un autre début (réécrit plus long entre deux passages).
        if (at && (s.size < at || !slice(0, head.length).equals(head))) { at = 0; rest = ''; head = Buffer.alloc(0); dec.now = new StringDecoder('utf8'); onReset(); }
        if (s.size > at && head.length < 200) head = slice(0, Math.min(200, s.size));
        while (s.size > at) {
          const buf = slice(at, Math.min(1_000_000, s.size - at));
          if (!buf.length) break; at += buf.length; const lines = (rest + dec.now.write(buf)).split(/\r?\n/); rest = lines.pop(); lines.forEach(onLine);
        }
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  } finally { mark.end(); }
}
const buildLevel = (l) => (/^e: |\berror: |^FAILURE|FAILED\b|^✘|^\* What went wrong/.test(l) ? 'E' : /^w: |\bwarning: /.test(l) ? 'W' : 'I');
async function tailBuild(req, emit) {
  const file = logFile(await rootOf(req.dir)); emit({ source: existsSync(file) ? 'Dernière compilation' : 'En attente d’une compilation lancée par Mia' });
  await follow(file, (l) => emit({ level: buildLevel(l), text: l }), { onReset: () => emit({ reset: true }) }); return { ended: true };
}

// ---------- Appareil, application, journaux ----------

/** Lignes de logcat (« threadtime ») écrites par l'application, d'après les processus qu'elle a eus. */
const parseLogcat = (l) => /^\d\d-\d\d \d\d:\d\d:\d\d\.\d+\s+(?:\S+\s+)??(\d+)\s+\d+ ([VDIWEF]) (.*?)\s*: ?(.*)$/.exec(l);
/** Processus de l'application annoncé par cette ligne (démarrage, plantage), '' sinon. */
function pidFinder(app) {
  const esc = app.replace(/\./g, '\\.'); const start = new RegExp(`Start proc (\\d+):${esc}[/:]`); const crash = new RegExp(`^Process: ${esc}(?::\\S+)?, PID: (\\d+)`);
  return (m) => (m && (start.exec(m[4])?.[1] || crash.exec(m[4])?.[1])) || '';
}
export function appLog(text, app) {
  const lines = text.split(/\r?\n/); const parse = parseLogcat; const pids = new Set(); const pidIn = pidFinder(app);
  for (const l of lines) { const p = pidIn(parse(l)); if (p) pids.add(p); }
  return { pids, rows: (extra = []) => { for (const p of extra) pids.add(String(p)); return lines.map((l) => [l, parse(l)]).filter(([, m]) => m && pids.has(m[1])).map(([l, m]) => ({ text: l, pid: m[1], level: m[2], tag: m[3], message: m[4] })); } };
}
/** Dernier plantage (exception Java ou Kotlin) des lignes d'une application, '' sinon. */
export function lastCrash(rows) {
  const at = rows.findLastIndex((r) => r.tag === 'AndroidRuntime' && /^FATAL EXCEPTION/.test(r.message)); if (at < 0) return '';
  return rows.slice(at).filter((r) => r.tag === 'AndroidRuntime' && r.pid === rows[at].pid).map((r) => r.message).slice(0, 60).join('\n');
}

/** adb du projet, et appareils qu'il voit. */
export async function adbDevices(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env, have } = await toolEnv(root, shellEnv);
  const exe = (n) => (WIN ? `${n}.exe` : n);
  const adbPath = have.adb ? join(have.sdk, 'platform-tools', exe('adb')) : findExe('adb', withPath(env).dirs);
  if (!adbPath) throw new Error('adb est introuvable : lance code_check, puis installe platform-tools.');
  const adb = (args, o = {}) => run(adbPath, args, { env, ...o });
  progress('recherche des appareils');
  const listed = await adb(['devices', '-l']); if (listed.code !== 0) throw new Error(`adb ne répond pas : ${listed.out.trim().slice(-300)}`);
  const devices = listed.out.split(/\r?\n/).map((l) => /^(\S+)\s+(device|offline|unauthorized|no permissions)\b(.*)$/.exec(l)).filter(Boolean)
    .map(([, serial, state, more]) => ({ serial, state, model: (/model:(\S+)/.exec(more)?.[1] || '').replace(/_/g, ' ') }));
  return { root, env, have, exe, adbPath, adb, devices };
}
/** Appareil demandé, ou le seul prêt. */
export function chooseSerial(devices, wanted) {
  const ready = devices.filter((d) => d.state === 'device');
  const serial = wanted ? ready.find((d) => d.serial === wanted)?.serial : ready.length === 1 ? ready[0].serial : '';
  if (!serial) throw new Error(ready.length > 1 ? `Plusieurs appareils, précise device : ${ready.map((d) => `${d.serial} (${d.model})`).join(', ')}.` : devices.some((d) => d.state === 'unauthorized') ? "L'appareil est branché mais n'autorise pas cet ordinateur : accepter le débogage USB sur son écran." : 'Aucun appareil prêt. Brancher un téléphone (débogage USB) ou démarrer un émulateur.');
  return serial;
}

async function device(req, shellEnv, progress, emit) {
  const { root, env, have, exe, adbPath, adb, devices } = await adbDevices(req, shellEnv, progress);
  const emulator = have.sdk ? join(have.sdk, 'emulator', exe('emulator')) : '';
  const avds = async () => (emulator && existsSync(emulator) ? (await run(emulator, ['-list-avds'], { env })).out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[\w.-]+$/.test(l)) : []);
  // Seules les applications construites par ce projet : un téléphone personnel en contient d'autres.
  const apps = []; const metas = builtFiles(root, ['outputs/apk', 'intermediates/apk'], /^output-metadata\.json$/);
  for (const f of metas) { try { const m = JSON.parse(readFileSync(f.file, 'utf8')); if (APP_ID.test(m.applicationId || '') && !/AndroidTest$/.test(m.variantName || '') && !apps.some((a) => a.id === m.applicationId)) apps.push({ id: m.applicationId, variant: m.variantName || '' }); } catch { /* illisible */ } }
  if (req.action === 'list') return { devices, avds: await avds(), apps };

  if (req.action === 'emulator') {
    const names = await avds(); const name = req.name || (names.length === 1 ? names[0] : '');
    if (!names.includes(name)) throw new Error(names.length ? `Émulateur à préciser : ${names.join(', ')}.` : 'Aucun émulateur créé sur cet ordinateur.');
    const before = new Set(devices.map((d) => d.serial));
    const child = spawn(emulator, ['-avd', name], { env, detached: true, stdio: 'ignore' }); let dead = ''; child.on('error', (e) => { dead = e.message; }); child.on('exit', (c) => { if (c) dead = `code ${c}`; }); child.unref();
    progress(`démarrage de l’émulateur ${name}`);
    const limit = Date.now() + 180_000; let stop = false; const mark = { pid: child.pid, set miaStopped(v) { stop = v; } }; running.add(mark);
    try {
      while (Date.now() < limit && !dead && !stop) {
        await new Promise((r) => setTimeout(r, 2000));
        const now = (await adb(['devices'])).out.split(/\r?\n/).map((l) => /^(emulator-\d+)\s+device/.exec(l)?.[1]).find((s) => s && !before.has(s));
        if (now && /1/.test((await adb(['-s', now, 'shell', 'getprop', 'sys.boot_completed'])).out)) return { started: name, serial: now };
      }
    } finally { running.delete(mark); }
    if (stop) return { stopped: true };
    throw new Error(dead ? `L'émulateur ${name} s'est arrêté (${dead}).` : `L'émulateur ${name} n'est pas prêt au bout de 3 minutes.`);
  }

  const serial = chooseSerial(devices, req.device);
  const app = req.app || (apps.length === 1 ? apps[0].id : '');
  if (!app || !apps.some((a) => a.id === app)) throw new Error(apps.length ? `Application à préciser parmi celles de ce projet : ${apps.map((a) => `${a.id} (${a.variant})`).join(', ')}.` : "Aucune application construite dans ce projet : compile et installe-la d'abord (tâche installDebug).");
  const on = (args, o) => adb(['-s', serial, ...args], o);
  const alive = async () => (await on(['shell', 'pidof', app])).out.trim().split(/\s+/).filter((p) => /^\d+$/.test(p));
  const journal = async () => { const r = await on(['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash', '-t', '30000']); if (r.code !== 0) throw new Error(`Journaux illisibles : ${r.out.trim().slice(-300)}`); return r.out; };

  if (req.action === 'start') {
    if (req.restart) await on(['shell', 'am', 'force-stop', app]);
    const known = new Set(await alive());
    progress('lancement de l’application');
    const r = await on(['shell', 'monkey', '-p', app, '-c', 'android.intent.category.LAUNCHER', '1']);
    if (r.code !== 0 || /No activities found|monkey aborted/i.test(r.out)) throw new Error(`${app} ne se lance pas (est-elle installée sur ${serial} ?) : ${r.out.trim().slice(-300)}`);
    await new Promise((x) => setTimeout(x, 4000)); // le temps qu'un plantage au démarrage se voie
    const pids = await alive(); const log = appLog(await journal(), app); const rows = log.rows(pids);
    const fresh = rows.filter((x) => !pids.includes(x.pid) && !known.has(x.pid)); const last = fresh.at(-1)?.pid;
    return { app, serial, alive: pids.length > 0, crash: pids.length ? '' : maskSecrets(lastCrash(fresh.filter((x) => x.pid === last)), true) };
  }
  if (req.action === 'tail') {
    const pids = new Set(await alive()); const pidIn = pidFinder(app); let fatal = ''; let held = null; emit({ source: `${app} sur ${devices.find((d) => d.serial === serial)?.model || serial}` });
    const show = (l, m) => { if (m[3] === 'AndroidRuntime' && /^FATAL EXCEPTION/.test(m[4])) fatal = m[1]; const crash = fatal === m[1] && m[3] === 'AndroidRuntime'; if (!crash && fatal === m[1]) fatal = ''; emit({ level: m[2], at: l.slice(6, 14), text: maskSecrets(`${m[3]}: ${m[4]}`, true), ...(crash ? { crash: true } : {}) }); };
    const onLine = (l) => {
      const m = parseLogcat(l); if (!m) return; const p = pidIn(m); if (p) pids.add(p);
      // « FATAL EXCEPTION » précède la ligne qui nomme l'application : gardée le temps de savoir si c'est la nôtre.
      if (held) { if (pids.has(held.m[1])) show(held.l, held.m); held = null; }
      if (pids.has(m[1])) show(l, m); else if (m[3] === 'AndroidRuntime' && /^FATAL EXCEPTION/.test(m[4])) held = { l, m };
    };
    const r = await run(adbPath, ['-s', serial, 'logcat', '-v', 'threadtime', '-b', 'main,system,crash', '-T', '2000'], { env, timeout: 12 * 3600_000, onLine });
    return { ended: true, reason: r.stopped ? '' : 'L’appareil a coupé le flux (débranché, ou adb relancé).' };
  }
  if (req.action === 'logs') {
    const pids = await alive(); const rows = appLog(await journal(), app).rows(pids);
    const rank = 'VDIWEF'; const min = Math.max(0, rank.indexOf(String(req.level || 'V')[0].toUpperCase()));
    const kept = rows.filter((x) => rank.indexOf(x.level) >= min).map((x) => maskSecrets(x.text, true));
    return { app, serial, alive: pids.length > 0, crash: maskSecrets(lastCrash(rows), true), ...pick(kept, req) };
  }
  throw new Error(`Action inconnue : ${req.action}`);
}

/** Opérations longues : `progress(texte)` au fil de l'eau. null : pas une opération d'ici. */
export function gradleOp(req, shellEnv, progress, emit = () => {}) {
  const env = () => ({ ...process.env, ...shellEnv() });
  switch (req.op) {
    case 'build': return build(req, env(), progress);
    case 'log': return buildLog(req);
    case 'sdk': return installSdk(req, env(), progress);
    case 'device': return device(req, env(), progress, emit);
    case 'tailBuild': return tailBuild(req, emit);
    default: return null;
  }
}
