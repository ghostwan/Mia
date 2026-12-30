// Développer avec Mia (lib/coderun.js), iOS : projet Xcode compilé et testé en ligne de commande, application lancée sur un simulateur ou un
// iPhone, journaux et plantages, sans ouvrir Xcode. Équivalences avec Android : xcodebuild = gradlew, simctl (simulateur) et devicectl
// (iPhone) = adb, « log show » et la console de l'application = logcat, rapports .ips = trace du plantage.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { codeOp, rootOf } from './code.mjs';
import { run, pick, maskSecrets, keepLog } from './gradle.mjs';
import { findExe, withPath } from './platform.mjs';

const BUILD_MS = 60 * 60_000;
const NAME = /^[\p{L}\d][\p{L}\d ._+()-]{0,120}$/u;   // schéma, configuration : jamais une option
const TEST = /^(?!-)[\p{L}\d_-]+(\/[\p{L}\d_]+(\/[\p{L}\d_]+(\(\))?)?)?$/u;
const DEVICE = /^[\w.-]{8,64}$/;
const SKIP = new Set(['Pods', 'Carthage', 'DerivedData', 'build', 'node_modules', 'vendor', 'src', 'target']);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (root) => createHash('sha256').update(root).digest('hex').slice(0, 16);
const own = (root, ext) => join(homedir(), '.mia', 'code', `${slug(root)}.${ext}`);
const json = (t) => { try { return JSON.parse(t); } catch { try { return JSON.parse(t.slice(t.search(/^[[{]/m))); } catch { return null; } } };

// ---------- Projet ----------

/** Espaces de travail et projets Xcode d'un dépôt, du plus haut au plus profond, et ce qui sert à les générer. */
export function xcodeProjects(root) {
  const found = { workspaces: [], projects: [], pods: [], xcodegen: [], tuist: [] };
  const walk = (dir, depth) => {
    let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const rel = (n) => relative(root, join(dir, n)).split(sep).join('/');
    for (const e of list) {
      if (e.isFile()) { if (e.name === 'Podfile') found.pods.push(rel('.') || '.'); if (e.name === 'project.yml' && /^(targets|name):/m.test(readFileSync(join(dir, e.name), 'utf8'))) found.xcodegen.push(rel('.') || '.'); if (e.name === 'Project.swift') found.tuist.push(rel('.') || '.'); continue; }
      if (!e.isDirectory() || e.name.startsWith('.') || SKIP.has(e.name)) continue;
      if (e.name.endsWith('.xcworkspace')) found.workspaces.push(rel(e.name)); else if (e.name.endsWith('.xcodeproj')) found.projects.push(rel(e.name)); else if (depth < 5 && !e.name.includes('.xc')) walk(join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  const deep = (a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b);
  found.workspaces.sort(deep); found.projects.sort(deep);
  return found;
}
const isIos = (root) => { const f = xcodeProjects(root); return !!(f.workspaces.length || f.projects.length || f.pods.length || f.xcodegen.length || f.tuist.length); };

function chooseProject(root, wanted) {
  const f = xcodeProjects(root); const all = [...f.workspaces, ...f.projects];
  if (wanted) { if (!all.includes(wanted)) throw new Error(`Projet inconnu : ${wanted}. Présents : ${all.join(', ') || 'aucun'}.`); return wanted; }
  if (!all.length) throw new Error(f.xcodegen.length || f.tuist.length || f.pods.length ? "Le projet Xcode n'est pas encore généré : lance d'abord l'action prepare." : 'Aucun projet Xcode dans ce dépôt.');
  for (const list of [f.workspaces, f.projects]) {
    const level = (p) => p.split('/').length; const top = list.filter((p) => level(p) === level(list[0]));
    if (top.length === 1) return top[0]; if (top.length > 1) throw new Error(`Plusieurs projets, précise project : ${top.join(', ')}.`);
  }
  return all[0];
}

/** Environnement : Xcode complet, même si l'ordinateur pointe vers les seuls outils en ligne de commande. */
async function xcodeEnv(shellEnv) {
  const env = withPath(shellEnv).env;
  if (!findExe('xcodebuild', withPath(env).dirs.concat('/usr/bin'))) throw new Error('Xcode est introuvable : compiler pour iOS demande un Mac avec Xcode (App Store ou developer.apple.com).');
  let r = await run('xcodebuild', ['-version'], { env });
  if (r.code !== 0 && /requires Xcode|CommandLineTools|unable to find/i.test(r.out)) {
    let apps = []; try { apps = readdirSync('/Applications').filter((n) => /^Xcode.*\.app$/.test(n)).sort((a, b) => a.length - b.length); } catch { /* pas un Mac */ }
    if (!apps.length) throw new Error("Seuls les outils en ligne de commande d'Apple sont installés : il faut Xcode complet (App Store ou developer.apple.com). Il n'aura pas à être ouvert au quotidien.");
    env.DEVELOPER_DIR = `/Applications/${apps[0]}/Contents/Developer`; r = await run('xcodebuild', ['-version'], { env });
  }
  if (/license/i.test(r.out) && r.code !== 0) throw new Error("La licence de Xcode n'est pas acceptée : l'utilisateur doit lancer « sudo xcodebuild -license accept » dans un terminal, une fois.");
  if (r.code !== 0) throw new Error(`Xcode ne répond pas : ${r.out.trim().slice(-400)}`);
  return { env, version: /Xcode ([\d.]+)/.exec(r.out)?.[1] || '' };
}
const target = (project) => [project.endsWith('.xcworkspace') ? '-workspace' : '-project', project];

async function schemesOf(root, project, env) {
  const r = await run('xcodebuild', ['-list', '-json', ...target(project)], { cwd: root, env, timeout: 15 * 60_000 });
  const j = json(r.out); const s = j?.workspace?.schemes || j?.project?.schemes;
  if (!s) throw new Error(`Schémas illisibles : ${r.out.trim().split('\n').slice(-6).join('\n').slice(-800)}`);
  return s.filter((n) => !/^Pods-/.test(n));
}
async function chooseScheme(root, project, wanted, env) {
  const list = await schemesOf(root, project, env);
  if (wanted) { if (!list.includes(wanted) || !NAME.test(wanted)) throw new Error(`Schéma inconnu : ${wanted}. Présents : ${list.slice(0, 40).join(', ')}.`); return wanted; }
  const name = basename(project).replace(/\.xc\w+$/, ''); const hit = list.length === 1 ? list[0] : list.find((s) => s === name);
  if (!hit || !NAME.test(hit)) throw new Error(list.length ? `Précise scheme : ${list.slice(0, 40).join(', ')}.` : 'Aucun schéma partagé dans ce projet.');
  return hit;
}

// ---------- Simulateurs et iPhone ----------

const newer = (a, b) => { const [x, y] = [a, b].map((v) => String(v).split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** « simctl list -j devices » → simulateurs iPhone et iPad utilisables, le système le plus récent d'abord. */
export function simulators(j) {
  return Object.entries(j?.devices || {}).flatMap(([k, list]) => { const m = /SimRuntime\.iOS-([\d-]+)$/.exec(k); return m ? list.filter((d) => d.isAvailable !== false).map((d) => ({ serial: d.udid, name: d.name, os: m[1].replace(/-/g, '.'), booted: d.state === 'Booted' })) : []; })
    .sort((a, b) => Number(b.booted) - Number(a.booted) || (newer(a.os, b.os) ? -1 : newer(b.os, a.os) ? 1 : 0) || Number(/iPhone/.test(b.name)) - Number(/iPhone/.test(a.name)));
}
/** « devicectl list devices » → iPhone et iPad connus de ce Mac. */
export function phones(j) {
  return (j?.result?.devices || []).filter((d) => /iOS|iPadOS/.test(d.hardwareProperties?.platform || '') && d.hardwareProperties?.reality !== 'virtual').map((d) => {
    const c = d.connectionProperties || {}; const p = d.deviceProperties || {};
    const state = c.pairingState !== 'paired' ? 'pas jumelé avec ce Mac (accepter « Se fier » sur son écran)' : c.tunnelState === 'unavailable' ? 'hors ligne' : p.developerModeStatus === 'disabled' ? 'mode développeur désactivé (Réglages → Confidentialité et sécurité)' : 'device';
    return { serial: d.hardwareProperties.udid, core: d.identifier, name: p.name || '', model: d.hardwareProperties.marketingName || '', os: p.osVersionNumber || '', state };
  });
}
async function devices(env) {
  const sims = simulators(json((await run('xcrun', ['simctl', 'list', '-j', 'devices', 'available'], { env })).out));
  const file = join(tmpdir(), `mia-devicectl-${process.pid}-${Date.now()}.json`);
  await run('xcrun', ['devicectl', 'list', 'devices', '--quiet', '--json-output', file, '--timeout', '10'], { env, timeout: 30_000 }); // absent avant Xcode 15 : pas d'iPhone
  let list = []; try { list = phones(json(readFileSync(file, 'utf8'))); } catch { /* aucun */ }
  return { sims, phones: list };
}
/** Appareil demandé, sinon le simulateur allumé, sinon l'iPhone simulé le plus récent. */
async function chooseDevice(wanted, env) {
  const all = await devices(env);
  if (wanted) {
    if (!DEVICE.test(wanted)) throw new Error('Appareil invalide.');
    const p = all.phones.find((x) => x.serial === wanted || x.core === wanted); if (p) { if (p.state !== 'device') throw new Error(`${p.name} : ${p.state}.`); return { ...p, real: true }; }
    const s = all.sims.find((x) => x.serial === wanted); if (s) return s;
    throw new Error("Appareil introuvable : voir code_app, action list.");
  }
  const s = all.sims.find((x) => x.booted && /iPhone/.test(x.name)) || all.sims.find((x) => /iPhone/.test(x.name)) || all.sims[0];
  if (!s) throw new Error("Aucun simulateur iOS installé : l'utilisateur doit lancer « xcodebuild -downloadPlatform iOS » dans un terminal (plusieurs Go).");
  return s;
}
async function boot(sim, env, progress) {
  if (sim.booted) return;
  progress(`démarrage du simulateur ${sim.name}`);
  await run('xcrun', ['simctl', 'boot', sim.serial], { env });
  await run('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', sim.serial], { env }); // sans écran : le simulateur marche quand même
  const r = await run('xcrun', ['simctl', 'bootstatus', sim.serial, '-b'], { env, timeout: 6 * 60_000 });
  if (r.stopped) throw new Error("Arrêté par l'utilisateur."); if (r.code !== 0) throw new Error(`Le simulateur ${sim.name} ne démarre pas : ${r.out.trim().slice(-300)}`);
}

// ---------- Compiler, tester ----------

/** Sortie de xcodebuild → erreurs à leur ligne, tests, cause. */
export function parseXcode(out, root = '') {
  const errors = []; const seen = new Set(); const failures = []; const tests = new Map(); const warned = new Set(); const wrong = [];
  const short = (f) => { const r = root && relative(root, f); return r && !r.startsWith('..') ? r.split(sep).join('/') : f; };
  const fail = (test, message, at) => { const k = `${test}${message}${at}`; if (!seen.has(k)) { seen.add(k); failures.push({ test, message: message.trim().slice(0, 600), at: at ? [at] : [] }); } };
  const clean = (n) => n.replace(/^-\[(\S+) (\S+)\]$/, '$1.$2').replace(/^"(.*)"$/, '$1').replace(/\(\)$/, '');
  for (const l of out.split(/\r?\n/)) {
    let m;
    if ((m = /^(\/.+?):(\d+): error: (-\[\S+ \S+\]|[\w.]+(?:\(\))?) : (.*)$/.exec(l))) { fail(clean(m[3]), m[4], `${short(m[1])}:${m[2]}`); continue; }
    if ((m = /^\S+ +Test (".*?"|\S+?\(.*?\)) recorded an issue(?: with .*?)? at (\S+?):(\d+):\d+: (.*)$/.exec(l))) { fail(clean(m[1]), m[4], `${m[2]}:${m[3]}`); continue; }
    if ((m = /^Test [Cc]ase '(.+?)' (passed|failed|skipped)/.exec(l)) || (m = /^\S+ +Test (".*?"|\S+?\(.*?\)) (passed|failed|skipped)/.exec(l))) { tests.set(clean(m[1]), m[2]); continue; }
    if ((m = /^(\/.+?):(\d+):(\d+): (?:fatal )?error: (.*)$/.exec(l))) { const k = `${m[1]}:${m[2]}:${m[4]}`; if (!seen.has(k)) { seen.add(k); errors.push({ file: short(m[1]), line: Number(m[2]), col: Number(m[3]), message: m[4].slice(0, 500) }); } continue; }
    if (/^\/.+: warning: /.test(l)) { warned.add(l); continue; }
    if (/^(?:error: |xcodebuild: error: |ld: |clang: error: |Undefined symbols)|^\S.*\.(?:xcodeproj|xcworkspace): error: /.test(l) && !wrong.includes(l)) wrong.push(l);
  }
  const text = wrong.join('\n');
  const sign = /requires a (?:provisioning profile|development team)|No profiles for|No Accounts|Signing for|code signing|No signing certificate/i.test(out) ? '\nSignature : une application ne va sur un vrai iPhone que signée par une équipe Apple. Première fois : ouvrir le projet dans Xcode, Réglages → Comptes, puis choisir l’équipe. Le simulateur n’en a pas besoin.' : '';
  return { errors: errors.slice(0, 40), errorCount: errors.length, warnings: warned.size, failed: [], wrong: (text + sign).slice(0, 3000), tests: { total: tests.size, skipped: [...tests.values()].filter((v) => v === 'skipped').length, failures: failures.slice(0, 20), failed: Math.max([...tests.values()].filter((v) => v === 'failed').length, new Set(failures.map((f) => f.test)).size) } };
}

const saved = (root) => { try { return JSON.parse(readFileSync(own(root, 'ios.json'), 'utf8')); } catch { return {}; } };

async function build(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const test = req.action === 'test';
  const tests = (Array.isArray(req.tests) ? req.tests : []).map(String); if (!tests.every((t) => TEST.test(t))) throw new Error('Filtre de tests invalide : Cible, Cible/Classe ou Cible/Classe/test.');
  if (req.configuration && !NAME.test(req.configuration)) throw new Error('Configuration invalide.');
  const project = chooseProject(root, req.project); progress('lecture du projet'); const scheme = await chooseScheme(root, project, req.scheme, env);
  const device = await chooseDevice(req.device, env); if (test && !device.real) await boot(device, env, progress);
  const common = [...target(project), '-scheme', scheme, ...(req.configuration ? ['-configuration', req.configuration] : []), '-destination', `id=${device.serial}`];
  const start = Date.now(); progress('démarrage de Xcode');
  const onLine = (l) => {
    const f = /^(?:SwiftCompile|CompileSwift|CompileC|SwiftEmitModule)\b.* (\/\S+\.(?:swift|m|mm|c|cpp))(?: |$)/.exec(l)?.[1]; const t = /in target '([^']+)'/.exec(l)?.[1]; const c = /^Test [Cc]ase '(.+?)' started/.exec(l)?.[1];
    if (c) progress(`test ${c}`); else if (f) progress(`compilation de ${basename(f)}`); else if (/^(Resolve Package Graph|Fetching|Cloning|Checking out)/.test(l)) progress('récupération des dépendances'); else if (t) progress(`construction de ${t}`);
  };
  const r = await run('xcodebuild', [...common, ...tests.map((t) => `-only-testing:${t}`), test ? 'test' : 'build', 'COMPILER_INDEX_STORE_ENABLE=NO'], { cwd: root, env, timeout: BUILD_MS, onLine });
  const out = maskSecrets(r.out); keepLog(root, out); const parsed = parseXcode(out, root); if (!test) delete parsed.tests;
  const done = r.code === 0;
  if (done && !test) {
    const j = json((await run('xcodebuild', ['-showBuildSettings', '-json', ...common], { cwd: root, env, timeout: 10 * 60_000 })).out) || [];
    const apps = j.map((x) => x.buildSettings || {}).filter((b) => b.WRAPPER_EXTENSION === 'app' && b.PRODUCT_BUNDLE_IDENTIFIER).map((b) => ({ id: b.PRODUCT_BUNDLE_IDENTIFIER, path: join(b.TARGET_BUILD_DIR, b.WRAPPER_NAME), exec: b.EXECUTABLE_NAME || b.WRAPPER_NAME.replace(/\.app$/, '') })).filter((a) => existsSync(a.path));
    if (apps.length) { mkdirSync(dirname(own(root, 'x')), { recursive: true, mode: 0o700 }); writeFileSync(own(root, 'ios.json'), JSON.stringify({ ...saved(root), [device.real ? 'real' : 'sim']: { ...apps[0], scheme, project } }), { mode: 0o600 }); }
  }
  return { done, stopped: r.stopped, late: r.late, took: Date.now() - start, ...parsed, scheme, device: `${device.name}, iOS ${device.os}`, serial: device.serial, tail: done ? '' : out.trimEnd().split('\n').slice(-40).join('\n').slice(-4000) };
}

/** Dépendances et projet générés : CocoaPods, XcodeGen ou Tuist, selon ce que le dépôt déclare. */
export function prepareSteps(root) {
  const f = xcodeProjects(root); const steps = [];
  for (const d of f.xcodegen) steps.push({ dir: d, cmd: ['xcodegen', 'generate'] });
  if (f.tuist.length) { const d = f.tuist.sort((a, b) => a.length - b.length)[0]; steps.push({ dir: d, cmd: ['tuist', 'install'] }, { dir: d, cmd: ['tuist', 'generate', '--no-open'] }); }
  for (const d of f.pods) { const up = [d, '.'].find((x) => { try { return /cocoapods/i.test(readFileSync(join(root, x, 'Gemfile'), 'utf8')); } catch { return false; } }); if (up) steps.push({ dir: up, cmd: ['bundle', 'install'] }); steps.push({ dir: d, cmd: up ? ['bundle', 'exec', 'pod', 'install'] : ['pod', 'install'] }); }
  return steps;
}
async function prepare(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const steps = prepareSteps(root); env.LANG ||= 'fr_FR.UTF-8'; // CocoaPods refuse un terminal sans UTF-8
  if (JSON.stringify(steps.map((s) => s.cmd)) !== JSON.stringify(req.steps)) throw new Error('la préparation a changé depuis la carte : recommence.');
  for (const s of steps) {
    progress(s.cmd.join(' ')); const r = await run(s.cmd[0], s.cmd.slice(1), { cwd: join(root, s.dir), env, timeout: BUILD_MS });
    if (r.stopped) return { stopped: true }; if (r.code !== 0) throw new Error(`« ${s.cmd.join(' ')} » a échoué : ${maskSecrets(r.out).trim().split('\n').slice(-12).join('\n').slice(-1500)}`);
  }
  return { ran: steps.map((s) => s.cmd.join(' ')) };
}

// ---------- Vérifier le poste ----------

export async function checkXcode(root, shellEnv) {
  const f = xcodeProjects(root); const rows = []; const add = (name, wanted, found, ok, fix = '') => rows.push({ name, wanted, found, ok, ...(fix ? { fix } : {}) });
  const read = (p) => { try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; } };
  let x; try { x = await xcodeEnv(shellEnv); } catch (e) { add('Xcode', read('.xcode-version').trim() || 'installé', 'inutilisable', false, e.message); return rows; }
  const want = read('.xcode-version').trim(); add('Xcode', want || 'installé', x.version, !want || x.version === want || x.version.startsWith(`${want}.`) ? true : null, want && !x.version.startsWith(want) ? `le projet est fait pour Xcode ${want}` : '');
  if ((await run('xcodebuild', ['-checkFirstLaunchStatus'], { env: x.env })).code !== 0) add('Composants de Xcode', 'installés', 'incomplets', null, 'dans un terminal : sudo xcodebuild -runFirstLaunch');
  const { sims, phones: list } = await devices(x.env); const versions = [...new Set(sims.map((s) => s.os))];
  const mins = f.projects.flatMap((p) => [...read(`${p}/project.pbxproj`).matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([\d.]+)/g)].map((m) => m[1])).sort((a, b) => (newer(a, b) ? -1 : 1)); const min = mins[0] || '';
  const fits = versions.some((v) => !min || !newer(min, v)); add('Simulateur iOS', min ? `iOS ${min} ou plus` : 'un simulateur', versions.length ? `iOS ${versions.join(', ')}` : 'aucun', fits, fits ? '' : 'dans un terminal : xcodebuild -downloadPlatform iOS (plusieurs Go)');
  if (list.length) add('iPhone', 'facultatif', list.map((p) => `${p.name} (${p.model}, iOS ${p.os})${p.state === 'device' ? '' : ` : ${p.state}`}`).join(' ; '), null);
  const { dirs } = withPath(x.env); const tool = (n, why) => { const there = !!findExe(n, dirs); add(n, why, there ? 'installé' : 'absent', there, there ? '' : `installer ${n} (voir la documentation du dépôt)`); };
  for (const d of f.pods) { const [a, b] = [read(`${d}/Podfile.lock`), read(`${d}/Pods/Manifest.lock`)]; const same = !!a && a === b; add('Dépendances CocoaPods', 'à jour', same ? 'à jour' : b ? 'en retard' : 'pas installées', same, same ? '' : 'code_xcode, action prepare'); if (!same && !/cocoapods/i.test(read(`${d}/Gemfile`) + read('Gemfile'))) tool('pod', 'pour installer les dépendances'); }
  if (f.xcodegen.length && !f.projects.length) tool('xcodegen', 'pour générer le projet'); if (f.tuist.length) tool('tuist', 'pour générer le projet');
  return rows;
}

// ---------- Lancer, journaux, plantages ----------

/** Rapport de plantage .ips → { app, exec, text } : cause, puis les appels du fil fautif avec fichier et ligne quand ils sont connus. */
export function readCrash(raw) {
  const cut = raw.indexOf('\n'); const head = json(raw.slice(0, cut)); const b = json(raw.slice(cut + 1)); if (!head || !b) return null;
  const why = Object.values(b.asi || {}).flat().filter((s) => typeof s === 'string'); const images = b.usedImages || []; const last = (b.lastExceptionBacktrace?.length ? b.lastExceptionBacktrace : b.threads?.[b.faultingThread ?? 0]?.frames) || [];
  const frames = last.map((f) => ({ image: images[f.imageIndex]?.name || '', symbol: f.symbol || '', at: f.sourceFile ? `${f.sourceFile}:${f.sourceLine}` : '' }));
  const exec = b.procName || head.app_name || ''; const mine = frames.filter((f) => f.image.startsWith(exec)); const show = (f) => `  ${f.image} ${f.symbol || '?'}${f.at ? ` (${f.at})` : ''}`;
  return { app: head.bundleID || b.bundleInfo?.CFBundleIdentifier || '', exec, text: [`${b.exception?.type || 'Plantage'}${b.exception?.signal ? ` (${b.exception.signal})` : ''}`, ...why, b.termination?.indicator || '', mine.length ? 'Dans le code de l’application :' : '', ...mine.slice(0, 12).map(show), 'Début de la pile :', ...frames.slice(0, 8).map(show)].filter(Boolean).join('\n').slice(0, 5000) };
}
function crashSince(app, since) {
  const dir = join(homedir(), 'Library/Logs/DiagnosticReports'); let list = []; try { list = readdirSync(dir).filter((n) => n.endsWith('.ips') && n.startsWith(app.exec)).map((n) => ({ f: join(dir, n), at: statSync(join(dir, n)).mtimeMs })).filter((x) => x.at >= since).sort((a, b) => b.at - a.at); } catch { /* aucun */ }
  for (const { f } of list.slice(0, 5)) { try { const c = readCrash(readFileSync(f, 'utf8')); if (c && (c.app === app.id || (!c.app && c.exec === app.exec))) return c.text; } catch { /* encore en cours d'écriture */ } }
  return '';
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const consoleOf = (root) => { try { return readFileSync(own(root, 'console'), 'utf8').slice(-2_000_000); } catch { return ''; } };
/** Ce que la console dit d'un arrêt brutal (seule source pour un iPhone). */
const consoleCrash = (text) => { const lines = text.split(/\r?\n/); const i = lines.findLastIndex((l) => /Fatal error: |\*\*\* Terminating app due to|precondition failed/i.test(l)); return i < 0 ? '' : lines.slice(i, i + 12).join('\n').slice(0, 2000); };

async function start(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const device = await chooseDevice(req.device || saved(root).last?.serial, env).catch((e) => { if (req.device) throw e; return chooseDevice('', env); });
  const app = saved(root)[device.real ? 'real' : 'sim']; if (!app || !existsSync(app.path)) throw new Error(`Aucune application construite pour ${device.real ? 'un iPhone' : 'le simulateur'} : code_xcode, action run.`);
  if (!device.real) await boot(device, env, progress);
  progress(`installation sur ${device.name}`);
  const put = await run('xcrun', device.real ? ['devicectl', 'device', 'install', 'app', '--device', device.core, app.path] : ['simctl', 'install', device.serial, app.path], { env, timeout: 5 * 60_000 });
  if (put.stopped) return { stopped: true }; if (put.code !== 0) throw new Error(`Installation impossible sur ${device.name} : ${put.out.trim().split('\n').slice(-8).join('\n').slice(-1000)}`);
  progress('lancement de l’application'); const since = Date.now();
  // La console de l'application (print, NSLog) reste ouverte après la réponse, dans un fichier : elle se lit ensuite avec code_logs.
  const fd = openSync(own(root, 'console'), 'w', 0o600);
  const args = device.real ? ['devicectl', 'device', 'process', 'launch', '--console', '--terminate-existing', '--environment-variables', '{"OS_ACTIVITY_DT_MODE":"enable","NSUnbufferedIO":"YES"}', '--device', device.core, app.id]
    : ['simctl', 'launch', '--console-pty', '--terminate-running-process', device.serial, app.id];
  const child = spawn('xcrun', args, { env, detached: true, stdio: ['ignore', fd, fd] }); closeSync(fd); let ended = false; child.on('exit', () => { ended = true; }); child.on('error', () => { ended = true; }); child.unref();
  let pid = 0; const limit = Date.now() + 90_000;
  while (Date.now() < limit && !ended) { const t = consoleOf(root); pid = Number(new RegExp(`^${app.id.replace(/\./g, '\\.')}: (\\d+)`, 'm').exec(t)?.[1] || 0); if (pid || (device.real && /Launched application/i.test(t))) break; await wait(300); }
  await wait(4000); // le temps qu'un plantage au démarrage se voie
  const live = device.real ? !ended : pid ? alive(pid) : !ended;
  writeFileSync(own(root, 'ios.json'), JSON.stringify({ ...saved(root), last: { serial: device.serial, real: !!device.real, name: device.name, pid, helper: child.pid, since, id: app.id, exec: app.exec } }), { mode: 0o600 });
  let crash = ''; if (!live) { for (let i = 0; i < 16 && !crash && !device.real; i++) { crash = crashSince(app, since - 2000); if (!crash) await wait(500); } crash ||= consoleCrash(consoleOf(root)) || consoleOf(root).trim().slice(-1000); }
  return { app: app.id, serial: device.name, alive: live, crash: maskSecrets(crash, true) };
}

async function logs(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const last = saved(root).last; if (!last) throw new Error("L'application n'a pas encore été lancée par Mia : code_xcode, action run.");
  const { env } = await xcodeEnv(shellEnv); const out = consoleOf(root).split(/\r?\n/).filter((l) => l.trim()); let system = [];
  const high = /^[WE]/i.test(req.level || ''); const mid = /^I/i.test(req.level || '');
  if (!last.real) {
    progress('lecture du journal système');
    const minutes = Math.min(120, Math.ceil((Date.now() - last.since) / 60_000) + 1); const q = last.exec.replace(/["\\]/g, '');
    // Ce qu'écrit l'application (os_log, Logger, NSLog), sans le bavardage des bibliothèques d'Apple.
    const predicate = `process == "${q}" AND ((subsystem != "" AND NOT subsystem BEGINSWITH "com.apple.") OR sender BEGINSWITH "${q}" OR sender == "Foundation")`;
    const r = await run('xcrun', ['simctl', 'spawn', last.serial, 'log', 'show', '--style', 'compact', '--last', `${minutes}m`, ...(high ? [] : ['--info', ...(mid ? [] : ['--debug'])]), '--predicate', predicate], { env, timeout: 3 * 60_000 });
    if (r.stopped) return { stopped: true }; system = r.out.split(/\r?\n/).filter((l) => /^\d{4}-\d\d-\d\d /.test(l) && (!high || /^\S+ \S+ +[EF] /.test(l)));
  }
  const lines = [...(high && system.length ? [] : [...(out.length ? ['--- Console (print, erreurs Swift) ---'] : []), ...out]), ...(system.length ? ['--- Journal système ---', ...system] : [])].map((l) => maskSecrets(l, true));
  const app = { id: last.id, exec: last.exec }; const live = alive(last.real ? last.helper : last.pid);
  return { app: last.id, serial: last.name, alive: live, crash: maskSecrets((last.real ? '' : crashSince(app, last.since - 2000)) || (live ? '' : consoleCrash(out.join('\n'))), true), ...pick(lines, req) };
}

async function list(req, shellEnv) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const all = await devices(env); const s = saved(root);
  return { devices: [...all.phones.map((p) => ({ serial: p.serial, model: `${p.name}, ${p.model}, iOS ${p.os}`, state: p.state })), ...all.sims.filter((x) => x.booted).map((x) => ({ serial: x.serial, model: `simulateur ${x.name}, iOS ${x.os}`, state: 'device' }))],
    avds: all.sims.filter((x) => !x.booted).slice(0, 25).map((x) => `${x.name}, iOS ${x.os} (${x.serial})`), apps: [s.sim && { id: s.sim.id, variant: 'simulateur' }, s.real && { id: s.real.id, variant: 'iPhone' }].filter(Boolean) };
}
async function info(req, shellEnv) {
  const root = await rootOf(req.dir); const f = xcodeProjects(root); const steps = prepareSteps(root).map((s) => s.cmd); let schemes = []; let project = ''; let note = '';
  try { const { env } = await xcodeEnv(shellEnv); project = chooseProject(root, req.project); schemes = await schemesOf(root, project, env); } catch (e) { note = e.message; }
  return { ...f, steps, project, schemes, note };
}

/** null : pas une opération d'ici. `platform: 'ios'` pour celles qui existent aussi côté Android. */
export function xcodeOp(req, shellEnv, progress) {
  const env = () => ({ ...process.env, ...shellEnv() }); const ios = req.platform === 'ios';
  if (req.op === 'platform') return rootOf(req.dir).then((root) => ({ android: existsSync(join(root, 'gradlew')) || existsSync(join(root, 'gradlew.bat')), ios: isIos(root) }));
  if (req.op === 'check') return codeOp(req, shellEnv).then(async (r) => { const root = await rootOf(req.dir); return isIos(root) ? { files: r.files + 1, rows: [...r.rows, ...await checkXcode(root, env())] } : r; });
  if (req.op === 'xcode') return ({ info: () => info(req, env()), prepare: () => prepare(req, env(), progress), build: () => build(req, env(), progress), test: () => build(req, env(), progress) }[req.action] || (() => Promise.reject(new Error(`Action inconnue : ${req.action}`))))();
  if (req.op !== 'device' || !ios) return null;
  if (req.action === 'list') return list(req, env()); if (req.action === 'logs') return logs(req, env(), progress); if (req.action === 'start') return start(req, env(), progress);
  if (req.action === 'emulator') return (async () => { const { env: e } = await xcodeEnv(env()); const all = (await devices(e)).sims; const sim = req.name ? all.find((x) => x.serial === req.name || x.name === req.name) : all[0]; if (!sim) throw new Error('Simulateur introuvable : voir code_app, action list.'); await boot(sim, e, progress); return { started: `${sim.name}, iOS ${sim.os}`, serial: sim.serial }; })();
  return Promise.reject(new Error(`Action inconnue : ${req.action}`));
}
