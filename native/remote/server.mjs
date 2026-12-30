#!/usr/bin/env node
// Mia à distance : Mia tourne dans un Chromium sans écran sur cette machine (Codespace,
// mini-serveur…), et son panneau s'ouvre dans le navigateur d'un téléphone.
//
//   téléphone  <— HTTPS (pages de Mia, flux d'événements) —>  ce serveur  <— protocole de débogage —>  Chromium + Mia
//
// Les pages servies sont celles de l'extension, avec shim.js en tête : leurs appels chrome.* sont exécutés
// par bridge.js dans une page de la vraie extension. Sans dépendance (Node 20 ou plus).
//
//   node native/remote/server.mjs [--port 8377] [--dir ~/.mia-remote] [--chrome /chemin/chromium]
//                                 [--host /chemin/lanceur-de-l-hote] [--copilot /chemin/copilot]
//                                 [--url https://adresse-vue-du-telephone] [--qr | --no-qr]
//
// Accès : le serveur n'écoute que sur 127.0.0.1 (à exposer par la redirection de port du Codespace ou un
// réseau privé) et exige la clé affichée au démarrage (?k=…, gardée ensuite dans un cookie).
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createScreens } from './screen.mjs';
import { createMirror } from './mirror.mjs';
import { createPush } from './push.mjs';
import { createUpdater } from './update.mjs';
import { createAsr } from './asr.mjs';
import { spawn as spawnProcess } from 'node:child_process';
import { qrTerminal } from './qr.mjs';
import { device } from './device.mjs';
import { finishReload, clearStaleLock } from './profile.mjs';
import { openPort } from './port.mjs';
import { inUse, keepAwake } from './awake.mjs';
import { WAKE_CSP, wakePage, workerSource } from './wake.mjs'; // page de réveil gardée sur le téléphone

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = realpathSync(path.resolve(HERE, '..', '..'));
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const PORT = Number(arg('--port') || process.env.MIA_REMOTE_PORT || 8377);
const DIR = path.resolve(arg('--dir') || process.env.MIA_REMOTE_DIR || path.join(homedir(), '.mia-remote'));
const PROFILE = path.join(DIR, 'profil');
const manifest = JSON.parse(readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
// Identifiant de l'extension : dérivé de la « key » du manifeste (comme Chrome), sinon du chemin.
const ID = [...createHash('sha256').update(manifest.key ? Buffer.from(manifest.key, 'base64') : EXT).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const BRIDGE_URL = `chrome-extension://${ID}/manifest.json`; // ressource brute : une page de l'extension sans script à elle
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- Clé d'accès ----------
mkdirSync(PROFILE, { recursive: true });
const tokenFile = path.join(DIR, 'cle');
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(24).toString('base64url'), { mode: 0o600 });
const TOKEN = (process.env.MIA_REMOTE_KEY || readFileSync(tokenFile, 'utf8')).trim();
const sameKey = (v) => { const a = Buffer.from(String(v || '')); const b = Buffer.from(TOKEN); return a.length === b.length && timingSafeEqual(a, b); };

// ---------- Chromium ----------
function findChrome() {
  const asked = arg('--chrome') || process.env.MIA_CHROME;
  if (asked) return asked;
  // Chromium installé par Playwright (npx playwright install chromium), puis ceux du système.
  for (const base of [process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(homedir(), '.cache', 'ms-playwright'), '/opt/pw-browsers'].filter(Boolean)) {
    let dirs = [];
    try { dirs = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse(); } catch { /* absent */ }
    for (const d of dirs) for (const sub of ['chrome-linux64', 'chrome-linux']) { const p = path.join(base, d, sub, 'chrome'); if (existsSync(p)) return p; }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome-for-testing']) {
    try { return execFileSync('which', [name], { encoding: 'utf8' }).trim(); } catch { /* absent */ }
  }
  throw new Error('Chromium introuvable. Installez-le (cd tests && npm install && npx playwright install chromium) ou donnez son chemin avec --chrome. Google Chrome ne charge plus les extensions depuis la ligne de commande : il faut Chromium ou Chrome for Testing.');
}

/** Déclare l'hôte natif (CLI Copilot, outils de Mia) dans le profil du Chromium distant. */
function installHost() {
  let launcher = arg('--host') || process.env.MIA_REMOTE_HOST;
  if (!launcher) {
    // Lanceur de l'installateur des outils (sh native/install.sh), sinon un lanceur minimal.
    const installed = path.join(EXT, 'native', 'mia-host-launcher.sh');
    if (existsSync(installed)) launcher = installed;
    else {
      launcher = path.join(DIR, 'hote.sh');
      writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${path.join(EXT, 'native', 'mia-host.mjs')}" --copilot "${arg('--copilot') || 'copilot'}"\n`);
      chmodSync(launcher, 0o755);
    }
  }
  const dir = path.join(PROFILE, 'NativeMessagingHosts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'Pont entre Mia et les programmes locaux', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }, null, 2));
  return launcher;
}

// ---------- Protocole de débogage, par les descripteurs 3 et 4 du navigateur (aucun port ouvert) ----------
let chrome; let cdpSeq = 0; const cdpWaiting = new Map(); const cdpHandlers = [];
function cdp(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++cdpSeq;
    cdpWaiting.set(id, { resolve, reject, method });
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });
}
function startChrome() {
  const bin = findChrome();
  if (process.platform === 'linux' && clearStaleLock(PROFILE)) log('Profil réparé : verrou laissé par un arrêt brutal de la machine.');
  // Arrêté pendant un rechargement de Mia, Chromium l'aurait gardée désactivée.
  if (finishReload(PROFILE, ID)) log('Profil réparé : Mia y était restée en cours de rechargement.');
  // Conteneur (Codespace, Docker) ou compte root : le bac à sable de Chromium ne peut pas s'y installer.
  const noSandbox = process.getuid?.() === 0 || process.env.CODESPACES || existsSync('/.dockerenv') || process.env.MIA_REMOTE_NO_SANDBOX;
  // Les sites (connexion Microsoft…) voient un Chrome ordinaire, pas « HeadlessChrome ».
  let agent = [];
  try {
    const major = /(\d+)\./.exec(execFileSync(bin, ['--version'], { encoding: 'utf8' }))?.[1];
    if (major) agent = [`--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`];
  } catch { /* version illisible : agent par défaut */ }
  const args = [
    '--headless=new', ...agent, `--user-data-dir=${PROFILE}`, '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
    `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--disable-features=DisableLoadExtensionCommandLineSwitch,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
    // Aucune fenêtre n'est « au premier plan » ici : sans ces options, Chromium ralentit celles qu'il croit
    // cachées (minuteries, images, touches rejouées avec plusieurs secondes de retard).
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling',
    '--window-size=1280,900', ...(noSandbox ? ['--no-sandbox'] : []), 'about:blank',
  ];
  chrome = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  // Navigateur qui se ferme (relance de Mia) : ses tuyaux peuvent se couper net. « exit » s'en charge ; sans ces écoutes,
  // l'erreur arrêterait tout le serveur.
  for (const pipe of chrome.stdio.slice(2)) pipe.on('error', () => {});
  let errors = '';
  chrome.stderr.on('data', (d) => { errors = (errors + d).slice(-4000); });
  chrome.on('exit', (code) => { console.error(`Chromium s'est arrêté (code ${code}).\n${errors}`); process.exit(1); });
  let buf = Buffer.alloc(0);
  chrome.stdio[4].on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (let i; (i = buf.indexOf(0)) >= 0;) {
      const msg = JSON.parse(buf.subarray(0, i).toString('utf8'));
      buf = buf.subarray(i + 1);
      if (msg.id) {
        const w = cdpWaiting.get(msg.id);
        cdpWaiting.delete(msg.id);
        if (msg.error) w?.reject(new Error(`${w.method} : ${msg.error.message}`)); else w?.resolve(msg.result);
      } else for (const h of cdpHandlers) h(msg);
    }
  });
  return bin;
}

// ---------- Pont : la page de l'extension qui exécute les appels ----------
const bridge = { session: null, targetId: null, tabId: null, ready: null };
const bridgeSource = readFileSync(path.join(HERE, 'bridge.js'), 'utf8');
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, bridge.session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function openBridge() {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await cdp('Runtime.enable', {}, sessionId);
  await cdp('Runtime.addBinding', { name: '__miaEmit' }, sessionId);
  Object.assign(bridge, { session: sessionId, targetId });
  // L'extension met un instant à se charger (au démarrage, après son rechargement) : on y retourne jusqu'à
  // ce que la page ait chrome.*.
  const ready = `location.href === ${JSON.stringify(BRIDGE_URL)} && document.readyState === "complete" && typeof chrome?.storage?.local === "object"`;
  for (let i = 0; ; i++) {
    await cdp('Page.navigate', { url: BRIDGE_URL }, sessionId).catch(() => {});
    let ok = false;
    for (let j = 0; j < 10 && !ok; j++) { await new Promise((r) => setTimeout(r, 100)); ok = await evaluate(ready).catch(() => false); }
    if (ok) break;
    if (i > 25) throw new Error('Mia ne s\'est pas chargée dans Chromium (extension refusée ?). Utilisez Chromium ou Chrome for Testing, pas Google Chrome.');
  }
  await evaluate(bridgeSource);
  bridge.tabId = await evaluate('chrome.tabs.getCurrent().then((t) => t?.id ?? null)');
}
/** Relance Chromium : une extension chargée en ligne de commande ne revient pas après chrome.runtime.reload(). */
async function restartChrome() {
  const old = chrome;
  old.removeAllListeners('exit');
  const exited = new Promise((r) => { old.once('exit', r); });
  old.kill();
  await exited;
  for (const w of cdpWaiting.values()) w.reject(new Error('Chromium relancé'));
  cdpWaiting.clear();
  screens.reset();
  mirror.reset();
  startChrome();
  await cdp('Target.setDiscoverTargets', { discover: true });
}
/**
 * Ouvre le pont. `reset` : il a disparu (Mia rechargée pour une mise à jour, page fermée) ; Chromium est
 * relancé avec les fichiers à jour et les téléphones rechargent leur page, qui repart de l'état enregistré.
 */
function ensureBridge(reset) {
  if (reset) {
    for (const c of clients.values()) dropClient(c, true);
    bridge.ready = restartChrome().then(openBridge);
  }
  bridge.ready ||= openBridge();
  bridge.ready.catch(() => { bridge.ready = null; });
  return bridge.ready;
}
cdpHandlers.push((msg) => {
  if (msg.method === 'Runtime.bindingCalled' && msg.sessionId === bridge.session && msg.params.name === '__miaEmit') return fromBridge(msg.params.payload);
  const gone = (msg.method === 'Target.targetDestroyed' && msg.params.targetId === bridge.targetId)
    || (msg.method === 'Target.detachedFromTarget' && msg.params.sessionId === bridge.session)
    || (msg.method === 'Inspector.targetCrashed' && msg.sessionId === bridge.session);
  if (gone && bridge.session) {
    Object.assign(bridge, { session: null, targetId: null }); // un seul rappel pour les deux signaux de fermeture
    log('Pont fermé (Mia rechargée ?) : Chromium est relancé.');
    setTimeout(() => ensureBridge(true).catch((e) => log('Pont :', e.message)), 500);
  }
  return undefined;
});

// Onglets du Chromium distant montrés sur le téléphone (connexion à Outlook, Teams…).
const screens = createScreens({ cdp, handlers: cdpHandlers, hidden: (id) => id === bridge.targetId || id === mirror.targetId });
// Chat tenu par le Chromium distant : la conversation continue quand le téléphone dort ou ferme la page.
// Mise à jour depuis le téléphone : le dépôt avance, puis ce serveur laisse la place à un nouveau, lancé avec les
// mêmes options (même port, même dossier, même journal).
const updater = createUpdater({ dir: EXT, log });
// Une fois la transcription installée, l'hôte natif passe par le lanceur de l'installateur, qui la connaît.
const asr = createAsr({ dir: process.env.MIA_REMOTE_ASR || path.join(EXT, 'native'), log, onReady: () => installHost() });
function restartServer() {
  log('Redémarrage du serveur…');
  chrome.removeAllListeners('exit'); chrome.kill();
  server.close();
  server.closeAllConnections?.();
  const out = process.stdout.isTTY ? 'ignore' : 'inherit'; // lancé détaché : le nouveau écrit dans le même journal
  setTimeout(() => {
    spawnProcess(process.execPath, [...process.execArgv, ...process.argv.slice(1).filter((a) => a !== '--qr'), ...(process.argv.includes('--no-qr') ? [] : ['--no-qr'])], { detached: true, stdio: ['ignore', out, out], env: process.env }).unref();
    process.exit(0);
  }, 800);
}
// Notifications du téléphone quand Mia a répondu et que personne n'affiche le chat.
const push = createPush({ dir: DIR, log });
const mirror = createMirror({ cdp, handlers: cdpHandlers, extensionId: new URL(BRIDGE_URL).host, log, onNotify: (title, body) => { push.notify(title, body).catch((e) => log('Notification :', e.message)); } });

/** Valeur JSON → expression JavaScript ; { __miaFn: source } redevient une fonction (chrome.scripting.executeScript). */
function literal(v) {
  if (Array.isArray(v)) return `[${v.map(literal).join(',')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && typeof v.__miaFn === 'string') {
      const src = v.__miaFn.trim();
      // Méthode abrégée (« func() {…} ») : pas une expression telle quelle.
      if (/^(async\s+)?(function\b|\(|[\w$]+\s*=>)/.test(src)) return `(${src})`;
      return /^async\s/.test(src) ? `(async function ${src.replace(/^async\s+/, '')})` : `(function ${src})`;
    }
    return `{${keys.map((k) => `[${JSON.stringify(k)}]:${literal(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'undefined';
}

// ---------- Téléphones connectés ----------
const clients = new Map(); // identifiant → { id, seq, buffer, bytes, res, lastBatch, seen }
const BUFFER_MAX = 64 * 1024 * 1024; // événements gardés pour un téléphone en veille
const GONE_AFTER = 60 * 60 * 1000; // téléphone sans nouvelle : libéré
const internal = new Map(); // demandes du serveur lui-même au pont (icônes de sites)
let internalId = 0;

function fromBridge(payload) {
  let m;
  try { m = JSON.parse(payload); } catch { return; }
  if (m.c === '@serveur') { internal.get(m.id)?.(m); return; }
  if (m.c) { const c = clients.get(m.c); if (c) deliver(c, payload); return; }
  for (const c of clients.values()) deliver(c, payload);
}
function deliver(c, data) {
  const id = ++c.seq;
  c.buffer.push({ id, data });
  c.bytes += data.length;
  if (c.bytes > BUFFER_MAX) { dropClient(c, true); return; }
  c.res?.write(`id: ${id}\ndata: ${data}\n\n`);
}
function dropClient(c, reset) {
  clients.delete(c.id);
  if (reset) c.res?.write('event: reset\ndata: {}\n\n');
  c.res?.end();
  evaluate(`globalThis.__miaBridge?.drop(${JSON.stringify(c.id)})`).catch(() => {});
}
const deviceOf = (req) => device(req.headers, req.socket?.remoteAddress);
/** Page de Mia d'où vient la requête (« sidepanel », « options »…). */
const pageOf = (req) => { try { return new URL(req.headers.referer).pathname.split('/').filter(Boolean).pop()?.replace(/\.html$/, '') || 'accueil'; } catch { return 'page inconnue'; } };

function newClient(id, req) {
  const c = { id, seq: 0, buffer: [], bytes: 0, res: null, lastBatch: 0, seen: Date.now() };
  clients.set(id, c);
  log(`Session ${id.slice(0, 8)} ouverte (${pageOf(req)}) : ${deviceOf(req)}`);
  return c;
}
const ack = (c, a) => { while (c.buffer.length && c.buffer[0].id <= a) c.bytes -= c.buffer.shift().data.length; };
setInterval(() => {
  for (const c of clients.values()) {
    if (c.res) c.res.write(': .\n\n'); // garde la connexion ouverte à travers les relais
    else if (Date.now() - c.seen > GONE_AFTER) { log(`Session ${c.id.slice(0, 8)} fermée (sans nouvelle depuis une heure).`); dropClient(c); }
  }
}, 20000).unref();

/** Icône d'un site ou ressource interne de l'extension, lue par le pont. */
function bridgeFetch(url) {
  return new Promise((resolve, reject) => {
    const id = ++internalId; const chunks = []; let head;
    const timer = setTimeout(() => { internal.delete(id); reject(new Error('délai dépassé')); }, 15000);
    internal.set(id, (m) => {
      if (m.ev === 'head') head = m;
      else if (m.ev === 'chunk') chunks.push(Buffer.from(m.b, 'base64'));
      else { clearTimeout(timer); internal.delete(id); if (m.ev === 'end') resolve({ head, body: Buffer.concat(chunks) }); else reject(new Error(m.e)); }
    });
    evaluate(`__miaBridge.ops("@serveur", ${literal([{ k: 'fetch', id, url }])})`).catch(reject);
  });
}

// ---------- Serveur HTTP ----------
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', md: 'text/markdown; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', wav: 'audio/wav', mp3: 'audio/mpeg', wasm: 'application/wasm', txt: 'text/plain; charset=utf-8' };
const HIDDEN = /^(tests|native|release|node_modules|dist)(\/|$)|(^|\/)\./; // rien de l'outillage ni des fichiers cachés
const SANDBOXED = new Set(manifest.sandbox?.pages || []);
const PAGE_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
const inline = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, (c) => (c === '\u2028' ? '\\u2028' : '\\u2029'));
/**
 * shim.js d'une page : précédé de l'identifiant de sa session et d'une copie de chrome.storage. La session est
 * créée avant la lecture de la copie : tout changement survenu depuis l'attend dans son flux d'événements.
 */
async function shimSource(req) {
  const boot = { id: ID, tabId: bridge.tabId, manifest };
  try {
    const c = newClient(randomBytes(12).toString('hex'), req);
    await ensureBridge();
    boot.snap = JSON.parse(await evaluate('__miaBridge.snapshots()'));
    boot.client = c.id;
  } catch { /* pont indisponible : la page demandera sa copie par le flux */ }
  return `window.__MIA_REMOTE=${inline(boot)};\n${readFileSync(path.join(HERE, 'shim.js'), 'utf8')}`;
}
/** Application web installable (« Installer l'application » du navigateur du téléphone). */
const webManifest = () => JSON.stringify({
  id: '/', name: 'Mia à distance', short_name: 'Mia', lang: 'fr', start_url: '/sidepanel/sidepanel.html', scope: '/', display: 'standalone',
  background_color: '#fbfaff', theme_color: '#6d3df5',
  icons: [192, 512].map((n) => ({ src: `/__mia/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })),
});

function send(res, code, body, headers = {}) {
  // x-mia : c'est bien Mia qui répond, pas le relais du Codespace (sw.js, wake.html).
  // Accept-CH : Chrome donne alors le modèle du téléphone, pour le journal des sessions.
  res.writeHead(code, { 'x-mia': '1', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'accept-ch': 'Sec-CH-UA-Model', ...headers });
  res.end(body);
}
function sendText(req, res, type, text, headers = {}) {
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && text.length > 1024;
  send(res, 200, gzip ? gzipSync(text) : text, { 'content-type': type, 'cache-control': 'no-cache', ...(gzip ? { 'content-encoding': 'gzip' } : {}), ...headers });
}
function readBody(req, max = 100 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (d) => { size += d.length; if (size > max) { reject(new Error('trop gros')); req.destroy(); } else chunks.push(d); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
// Accès refusés : une ligne par appareil et par minute, pas une par fichier demandé.
const refusals = new Map();
function refused(req, why) {
  const who = deviceOf(req); const now = Date.now();
  if (now - (refusals.get(who) || 0) < 60000) return;
  if (refusals.size > 500) refusals.clear();
  refusals.set(who, now);
  log(`Accès refusé (${why}) : ${who}`);
}
const cookieOf = (req) => /(?:^|;\s*)mia_remote=([^;]+)/.exec(req.headers.cookie || '')?.[1];

// ---------- Fichiers de Mia : servis sous /v/<empreinte>/…, gardés par le navigateur tant que rien ne change ----------
// Les pages (HTML) gardent leur adresse et sont relues à chaque fois ; leurs scripts, styles et images sont
// réécrits vers /v/<empreinte>/, et les imports relatifs des modules suivent : aucune requête à la visite suivante.
let treeStamp = { at: 0, value: '' };
function stampOfTree() {
  if (Date.now() - treeStamp.at < 3000) return treeStamp.value;
  const h = createHash('sha1');
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (HIDDEN.test(r)) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.isFile()) { const st = statSync(path.join(dir, e.name)); h.update(`${r}:${st.size}:${Math.round(st.mtimeMs)};`); }
    }
  };
  walk(EXT, '');
  treeStamp = { at: Date.now(), value: h.digest('hex').slice(0, 12) };
  moduleGraphs.clear();
  return treeStamp.value;
}
const local = (u) => u && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(u);
/** Modules importés (imports statiques, en cascade) par les scripts d'une page : chemins relatifs à l'extension. */
const moduleGraphs = new Map();
function moduleGraph(roots) {
  const key = roots.join('|');
  if (moduleGraphs.has(key)) return moduleGraphs.get(key);
  const seen = new Set(); const todo = [...roots];
  while (todo.length && seen.size < 400) {
    const rel = todo.pop();
    if (seen.has(rel) || HIDDEN.test(rel)) continue;
    let src; try { src = readFileSync(path.join(EXT, rel), 'utf8'); } catch { continue; }
    seen.add(rel);
    for (const m of src.matchAll(/(?:^|[\n;])\s*(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/g)) todo.push(path.posix.join(path.posix.dirname(rel), m[1]));
  }
  for (const r of roots) seen.delete(r);
  moduleGraphs.set(key, [...seen]);
  return moduleGraphs.get(key);
}
/** Adresses relatives des scripts, styles et images d'une page → /v/<empreinte>/… ; modules annoncés d'avance. */
function versioned(html, rel) {
  const stamp = stampOfTree(); const dir = path.posix.dirname(rel); const roots = [];
  html = html.replace(/<(script|link|img)\b[^>]*>/gi, (tag, name) => tag.replace(/\b(src|href)=(["'])([^"']+)\2/i, (attr, a, q, u) => {
    if (!local(u) || (name.toLowerCase() === 'link' && /rel=["']?manifest/i.test(tag))) return attr;
    const target = path.posix.join(dir, u.split(/[?#]/)[0]);
    if (name.toLowerCase() === 'script' && /type=["']?module/i.test(tag)) roots.push(target);
    return `${a}=${q}/v/${stamp}/${target}${u.slice(u.split(/[?#]/)[0].length)}${q}`;
  }));
  const preload = moduleGraph(roots).map((m) => `<link rel="modulepreload" href="/v/${stamp}/${m}">`).join('');
  return preload ? html.replace(/<\/head>/i, `${preload}</head>`) : html;
}

async function serveFile(req, res, rel) {
  // Adresse à empreinte : gardée un an si l'empreinte est celle du jour, sinon servie sans être gardée.
  const v = /^v\/([0-9a-f]{12})\/(.+)$/.exec(rel || '');
  if (v) rel = v[2];
  const keep = v ? (v[1] === stampOfTree() ? 'public, max-age=31536000, immutable' : 'no-store') : 'no-cache';
  if (!rel || HIDDEN.test(rel)) return send(res, 404, 'Introuvable');
  let file;
  try { file = realpathSync(path.join(EXT, rel)); } catch { return send(res, 404, 'Introuvable'); }
  if (!file.startsWith(EXT + path.sep) || !statSync(file).isFile()) return send(res, 404, 'Introuvable');
  const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  const stat = statSync(file);
  const stamp = `"${stat.size}-${Math.round(stat.mtimeMs)}"`;
  if (req.headers['if-none-match'] === stamp) return send(res, 304, null, { etag: stamp, 'cache-control': keep });
  if (type.startsWith('text/html')) {
    let html = readFileSync(file, 'utf8');
    if (SANDBOXED.has(rel)) return sendText(req, res, type, html, { etag: stamp, 'content-security-policy': manifest.content_security_policy?.sandbox || 'sandbox allow-scripts' });
    // Pages prévues pour un onglet d'ordinateur : sans cette balise, le téléphone les affiche en miniature.
    const tag = `${/<meta[^>]+name=["']viewport/i.test(html) ? '' : '<meta name="viewport" content="width=device-width, initial-scale=1">\n  '}<link rel="manifest" href="/__mia/app.webmanifest" crossorigin="use-credentials">\n  <meta name="theme-color" content="#6d3df5">\n  <script src="/__mia/shim.js"></script>`;
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => `${h}\n  ${tag}`) : tag + html;
    return sendText(req, res, type, versioned(html, rel), { 'content-security-policy': PAGE_CSP });
  }
  if (/^text\/|json|svg/.test(type)) return sendText(req, res, type, readFileSync(file, 'utf8'), { etag: stamp, 'cache-control': keep });
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size, etag: stamp, 'cache-control': keep, 'x-content-type-options': 'nosniff' });
  return createReadStream(file).pipe(res);
}

function events(req, res, url) {
  const id = url.searchParams.get('c');
  if (!/^[\w-]{8,80}$/.test(id || '')) return send(res, 400, 'Identifiant manquant');
  const last = Number(req.headers['last-event-id'] || 0);
  let c = clients.get(id);
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  res.write('retry: 1000\n\n');
  // Reprise impossible (serveur redémarré, événements déjà libérés) : le téléphone recharge la page.
  if ((!c && last) || (c && last && c.buffer.length && c.buffer[0].id > last + 1) || (c && last > c.seq)) { res.write('event: reset\ndata: {}\n\n'); return res.end(); }
  c ||= newClient(id, req);
  c.res?.end();
  c.res = res;
  c.seen = Date.now();
  ack(c, last);
  for (const e of c.buffer) res.write(`id: ${e.id}\ndata: ${e.data}\n\n`);
  req.on('close', () => { if (c.res === res) { c.res = null; c.seen = Date.now(); } });
  return undefined;
}

async function ops(req, res) {
  let batch;
  try { batch = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'Requête illisible'); }
  // Le premier lot d'une page peut devancer l'ouverture de son flux d'événements.
  const c = clients.get(batch.c) || (batch.n === 1 && /^[\w-]{8,80}$/.test(batch.c || '') ? newClient(batch.c, req) : null);
  if (!c) return send(res, 410, 'Téléphone inconnu');
  c.seen = Date.now();
  ack(c, Number(batch.a) || 0);
  if (batch.n && batch.n > c.lastBatch && Array.isArray(batch.ops) && batch.ops.length) { // un lot rejoué n'est pas réexécuté
    c.lastBatch = batch.n;
    try {
      await ensureBridge();
      await evaluate(`__miaBridge.ops(${JSON.stringify(c.id)}, ${literal(batch.ops)})`);
    } catch (e) {
      log('Appel refusé par le pont :', e.message.split('\n')[0]);
      return send(res, 500, 'Pont indisponible');
    }
  }
  return send(res, 200, 'ok');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://mia');
    const secure = req.headers['x-forwarded-proto'] === 'https';
    // Première visite avec la clé : elle passe dans un cookie et quitte l'adresse.
    if (url.searchParams.has('k')) {
      if (!sameKey(url.searchParams.get('k'))) { refused(req, 'clé fausse'); return send(res, 401, 'Clé refusée.', { 'content-type': 'text/plain; charset=utf-8' }); }
      log(`Clé acceptée : ${deviceOf(req)}`);
      url.searchParams.delete('k');
      return send(res, 302, null, { location: (url.pathname === '/' ? '/sidepanel/sidepanel.html' : url.pathname) + url.search, 'set-cookie': `mia_remote=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure ? '; Secure' : ''}` });
    }
    if (!sameKey(cookieOf(req))) { refused(req, 'sans clé'); return send(res, 401, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mia</title><body style="font:16px system-ui;margin:2rem"><h1>Mia à distance</h1><p>Ouvrez l\'adresse complète affichée au démarrage du serveur (elle se termine par <code>?k=…</code>), ou collez ici la clé (<code>cat ~/.mia-remote/cle</code> sur la machine) :</p><form><input name="k" type="password" autocomplete="off" aria-label="Clé" placeholder="Clé" style="font:inherit;padding:.5rem;width:16rem;max-width:100%"> <button style="font:inherit;padding:.5rem 1rem">Ouvrir</button></form>', { 'content-type': 'text/html; charset=utf-8' }); }
    // Une autre page web ne peut pas piloter Mia : elle ne peut pas poser cet en-tête (ni lire le cookie).
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (req.headers['x-mia-remote'] !== '1') return send(res, 403, 'Requête refusée');
      if (req.method === 'POST' && url.pathname === '/__mia/ops') return await ops(req, res);
      if (req.method === 'POST' && url.pathname === '/__mia/update') {
        const r = await updater.apply();
        send(res, r.ok ? 200 : 409, JSON.stringify(r), { 'content-type': TYPES.json });
        if (r.ok) restartServer();
        return undefined;
      }
      if (req.method === 'POST' && url.pathname === '/__mia/push/subscribe') {
        try { push.subscribe(JSON.parse(await readBody(req, 8192)).endpoint, deviceOf(req)); return send(res, 200, 'ok'); } catch (e) { return send(res, 400, e.message); }
      }
      if (req.method === 'POST' && url.pathname === '/__mia/asr') return send(res, 200, JSON.stringify(asr.install()), { 'content-type': TYPES.json });
      if (req.method === 'POST' && url.pathname === '/__mia/mirror/input') {
        let body;
        try { body = JSON.parse(await readBody(req, 48 * 1024 * 1024)); } catch { return send(res, 400, 'Requête illisible'); }
        try { await ensureBridge(); await mirror.input(body); return send(res, 200, 'ok'); } catch (e) { return send(res, 503, e.message.split('\n')[0]); }
      }
      if (req.method === 'POST' && url.pathname.startsWith('/__mia/screen/')) {
        let body;
        try { body = JSON.parse(await readBody(req, 1024 * 1024)); } catch { return send(res, 400, 'Requête illisible'); }
        try {
          if (url.pathname === '/__mia/screen/open') return send(res, 200, JSON.stringify({ id: await screens.open(body.url) }), { 'content-type': TYPES.json });
          if (url.pathname === '/__mia/screen/input') { mirror.touch(); await screens.input(String(body.id), Array.isArray(body.events) ? body.events : []); return send(res, 200, 'ok'); }
          if (url.pathname === '/__mia/screen/close') { await screens.input(String(body.id), [{ k: 'close' }]).catch(() => cdp('Target.closeTarget', { targetId: String(body.id) })); return send(res, 200, 'ok'); }
        } catch (e) { return send(res, 400, e.message.split('\n')[0]); }
      }
      return send(res, 405, 'Méthode refusée');
    }
    if (url.pathname === '/') return send(res, 302, null, { location: '/sidepanel/sidepanel.html' });
    if (url.pathname === '/__mia/shim.js') return sendText(req, res, TYPES.js, await shimSource(req), { 'cache-control': 'no-store' });
    if (url.pathname === '/__mia/app.webmanifest') return sendText(req, res, 'application/manifest+json; charset=utf-8', webManifest());
    if (/^\/__mia\/icon-(192|512)\.png$/.test(url.pathname)) return send(res, 200, readFileSync(path.join(HERE, url.pathname.slice(7))), { 'content-type': 'image/png', 'cache-control': 'max-age=86400' });
    if (url.pathname === '/__mia/events') return events(req, res, url);
    // Le chat : affichage de la page tenue par le Chromium distant (?direct=1 : l'ancienne page, qui tourne sur le téléphone).
    if (url.pathname === '/sidepanel/sidepanel.html' && url.searchParams.get('direct') !== '1') return sendText(req, res, TYPES.html, readFileSync(path.join(HERE, 'chat.html'), 'utf8'), { 'content-security-policy': `${PAGE_CSP}; base-uri 'none'`, 'cache-control': 'no-cache' });
    if (url.pathname === '/__mia/update') return send(res, 200, JSON.stringify(await updater.status(url.searchParams.get('now') === '1')), { 'content-type': TYPES.json, 'cache-control': 'no-store' });
    if (url.pathname === '/__mia/asr') return send(res, 200, JSON.stringify(asr.status()), { 'content-type': TYPES.json, 'cache-control': 'no-store' });
    if (url.pathname === '/__mia/sw.js') return sendText(req, res, TYPES.js, workerSource(), { 'service-worker-allowed': '/' });
    if (url.pathname === '/__mia/ping') return send(res, 200, 'ok', { 'content-type': 'text/plain' });
    if (url.pathname === '/__mia/wake.html') return sendText(req, res, TYPES.html, wakePage(), { 'content-security-policy': WAKE_CSP });
    if (url.pathname === '/__mia/push/key') return send(res, 200, push.publicKey, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    if (url.pathname === '/__mia/push/last') return send(res, 200, JSON.stringify(push.last || {}), { 'content-type': TYPES.json, 'cache-control': 'no-store' });
    if (url.pathname === '/__mia/chat.js') return sendText(req, res, TYPES.js, readFileSync(path.join(HERE, 'chat.js'), 'utf8'));
    if (url.pathname === '/__mia/chat.css') return sendText(req, res, TYPES.css, readFileSync(path.join(HERE, 'chat.css'), 'utf8'));
    if (url.pathname === '/__mia/mirror/watch') {
      await ensureBridge();
      const n = (k) => Number(url.searchParams.get(k)) || 0;
      const q = url.searchParams.get('q') || '';
      return await mirror.watch(req, res, { search: /^\?[\w=&%.~+-]*$/.test(q) ? q : '', size: { w: n('w'), h: n('h'), dark: url.searchParams.get('dark') === '1', tz: url.searchParams.get('tz') || '' }, opened: url.searchParams.get('opened') === '1' });
    }
    if (url.pathname === '/__mia/screen.html') return sendText(req, res, TYPES.html, readFileSync(path.join(HERE, 'screen.html'), 'utf8'), { 'content-security-policy': PAGE_CSP });
    if (url.pathname === '/__mia/screen.js') return sendText(req, res, TYPES.js, readFileSync(path.join(HERE, 'screen.js'), 'utf8'));
    if (url.pathname === '/__mia/screen.css') return sendText(req, res, TYPES.css, readFileSync(path.join(HERE, 'screen.css'), 'utf8'));
    if (url.pathname === '/__mia/screen/tabs') return send(res, 200, JSON.stringify(await screens.list()), { 'content-type': TYPES.json });
    if (url.pathname === '/__mia/screen/watch') {
      const n = (k, d) => Math.max(1, Number(url.searchParams.get(k)) || d);
      log(`Onglet distant affiché : ${deviceOf(req)}`);
      return await screens.watch(req, res, { id: url.searchParams.get('t'), width: Math.min(n('w', 400), 2000), height: Math.min(n('h', 700), 3000), scale: n('s', 1), desktop: url.searchParams.get('d') === '1' });
    }
    if (url.pathname.startsWith('/_favicon/')) {
      const { head, body } = await bridgeFetch(`chrome-extension://${ID}${url.pathname}${url.search}`);
      return send(res, head?.status || 502, body, { 'content-type': Object.fromEntries(head?.headers || [])['content-type'] || 'image/png', 'cache-control': 'max-age=86400' });
    }
    return await serveFile(req, res, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
  } catch (e) {
    log('Erreur :', e.message);
    if (!res.headersSent) send(res, 500, 'Erreur du serveur'); else res.end();
    return undefined;
  }
});

// ---------- Démarrage ----------
const launcher = installHost();
// Lancée à l'allumage du Codespace (autostart.sh) : personne d'autre n'ouvrira l'accès au port.
if (process.env.MIA_REMOTE_ALLUMAGE && process.env.CODESPACE_NAME && PORT) process.on('exit', openPort({ port: PORT, name: process.env.CODESPACE_NAME, log }));
// Machine gardée allumée pendant l'usage du chat (« Fonctions à l'essai »), que GitHub ne voit pas de lui-même.
if (process.env.CODESPACE_NAME) {
  process.on('exit', keepAwake({
    name: process.env.CODESPACE_NAME, log, every: Number(process.env.MIA_REMOTE_AWAKE_EVERY) || undefined,
    wanted: async () => { const u = await mirror.usage(); return u.on && inUse(u); },
    onFail: () => mirror.note('Le Codespace ne peut pas être gardé allumé : il s’arrêtera après son délai habituel. Détail dans ~/.mia-remote/serveur.log.'),
  }));
}
const bin = startChrome();
await cdp('Target.setDiscoverTargets', { discover: true });
await ensureBridge();
server.listen(PORT, '127.0.0.1', () => {
  // Numéro du processus, pour l'arrêter ou savoir s'il tourne (autostart.sh) ; il change à chaque mise à jour.
  try { writeFileSync(path.join(DIR, 'serveur.pid'), String(process.pid)); } catch { /* dossier en lecture seule */ }
  // Adresse vue du téléphone : donnée (--url), sinon celle de la redirection de port du Codespace.
  const port = server.address().port;
  const cs = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
  const base = (arg('--url') || process.env.MIA_REMOTE_URL || (cs ? `https://${process.env.CODESPACE_NAME}-${port}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}` : '')).replace(/\/+$/, '');
  log(`Mia à distance prête (Mia ${manifest.version}, ${path.basename(path.dirname(bin))}).`);
  log(`  Hôte natif : ${launcher}`);
  log(`  Sur cette machine : http://127.0.0.1:${port}/?k=${TOKEN}`);
  if (!base) { log('  Depuis le téléphone : exposez ce port par un réseau privé (redirection de port du Codespace, Tailscale…), puis ajoutez ?k=… à l\'adresse. Avec --url https://…, un QR code s\'affiche ici.'); return; }
  log(`  Depuis le téléphone : ${base}/?k=${TOKEN}`);
  // QR code de cette adresse, à scanner (terminal seulement : il n'a rien à faire dans un journal).
  if (process.argv.includes('--qr') || (process.stdout.isTTY && !process.argv.includes('--no-qr'))) {
    try { console.log(`\n${qrTerminal(`${base}/?k=${TOKEN}`)}\n\n  Scannez ce code avec le téléphone. Il contient la clé : ne le montrez à personne.\n`); } catch (e) { log('  QR code non affiché :', e.message); }
  }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { chrome.removeAllListeners('exit'); chrome.kill(); process.exit(0); });
