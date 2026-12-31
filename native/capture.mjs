// Développer avec Mia : photo ou vidéo de l'écran d'un appareil, pour montrer dans une merge request que ça marche. Android par adb, iOS sur
// simulateur seulement (aucune commande simple d'Apple pour un iPhone branché). Les fichiers restent dans ~/.mia/captures, sur cet ordinateur.
import { closeSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { adbDevices, chooseSerial, run } from './gradle.mjs';
import { simulatorOn } from './xcode.mjs';
import { findExe, withPath } from './platform.mjs';

const MAX_S = 180; // limite de screenrecord, reprise pour iOS
const BITS = 4_000_000; // par défaut 20 Mbit/s : trop lourd pour être joint
const NAME = /^[\w.-]{1,120}\.(png|mp4)$/;
const VIEW_MAX = 80_000_000;
const CHUNK = 480_000; // Chrome refuse un message de plus de 1 Mo
const TEMP = '/data/local/tmp/mia-capture-'; // hors de la galerie de l'appareil, illisible par ses applications

const folder = () => join(homedir(), '.mia', 'captures');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const tail = (r) => r.out.trim().slice(-300) || 'sans explication';

let ending = null;
/** « Terminer » : la vidéo en cours est arrêtée proprement et gardée. */
export function finishCapture() { ending?.(); }

const pad = (n) => String(n).padStart(2, '0');
/** « panier-2026-12-31-14h05-09.mp4 » : reconnaissable quand on le glisse dans la merge request. */
export function captureName(root, video, d = new Date()) {
  const repo = basename(root).normalize('NFD').replace(/[^\w.-]+/g, '').slice(0, 60) || 'capture';
  return `${repo}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}h${pad(d.getMinutes())}-${pad(d.getSeconds())}.${video ? 'mp4' : 'png'}`;
}

/** Attend la fin d'un enregistrement ; `stop()` l'arrête proprement, une seule fois, au plus tôt quand `ready` est tenue. */
async function recordUntil(done, ready, stop, emit) {
  let asked; const wanted = new Promise((r) => { asked = r; }); ending = asked;
  let timer;
  try {
    const first = await Promise.race([ready.then(() => 'prêt'), done.then(() => 'fini')]);
    if (first === 'fini') return { early: true, r: await done };
    const since = Date.now(); emit({ rec: true });
    timer = setTimeout(asked, MAX_S * 1000);
    const how = await Promise.race([wanted.then(() => 'arrêt'), done.then(() => 'fini')]);
    const seconds = Math.round((Date.now() - since) / 1000); // avant la fermeture du fichier, parfois longue
    if (how === 'arrêt') await stop();
    const r = await done;
    return { r, seconds: Math.min(seconds, MAX_S), full: seconds >= MAX_S - 1 };
  } finally { clearTimeout(timer); ending = null; }
}

async function android(req, shellEnv, progress, emit, name) {
  const { root, adb, devices } = await adbDevices(req, shellEnv, progress);
  const serial = chooseSerial(devices, req.device); const on = (args, o) => adb(['-s', serial, ...args], o);
  const file = name(root); const local = join(folder(), file); const remote = `${TEMP}${Date.now()}.${req.video ? 'mp4' : 'png'}`;
  await on(['shell', `rm -f ${TEMP}*`]); // reste d'une capture coupée net
  let rec = {};
  try {
    if (req.video) {
      const pids = async () => (await on(['shell', 'pidof', 'screenrecord'])).out.trim().split(/\s+/).filter((p) => /^\d+$/.test(p));
      const before = await pids(); let mine = '';
      const done = on(['shell', 'screenrecord', '--time-limit', String(MAX_S), '--bit-rate', String(BITS), remote], { timeout: (MAX_S + 60) * 1000 });
      let over = false; done.then(() => { over = true; });
      const ready = (async () => { while (!over && !(mine = (await pids()).find((p) => !before.includes(p)) || '')) await wait(200); if (over) await new Promise(() => {}); })();
      // SIGINT sur l'appareil : screenrecord ferme son fichier. Couper adb ici laisserait une vidéo illisible.
      rec = await recordUntil(done, ready, () => on(['shell', 'kill', '-2', mine]), emit);
      if (rec.r.stopped) return { stopped: true };
      if (rec.early) throw new Error(`Cet appareil ne filme pas son écran : ${tail(rec.r)}`);
    } else {
      const r = await on(['shell', 'screencap', '-p', remote]); if (r.stopped) return { stopped: true };
      if (r.code !== 0) throw new Error(`Photo impossible : ${tail(r)}`);
    }
    progress('copie sur cet ordinateur');
    const r = await on(['pull', remote, local], { timeout: 3 * 60_000 }); if (r.stopped) return { stopped: true };
    if (r.code !== 0) throw new Error(`Capture faite, mais l'appareil ne la rend pas (débranché ?) : ${tail(r)}`);
  } finally { await on(['shell', 'rm', '-f', remote]); }
  return { file, local, device: devices.find((d) => d.serial === serial)?.model || serial, ...rec };
}

async function ios(req, shellEnv, progress, emit, name) {
  const { root, env, sim } = await simulatorOn(req, shellEnv, progress);
  const file = name(root); const local = join(folder(), file); const io = (args, o) => run('xcrun', ['simctl', 'io', sim.serial, ...args], { env, ...o });
  let rec = {};
  if (req.video) {
    let started; const ready = new Promise((r) => { started = r; });
    const abort = new AbortController();
    // h264 : le format par défaut (HEVC) ne se lit pas dans tous les navigateurs.
    const done = io(['recordVideo', '--codec', 'h264', '--force', local], { timeout: (MAX_S + 120) * 1000, soft: 'SIGINT', interrupt: abort.signal, onLine: (l) => { if (/Recording started/i.test(l)) started(); } });
    rec = await recordUntil(done, ready, () => abort.abort(), emit);
    if (rec.r.stopped) return { stopped: true };
    if (rec.early) throw new Error(`Le simulateur ne filme pas : ${tail(rec.r)}`);
  } else {
    const r = await io(['screenshot', '--type=png', local]); if (r.stopped) return { stopped: true };
    if (r.code !== 0) throw new Error(`Photo impossible : ${tail(r)}`);
  }
  return { file, local, device: `${sim.name}, iOS ${sim.os}`, ...rec };
}

async function capture(req, shellEnv, progress, emit) {
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  const o = await (req.platform === 'ios' ? ios : android)(req, shellEnv, progress, emit, (root) => captureName(root, !!req.video));
  if (o.stopped) return { stopped: true };
  // Un enregistrement coupé net donne un fichier sans index (« moov »), que rien ne lit : le dire plutôt que de le donner.
  let data = Buffer.alloc(0); try { data = readFileSync(o.local); } catch { /* absent */ }
  if (!data.length || (req.video && !data.includes('moov'))) { rmSync(o.local, { force: true }); throw new Error(req.video ? "La vidéo est vide ou incomplète : l'écran n'a peut-être pas changé, ou l'appareil a coupé. Recommence." : 'La photo est vide. Recommence.'); }
  return { file: o.file, size: data.length, device: o.device, ...(req.video ? { seconds: o.seconds, full: !!o.full } : {}) };
}

/** Fichier de capture demandé par son nom seul ; jamais un chemin. */
function captured(name) {
  if (!NAME.test(name || '')) throw new Error('Nom de capture invalide.');
  const file = join(folder(), name); let size; try { size = statSync(file).size; } catch { throw new Error('Cette capture n’est pas sur cet ordinateur (faite ailleurs, ou effacée).'); }
  return { file, size };
}
async function read(req, emit) {
  const { file, size } = captured(req.file); if (size > VIEW_MAX) throw new Error('Vidéo trop lourde pour être montrée ici : ouvrez son dossier.');
  const fd = openSync(file, 'r'); const buf = Buffer.alloc(CHUNK);
  try { for (let n; (n = readSync(fd, buf, 0, CHUNK, null)) > 0;) emit.data(buf.subarray(0, n).toString('base64')); } finally { closeSync(fd); }
  return { size };
}
async function reveal(req, env) {
  const { file } = captured(req.file); const os = process.platform;
  const [command, args] = os === 'darwin' ? ['open', ['-R', file]] : os === 'win32' ? ['explorer.exe', [`/select,${file}`]] : ['xdg-open', [dirname(file)]];
  if (os === 'linux' && !findExe(command, withPath(env).dirs)) throw new Error(`Aucun gestionnaire de fichiers trouvé : la capture est dans ${dirname(file)}.`);
  const r = await run(command, args, { env, timeout: 15_000 });
  if (r.code !== 0 && os !== 'win32') throw new Error(`Dossier impossible à ouvrir : ${tail(r)}`); // explorer répond 1 même quand il s'ouvre
  return {};
}

/** null : pas une opération d'ici. */
export function captureOp(req, shellEnv, progress, emit) {
  const env = () => ({ ...process.env, ...shellEnv() });
  if (req.op === 'capture') return capture(req, env(), progress, emit);
  if (req.op === 'captureRead') return read(req, emit);
  if (req.op === 'captureReveal') return reveal(req, env());
  return null;
}
