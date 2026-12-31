// Développer avec Mia (lib/coderun.js), iOS : projet Xcode compilé et testé en ligne de commande, application lancée sur un simulateur ou un
// iPhone, journaux et plantages, sans ouvrir Xcode. Équivalences avec Android : xcodebuild = gradlew, simctl (simulateur) et devicectl
// (iPhone) = adb, « log show » et la console de l'application = logcat, rapports .ips = trace du plantage.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { codeOp, rootOf, whyKey } from './code.mjs';
import { run, pick, maskSecrets, liveLog, follow, stoppable } from './gradle.mjs';
import { findExe, withPath } from './platform.mjs';

const BUILD_MS = 60 * 60_000;
const NAME = /^[\p{L}\d][\p{L}\d ._+()-]{0,120}$/u;   // schéma, configuration : jamais une option
const TEST = /^(?!-)[\p{L}\d_-]+(\/[\p{L}\d_]+(\/[\p{L}\d_]+(\(\))?)?)?$/u;
const DEVICE = /^[\w.-]{8,64}$/;
const SKIP = new Set(['Pods', 'Carthage', 'DerivedData', 'build', 'node_modules', 'vendor', 'src', 'target']);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (root) => createHash('sha256').update(root).digest('hex').slice(0, 16);
const own = (root, ext) => join(homedir(), '.mia', 'code', `${slug(root)}.${ext}`);
// Les outils d'Apple mêlent parfois des avertissements à leur JSON, avant comme après.
const json = (t) => { try { return JSON.parse(t); } catch { try { const end = Math.max(t.lastIndexOf('\n]'), t.lastIndexOf('\n}')); return JSON.parse(t.slice(t.search(/^[[{]/m), end < 0 ? undefined : end + 2)); } catch { return null; } } };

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

/** Schémas partagés ou personnels, lus sur le disque : ceux du projet, et des projets que cite l'espace de travail (sans les dépendances). */
export function schemesOnDisk(root, project) {
  const owners = [project]; const here = dirname(project);
  if (project.endsWith('.xcworkspace')) try { for (const m of readFileSync(join(root, project, 'contents.xcworkspacedata'), 'utf8').matchAll(/location\s*=\s*"(?:group|container):([^"]+\.xcodeproj)"/g)) if (!/(^|\/)Pods\//.test(m[1])) owners.push(join(here, m[1])); } catch { /* illisible */ }
  const out = new Set(); const take = (dir) => { try { for (const n of readdirSync(dir)) if (n.endsWith('.xcscheme')) out.add(n.slice(0, -9)); } catch { /* aucun */ } };
  for (const o of owners) { take(join(root, o, 'xcshareddata/xcschemes')); try { for (const u of readdirSync(join(root, o, 'xcuserdata'))) take(join(root, o, 'xcuserdata', u, 'xcschemes')); } catch { /* aucun */ } }
  return [...out].filter((n) => NAME.test(n) && !/^Pods-/.test(n)).sort();
}
/** Paquets Swift distants du projet : adresses, d'après le projet et les versions retenues. */
export function swiftPackages(root) {
  const urls = new Set(); const read = (p) => { try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; } }; const f = xcodeProjects(root);
  for (const p of f.projects) for (const m of read(`${p}/project.pbxproj`).matchAll(/repositoryURL = "([^"]+)"/g)) urls.add(m[1]);
  for (const p of [...f.workspaces.map((w) => `${w}/xcshareddata/swiftpm/Package.resolved`), ...f.projects.map((x) => `${x}/project.xcworkspace/xcshareddata/swiftpm/Package.resolved`)]) for (const m of read(p).matchAll(/"(?:location|repositoryURL)"\s*:\s*"([^"]+)"/g)) urls.add(m[1]);
  return [...urls].filter((u) => /^(https?:|ssh:|git@|[\w.-]+@)/.test(u));
}
const hostOf = (u) => /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^/:]+)/i.exec(u)?.[1] || '';
const STALE = /org\.swift\.swiftpm\/repositories[^\n]*No such file/i;
/** Cause probable d'un échec de dépendances, en clair ; '' sinon. */
export const whyPackages = (out) => (/could not resolve host|name or service not known|network is unreachable|connection timed out|operation timed out/i.test(out) ? '\nUn serveur de dépendances est injoignable : VPN coupé, serveur déplacé (migration), ou les deux. Le VPN d’abord : sans lui, impossible de savoir. Si le serveur a été déplacé, les adresses des paquets sont dans le projet : la version à jour de la branche principale les a peut-être déjà.'
  : whyKey(out) || (/permission denied \(publickey|could not read username|authentication failed/i.test(out) ? '\nLe serveur de dépendances refuse l’accès : clé SSH ou identifiants git de cet ordinateur.'
    : STALE.test(out) ? '\nLes paquets Swift ne sont pas récupérés (cache incomplet, souvent après un téléchargement coupé, sans VPN ou depuis un serveur déplacé) : lance code_xcode, action prepare.' : ''));

async function schemesOf(root, project, env) {
  // Le disque d'abord : « xcodebuild -list » récupère toutes les dépendances avant de répondre, et échoue sans elles.
  const disk = schemesOnDisk(root, project); if (disk.length) return disk;
  const r = await run('xcodebuild', ['-list', '-json', ...target(project)], { cwd: root, env, timeout: 15 * 60_000 });
  const j = json(r.std); const s = j?.workspace?.schemes || j?.project?.schemes;
  if (!s) throw new Error(`Schémas illisibles : ${r.out.trim().split('\n').slice(-6).join('\n').slice(-800)}${whyPackages(r.out)}`);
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
/** « simctl list -j ». La première réponse après l'installation ou un démarrage peut prendre plus d'une minute : un échec se dit, ce n'est pas « aucun ». */
async function simctl(env, ...what) {
  const r = await run('xcrun', ['simctl', 'list', '-j', ...what], { env, timeout: 5 * 60_000 }); const j = json(r.std);
  if (!j) throw new Error(`Les simulateurs ne répondent pas${r.late ? ' (plus de 5 minutes)' : ''} : ${r.out.trim().slice(-300) || 'sans explication'}`);
  return j;
}
/** iPhone simulé à créer : système installé mais sans aucun appareil, le plus récent d'abord ; null s'il n'y en a pas. */
export function missingSim(runtimes, sims) {
  const rt = (runtimes?.runtimes || []).filter((r) => /SimRuntime\.iOS-/.test(r.identifier) && r.isAvailable !== false).map((r) => ({ ...r, os: /iOS-([\d-]+)$/.exec(r.identifier)[1].replace(/-/g, '.') }))
    .filter((r) => !sims.some((s) => s.os === r.os)).sort((a, b) => (newer(a.os, b.os) ? -1 : 1))[0];
  if (!rt) return null;
  const types = (rt.supportedDeviceTypes?.length ? rt.supportedDeviceTypes : runtimes.devicetypes || []).filter((t) => /^iPhone/.test(t.name)); const n = (t) => Number(/^iPhone (\d+)$/.exec(t.name)?.[1] || 0);
  const type = types.slice().sort((a, b) => n(b) - n(a))[0]; return type ? { name: type.name, os: rt.os, type: type.identifier, runtime: rt.identifier } : null;
}
async function simState(env) { const { sims } = await devices(env); return { sims, create: missingSim(await simctl(env), sims) }; }
async function createSim(env, c) { const r = await run('xcrun', ['simctl', 'create', c.name, c.type, c.runtime], { env, timeout: 3 * 60_000 }); if (r.code !== 0) throw new Error(`Création impossible : ${r.out.trim().slice(-400)}`); }
async function devices(env) {
  const sims = simulators(await simctl(env, 'devices', 'available'));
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
  if (!s) { const c = missingSim(await simctl(env), []); throw new Error(c ? `iOS ${c.os} est installé, mais aucun iPhone simulé n'est créé : code_xcode, action simulator le crée en quelques secondes, sans rien télécharger.` : "Aucun simulateur iOS installé : propose de l'installer (code_xcode, action simulator, plusieurs Go), ou de brancher un iPhone."); }
  return s;
}
/** Simulateur allumé dont on veut l'écran ; un iPhone branché n'a pas de commande pour cela. */
export async function simulatorOn(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); progress('recherche du simulateur');
  const sim = await chooseDevice(req.device, env);
  if (sim.real) throw new Error("Mia ne filme pas l'écran d'un iPhone branché, seulement un simulateur. Sur le Mac : QuickTime, Nouvel enregistrement vidéo, puis choisir l'iPhone comme caméra ; ou l'enregistrement de l'écran de l'iPhone.");
  if (!sim.booted) throw new Error(`Le simulateur ${sim.name} est éteint : lance d'abord l'application (code_xcode, action run, ou code_app).`);
  return { root, env, sim };
}
async function boot(sim, env, progress) {
  if (sim.booted) return;
  progress(`démarrage du simulateur ${sim.name}`);
  await run('xcrun', ['simctl', 'boot', sim.serial], { env });
  await run('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', sim.serial], { env }); // sans écran : le simulateur marche quand même
  const r = await run('xcrun', ['simctl', 'bootstatus', sim.serial, '-b'], { env, timeout: 12 * 60_000 });
  if (r.stopped) throw new Error("Arrêté par l'utilisateur."); if (r.code !== 0) throw new Error(`Le simulateur ${sim.name} ne démarre pas : ${r.out.trim().slice(-300)}`);
}

// ---------- Compiler, tester ----------

/** Sortie de xcodebuild → erreurs à leur ligne, tests, cause. */
export function parseXcode(out, root = '') {
  const errors = []; const seen = new Set(); const failures = []; const tests = new Map(); const warned = new Set(); const wrong = [];
  // /var et /tmp sont des liens vers /private sur macOS : Xcode écrit les uns, git les autres.
  const short = (f) => { const r = root && relative(root, root.startsWith('/private/') && !f.startsWith('/private/') ? `/private${f}` : f); return r && !r.startsWith('..') ? r.split(sep).join('/') : f; };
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
  const at = out.search(/Could not resolve package dependencies/); if (at >= 0) wrong.push(...out.slice(at).split('\n').slice(0, 8).map((l) => l.trim()).filter((l) => l && !wrong.includes(l)));
  const macros = [...new Set([...out.matchAll(/(Macro|Plugin) ["“]([^"”\n]+)["”] from (?:package|project) ["“]([^"”\n]+)["”] must be enabled/g)].map((m) => `${m[2]} (paquet ${m[3]}${m[1] === 'Plugin' ? ', extension de compilation' : ''})`))].slice(0, 30);
  const text = wrong.join('\n') + whyPackages(out);
  const sign = /requires a (?:provisioning profile|development team)|No profiles for|No Accounts|Signing for|code signing|No signing certificate/i.test(out) ? '\nSignature : une application ne va sur un vrai iPhone que signée par une équipe Apple. Première fois : ouvrir le projet dans Xcode, Réglages → Comptes, puis choisir l’équipe. Le simulateur n’en a pas besoin.' : '';
  return { ...(macros.length ? { macros } : {}), errors: errors.slice(0, 40), errorCount: errors.length, warnings: warned.size, failed: [], wrong: (text + sign).slice(0, 3000), tests: { total: tests.size, skipped: [...tests.values()].filter((v) => v === 'skipped').length, failures: failures.slice(0, 20), failed: Math.max([...tests.values()].filter((v) => v === 'failed').length, new Set(failures.map((f) => f.test)).size) } };
}

/** Versions des paquets Swift retenues : l'accord donné à leurs macros ne vaut que pour elles. */
const pinned = (root) => { const f = xcodeProjects(root); const t = [...f.workspaces.map((w) => `${w}/xcshareddata/swiftpm/Package.resolved`), ...f.projects.map((x) => `${x}/project.xcworkspace/xcshareddata/swiftpm/Package.resolved`)].map((p) => { try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; } }).join(''); return t ? createHash('sha256').update(t).digest('hex') : ''; };
const keep = (root, more) => { mkdirSync(dirname(own(root, 'x')), { recursive: true, mode: 0o700 }); writeFileSync(own(root, 'ios.json'), JSON.stringify({ ...saved(root), ...more }), { mode: 0o600 }); };
const saved = (root) => { try { return JSON.parse(readFileSync(own(root, 'ios.json'), 'utf8')); } catch { return {}; } };

async function build(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const test = req.action === 'test';
  const tests = (Array.isArray(req.tests) ? req.tests : []).map(String); if (!tests.every((t) => TEST.test(t))) throw new Error('Filtre de tests invalide : Cible, Cible/Classe ou Cible/Classe/test.');
  if (req.configuration && !NAME.test(req.configuration)) throw new Error('Configuration invalide.');
  const project = chooseProject(root, req.project); progress('lecture du projet'); const scheme = await chooseScheme(root, project, req.scheme, env);
  const device = await chooseDevice(req.device, env); if (test && !device.real) await boot(device, env, progress);
  const common = [...target(project), '-scheme', scheme, ...(req.configuration ? ['-configuration', req.configuration] : []), '-destination', `id=${device.serial}`];
  const versions = pinned(root); if (req.macros && versions) keep(root, { macrosOk: versions }); const macros = req.macros || (versions && saved(root).macrosOk === versions) ? ['-skipMacroValidation', '-skipPackagePluginValidation'] : [];
  const start = Date.now(); progress('démarrage de Xcode'); const live = liveLog(root); live(`$ xcodebuild ${common.join(' ')} ${test ? 'test' : 'build'}`);
  const onLine = (l) => {
    live(l);
    const f = /^(?:SwiftCompile|CompileSwift|CompileC|SwiftEmitModule)\b.* (\/\S+\.(?:swift|m|mm|c|cpp))(?: |$)/.exec(l)?.[1]; const t = /in target '([^']+)'/.exec(l)?.[1]; const c = /^Test [Cc]ase '(.+?)' started/.exec(l)?.[1];
    if (c) progress(`test ${c}`); else if (f) progress(`compilation de ${basename(f)}`); else if (/^(Resolve Package Graph|Fetching|Cloning|Checking out)/.test(l)) progress('récupération des dépendances'); else if (t) progress(`construction de ${t}`);
  };
  const r = await run('xcodebuild', [...common, ...macros, ...tests.map((t) => `-only-testing:${t}`), test ? 'test' : 'build', 'COMPILER_INDEX_STORE_ENABLE=NO'], { cwd: root, env, timeout: BUILD_MS, onLine });
  live.end(); const out = maskSecrets(r.out); const parsed = parseXcode(out, root); if (!test) delete parsed.tests;
  const done = r.code === 0; let note = ''; keep(root, { macros: parsed.macros || [] });
  if (done && !test) {
    const shown = await run('xcodebuild', ['-showBuildSettings', '-json', ...common], { cwd: root, env, timeout: 10 * 60_000 }); const j = json(shown.std) || [];
    const apps = j.map((x) => x.buildSettings || {}).filter((b) => b.WRAPPER_EXTENSION === 'app' && b.PRODUCT_BUNDLE_IDENTIFIER).map((b) => ({ id: b.PRODUCT_BUNDLE_IDENTIFIER, path: join(b.TARGET_BUILD_DIR, b.WRAPPER_NAME), exec: b.EXECUTABLE_NAME || b.WRAPPER_NAME.replace(/\.app$/, '') })).filter((a) => existsSync(a.path));
    if (apps.length) keep(root, { [device.real ? 'real' : 'sim']: { ...apps[0], scheme, project } });
    else note = `Application construite introuvable : ${j.length ? 'ce schéma n’en produit pas, ou pas à l’endroit annoncé' : `réglages du projet illisibles (${maskSecrets(shown.out).trim().slice(-300)})`}.`;
  }
  return { done, ...(note ? { note } : {}), stopped: r.stopped, late: r.late, took: Date.now() - start, ...parsed, scheme, device: `${device.name}, iOS ${device.os}`, serial: device.serial, tail: done ? '' : out.trimEnd().split('\n').slice(-40).join('\n').slice(-4000) };
}

/** Dépendances et projet générés : CocoaPods, XcodeGen ou Tuist, selon ce que le dépôt déclare. */
export function prepareSteps(root) {
  const f = xcodeProjects(root); const steps = [];
  for (const d of f.xcodegen) steps.push({ dir: d, cmd: ['xcodegen', 'generate'] });
  if (f.tuist.length) { const d = f.tuist.sort((a, b) => a.length - b.length)[0]; steps.push({ dir: d, cmd: ['tuist', 'install'] }, { dir: d, cmd: ['tuist', 'generate', '--no-open'] }); }
  for (const d of f.pods) { const up = [d, '.'].find((x) => { try { return /cocoapods/i.test(readFileSync(join(root, x, 'Gemfile'), 'utf8')); } catch { return false; } }); if (up) steps.push({ dir: up, cmd: ['bundle', 'install'] }); steps.push({ dir: d, cmd: up ? ['bundle', 'exec', 'pod', 'install'] : ['pod', 'install'] }); }
  // Paquets Swift : récupérés par Xcode, sans compiler. Seulement si le projet est déjà là (pas à générer d'abord).
  if (swiftPackages(root).length) try { const project = chooseProject(root, ''); const scheme = schemesOnDisk(root, project); const name = basename(project).replace(/\.xc\w+$/, ''); const s = scheme.includes(name) ? name : scheme[0]; steps.push({ dir: '.', cmd: ['xcodebuild', '-resolvePackageDependencies', ...target(project), ...(s ? ['-scheme', s] : [])] }); } catch { /* projet à préciser */ }
  return steps;
}
async function prepare(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const steps = prepareSteps(root); env.LANG ||= 'fr_FR.UTF-8'; // CocoaPods refuse un terminal sans UTF-8
  if (JSON.stringify(steps.map((s) => s.cmd)) !== JSON.stringify(req.steps)) throw new Error('la préparation a changé depuis la carte : recommence.');
  for (const s of steps) {
    progress(s.cmd.join(' ')); const go = (more = []) => run(s.cmd[0], [...s.cmd.slice(1), ...more], { cwd: join(root, s.dir), env, timeout: BUILD_MS, onLine: (l) => { const m = /^(Fetching|Cloning|Checking out|Installing) (.{1,120})/.exec(l.trim()); if (m) progress(`${m[1]} ${m[2]}`); } });
    let r = await go();
    // Cache commun de SwiftPM incomplet : récupérés une fois sans lui, plutôt que de le vider.
    if (r.code !== 0 && !r.stopped && s.cmd[0] === 'xcodebuild' && STALE.test(r.out)) r = await go(['-disablePackageRepositoryCache']);
    if (r.stopped) return { stopped: true }; if (r.code !== 0) throw new Error(`« ${s.cmd.join(' ')} » a échoué : ${maskSecrets(r.out).trim().split('\n').slice(-12).join('\n').slice(-1500)}${whyPackages(r.out)}`);
  }
  return { ran: steps.map((s) => s.cmd.join(' ')) };
}

/** Installe le simulateur iOS qui va avec ce Xcode (plusieurs Go). */
async function installSimulator(req, shellEnv, progress) {
  await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); progress('demande à Apple');
  const r = await run('xcodebuild', ['-downloadPlatform', 'iOS'], { env, timeout: 6 * 3600_000, onLine: (l) => { const m = /([\d.,]+) ?%/.exec(l); if (m) progress(`${m[1]} %`); else if (l.trim()) progress(l.trim().slice(0, 120)); } });
  if (r.stopped) return { stopped: true }; if (r.code !== 0) throw new Error(`Installation impossible : ${r.out.trim().split(/[\r\n]+/).slice(-6).join('\n').slice(-800)}${whyPackages(r.out)}`);
  // Xcode met parfois du temps à voir ce qu'il vient d'installer, et n'y crée pas toujours d'appareil.
  let s = await simState(env); for (let i = 0; i < 12 && !s.sims.length && !s.create; i++) { progress('vérification du simulateur'); await wait(5000); s = await simState(env); }
  if (!s.sims.length && s.create) { progress(`création de ${s.create.name}`); await createSim(env, s.create); s = await simState(env); }
  return { sims: simNames(s.sims) };
}
const simNames = (sims) => sims.slice(0, 8).map((s) => `${s.name}, iOS ${s.os}`);
/** Ce qu'il y a à faire pour avoir un simulateur : `create` seulement si le système est déjà là. */
async function lookSims(req, shellEnv) { await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const s = await simState(env); return { sims: simNames(s.sims), create: s.create }; }
async function makeSim(req, shellEnv, progress) {
  await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const { create } = await simState(env); if (!create || create.type !== req.create?.type || create.runtime !== req.create?.runtime) throw new Error('les simulateurs ont changé depuis la carte : recommence.');
  progress(`création de ${create.name}`); await createSim(env, create); return { sims: simNames((await devices(env)).sims) };
}

/** Skills d'Apple, livrés avec Xcode 27 et exportés par Xcode lui-même : [{ name, text, extra }]. Avant Xcode 27 : aucun, et la version. */
async function appleSkills(shellEnv) {
  const { env, version } = await xcodeEnv(shellEnv); if (newer('27', version)) return { version, skills: [] };
  const dir = mkdtempSync(join(tmpdir(), 'mia-skills-'));
  try {
    // Dossier à créer par Xcode, puis dossier déjà là : la documentation ne dit pas lequel il attend.
    const out = join(dir, 'skills'); const ask = () => run('xcrun', ['agent', 'skills', 'export', '--output-dir', out], { env, timeout: 60_000 });
    let r = await ask(); if (r.code !== 0) { mkdirSync(out, { recursive: true }); r = await ask(); } const skills = []; let size = 0;
    const walk = (d, depth) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) { if (depth < 4) walk(f, depth + 1); } else if (e.name === 'SKILL.md') { const text = readFileSync(f, 'utf8'); if (text.length > 100_000 || size + text.length > 600_000) continue; size += text.length; skills.push({ name: basename(d), text, extra: readdirSync(d, { recursive: true }).map(String).filter((n) => n !== 'SKILL.md' && /\.\w+$/.test(n)).slice(0, 30) }); } } };
    walk(dir, 0); if (!skills.length && r.code !== 0) throw new Error(`Xcode n'a pas exporté ses skills : ${r.out.trim().slice(-300)}`); return { version, skills };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ---------- Vérifier le poste ----------

export async function checkXcode(root, shellEnv) {
  const f = xcodeProjects(root); const rows = []; const add = (name, wanted, found, ok, fix = '') => rows.push({ name, wanted, found, ok, ...(fix ? { fix } : {}) });
  const read = (p) => { try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; } };
  let x; try { x = await xcodeEnv(shellEnv); } catch (e) { add('Xcode', read('.xcode-version').trim() || 'installé', 'inutilisable', false, e.message); return rows; }
  const want = read('.xcode-version').trim(); add('Xcode', want || 'installé', x.version, !want || x.version === want || x.version.startsWith(`${want}.`) ? true : null, want && !x.version.startsWith(want) ? `le projet est fait pour Xcode ${want}` : '');
  if ((await run('xcodebuild', ['-checkFirstLaunchStatus'], { env: x.env })).code !== 0) add('Composants de Xcode', 'installés', 'incomplets', null, 'dans un terminal : sudo xcodebuild -runFirstLaunch');
  let sims = []; let list = []; let create = null; let down = ''; try { ({ sims, phones: list } = await devices(x.env)); if (!sims.length) create = missingSim(await simctl(x.env), sims); } catch (e) { down = e.message; }
  const versions = [...new Set(sims.map((s) => s.os))];
  const mins = f.projects.flatMap((p) => [...read(`${p}/project.pbxproj`).matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([\d.]+)/g)].map((m) => m[1])).sort((a, b) => (newer(a, b) ? -1 : 1)); const min = mins[0] || '';
  const fits = versions.some((v) => !min || !newer(min, v)); add('Simulateur iOS', min ? `iOS ${min} ou plus` : 'un simulateur', versions.length ? `iOS ${versions.join(', ')}` : create ? `iOS ${create.os} installé, aucun appareil créé` : down ? 'pas de réponse' : 'aucun', down ? null : fits, fits ? '' : down || (create ? 'code_xcode, action simulator (création immédiate, sans téléchargement)' : 'code_xcode, action simulator (plusieurs Go)'));
  const packages = swiftPackages(root);
  if (packages.length) {
    const hosts = [...new Set(packages.map(hostOf))].filter(Boolean).slice(0, 12); const down = [];
    await Promise.all(hosts.map((h) => Promise.race([lookup(h), wait(4000).then(() => { throw new Error('délai'); })]).catch(() => { down.push(h); })));
    add('Paquets Swift', `${packages.length} dépôt(s) distant(s)`, down.length ? `serveur introuvable : ${down.join(', ')}` : 'serveurs trouvés', down.length ? false : null, down.length ? 'connecter le VPN ; si le serveur a été déplacé, mettre le dépôt à jour (nouvelles adresses des paquets) ; puis code_xcode, action prepare' : 's’ils ne sont pas encore récupérés : code_xcode, action prepare');
  }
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
// 0 : numéro inconnu. process.kill(0) répondrait toujours oui, il vise le groupe de l'hôte.
const alive = (pid) => { if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** Numéro de l'application d'après le simulateur lui-même : 0 si elle ne tourne pas, null s'il ne le dit pas. */
async function simPid(env, serial, id) {
  const r = await run('xcrun', ['simctl', 'spawn', serial, 'launchctl', 'list'], { env, timeout: 30_000 }); if (r.code !== 0 || !/^PID\s/m.test(r.std)) return null;
  const l = r.std.split(/\r?\n/).find((x) => x.includes(`UIKitApplication:${id}[`)); return Number(/^\s*(\d+)\s/.exec(l || '')?.[1] || 0);
}
const launched = (text, id) => Number(new RegExp(`^${id.replace(/\./g, '\\.')}: (\\d+)\\s*$`, 'm').exec(text)?.[1] || 0);
/** Plantage : la phrase de la console (message de l'erreur) et le rapport du Mac (pile), l'un pouvant manquer ou taire la cause. */
const bothCrash = (said, report) => (!said || !report || report.includes(said.split('\n')[0].replace(/^.*?Fatal error: /, '')) ? report || said : `${said}\n\n${report}`);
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
  // « simctl launch --console-pty » n'écrit le numéro de l'application qu'à sa fermeture (vu sur un vrai Mac) : il se demande au simulateur.
  let pid = 0; let limit = Date.now() + 90_000; let mute = false;
  while (Date.now() < limit && !ended) {
    if (device.real) { if (/Launched application/i.test(consoleOf(root))) break; } else if ((pid = launched(consoleOf(root), app.id))) break;
    else if (!mute) { const p = await simPid(env, device.serial, app.id); if (p) { pid = p; break; } if (p === null) { mute = true; limit = Math.min(limit, Date.now() + 10_000); } }
    await wait(300);
  }
  await wait(4000); // le temps qu'un plantage au démarrage se voie
  const told = device.real ? null : await simPid(env, device.serial, app.id); if (told) pid = told;
  const live = told !== null ? told > 0 : !device.real && pid ? alive(pid) : !ended;
  writeFileSync(own(root, 'ios.json'), JSON.stringify({ ...saved(root), last: { serial: device.serial, real: !!device.real, name: device.name, pid, helper: child.pid, since, id: app.id, exec: app.exec } }), { mode: 0o600 });
  let crash = ''; if (!live) { for (let i = 0; i < 16 && !crash && !device.real; i++) { crash = crashSince(app, since - 2000); if (!crash) await wait(500); } crash = bothCrash(consoleCrash(consoleOf(root)), crash); }
  return { app: app.id, serial: device.name, alive: live, crash: maskSecrets(crash, true), said: live || crash ? '' : maskSecrets(consoleOf(root).trim().slice(-1000), true) };
}

async function logs(req, shellEnv, progress) {
  const root = await rootOf(req.dir); const last = saved(root).last; if (!last) throw new Error("L'application n'a pas encore été lancée par Mia : code_xcode, action run.");
  const { env } = await xcodeEnv(shellEnv); const out = consoleOf(root).split(/\r?\n/).filter((l) => l.trim() && !launched(l, last.id)); let system = []; const notes = [];
  const high = /^[WE]/i.test(req.level || ''); const mid = /^I/i.test(req.level || '');
  if (!last.real) {
    progress('lecture du journal système');
    const minutes = Math.min(120, Math.ceil((Date.now() - last.since) / 60_000) + 1);
    const r = await run('xcrun', ['simctl', 'spawn', last.serial, 'log', 'show', '--style', 'compact', '--last', `${minutes}m`, ...(high ? [] : ['--info', ...(mid ? [] : ['--debug'])]), '--predicate', ownLines(last.exec)], { env, timeout: 3 * 60_000 });
    if (r.stopped) return { stopped: true }; system = r.std.split(/\r?\n/).filter((l) => /^\d{4}-\d\d-\d\d /.test(l) && !/^\S+ \S+ +A /.test(l) && (!high || /^\S+ \S+ +[EF] /.test(l)));
    if (r.code !== 0) notes.push(`Journal système illisible${r.late ? ' (plus de 3 minutes)' : ''} : ${r.out.trim().slice(-300)}`); else if (!system.length) notes.push(`Journal système lu : rien de l’application sur ${minutes} min${high ? ' à ce niveau' : ''}.`);
  }
  const lines = [...(high && system.length ? [] : [...(out.length ? ['--- Console (print, erreurs Swift) ---'] : []), ...out]), ...(system.length ? ['--- Journal système ---', ...system] : [])].map((l) => maskSecrets(l, true));
  const app = { id: last.id, exec: last.exec }; const told = last.real ? null : await simPid(env, last.serial, last.id); const live = told !== null ? told > 0 : alive(last.real ? last.helper : last.pid);
  if (!last.real && live && !alive(last.helper)) notes.push('La console (print) ne suit plus l’application : relancée hors de Mia, ou liaison coupée. code_app, action restart la rouvre.');
  return { app: last.id, serial: last.name, alive: live, crash: maskSecrets(bothCrash(consoleCrash(out.join('\n')), last.real ? '' : crashSince(app, last.since - 2000)), true), notes, ...pick(lines, req) };
}

/** Ce qu'écrit l'application, sans le bavardage des bibliothèques d'Apple (os_log, Logger, NSLog). */
const ownLines = (exec) => { const q = exec.replace(/["\\]/g, ''); return `process == "${q}" AND ((subsystem != "" AND NOT subsystem BEGINSWITH "com.apple.") OR sender BEGINSWITH "${q}" OR sender == "Foundation")`; };
/** Console et journal système en direct ; finit à l'arrêt, ou quand Mia relance l'application ailleurs (`again`). */
async function tail(req, shellEnv, emit) {
  const root = await rootOf(req.dir); const last = saved(root).last; if (!last) throw new Error("L'application n'a pas encore été lancée par Mia : demandez-lui de la lancer.");
  const { env } = await xcodeEnv(shellEnv); emit({ source: `${last.id} sur ${last.name}${last.real ? ' (console seulement)' : ''}` });
  const mark = stoppable(); let moved = false; const watch = setInterval(() => { const now = saved(root).last; if (now && (now.serial !== last.serial || now.id !== last.id)) moved = true; }, 1000);
  const done = () => mark.stopped || moved; let fatal = 0;
  const files = follow(own(root, 'console'), (l) => { if (!l.trim()) return; if (/Fatal error: |\*\*\* Terminating app due to/.test(l)) fatal = 12; const crash = fatal > 0; if (crash) fatal--; emit({ level: crash ? 'F' : 'I', text: maskSecrets(l, true), ...(crash ? { crash: true } : {}) }); }, { until: done, onReset: () => { fatal = 0; emit({ reset: true }); } });
  let stream = Promise.resolve();
  if (!last.real) {
    const LEVEL = { Db: 'D', I: 'I', Df: 'I', E: 'E', F: 'F' };
    stream = run('xcrun', ['simctl', 'spawn', last.serial, 'log', 'stream', '--style', 'compact', '--level', 'debug', '--predicate', ownLines(last.exec)], { env, timeout: 12 * 3600_000, onLine: (l) => { const m = /^\d{4}-\d\d-\d\d (\d\d:\d\d:\d\d)\.\d+ +(\w+) +(.*)$/.exec(l); if (m && m[2] !== 'A') emit({ level: LEVEL[m[2]] || 'I', at: m[1], text: maskSecrets(m[3], true) }); } });
  }
  await files; clearInterval(watch); mark.end(); if (moved) return { ended: true, again: true }; await stream; return { ended: true };
}

async function list(req, shellEnv) {
  const root = await rootOf(req.dir); const { env } = await xcodeEnv(shellEnv); const all = await devices(env); const s = saved(root);
  return { devices: [...all.phones.map((p) => ({ serial: p.serial, model: `${p.name}, ${p.model}, iOS ${p.os}`, state: p.state })), ...all.sims.filter((x) => x.booted).map((x) => ({ serial: x.serial, model: `simulateur ${x.name}, iOS ${x.os}`, state: 'device' }))],
    avds: all.sims.filter((x) => !x.booted).slice(0, 25).map((x) => `${x.name}, iOS ${x.os} (${x.serial})`), apps: [s.sim && { id: s.sim.id, variant: 'simulateur' }, s.real && { id: s.real.id, variant: 'iPhone' }].filter(Boolean) };
}
async function info(req, shellEnv) {
  const root = await rootOf(req.dir); const f = xcodeProjects(root); const steps = prepareSteps(root).map((s) => s.cmd); let schemes = []; let project = ''; let note = '';
  try { const { env } = await xcodeEnv(shellEnv); project = chooseProject(root, req.project); schemes = await schemesOf(root, project, env); } catch (e) { note = e.message; }
  return { ...f, steps, project, schemes, note, macros: saved(root).macros || [] };
}

/** null : pas une opération d'ici. `platform: 'ios'` pour celles qui existent aussi côté Android. */
export function xcodeOp(req, shellEnv, progress, emit = () => {}) {
  const env = () => ({ ...process.env, ...shellEnv() }); const ios = req.platform === 'ios';
  if (req.op === 'platform') return rootOf(req.dir).then((root) => ({ android: existsSync(join(root, 'gradlew')) || existsSync(join(root, 'gradlew.bat')), ios: isIos(root) }));
  if (req.op === 'check') return codeOp(req, shellEnv).then(async (r) => { const root = await rootOf(req.dir); return isIos(root) ? { files: r.files + 1, rows: [...r.rows, ...await checkXcode(root, env())] } : r; });
  if (req.op === 'xcode') return ({ skills: () => appleSkills(env()), info: () => info(req, env()), prepare: () => prepare(req, env(), progress), simulators: () => lookSims(req, env()), create: () => makeSim(req, env(), progress), simulator: () => installSimulator(req, env(), progress), build: () => build(req, env(), progress), test: () => build(req, env(), progress) }[req.action] || (() => Promise.reject(new Error(`Action inconnue : ${req.action}`))))();
  if (req.op !== 'device' || !ios) return null;
  if (req.action === 'tail') return tail(req, env(), emit);
  if (req.action === 'list') return list(req, env()); if (req.action === 'logs') return logs(req, env(), progress); if (req.action === 'start') return start(req, env(), progress);
  if (req.action === 'emulator') return (async () => { const { env: e } = await xcodeEnv(env()); const all = (await devices(e)).sims; const sim = req.name ? all.find((x) => x.serial === req.name || x.name === req.name) : all[0]; if (!sim) throw new Error('Simulateur introuvable : voir code_app, action list.'); await boot(sim, e, progress); return { started: `${sim.name}, iOS ${sim.os}`, serial: sim.serial }; })();
  return Promise.reject(new Error(`Action inconnue : ${req.action}`));
}
