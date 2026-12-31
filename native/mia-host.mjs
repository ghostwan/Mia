#!/usr/bin/env node
// Hôte natif de Mia : pont entre l'extension Chrome et les programmes locaux.
//
// 1. Un agent en mode ACP : la CLI GitHub Copilot (« copilot --acp ») ou Claude Code (adaptateur ACP
//    « claude-agent-acp », lancé par npx s'il n'est pas installé) :
//
//   extension  <— native messaging —>  cet hôte  <— stdio (ACP, JSON-RPC) —>  copilot --acp
//                                          ^
//                                          └— HTTP local (MCP) : Copilot y appelle les outils de Mia,
//                                             que l'hôte fait exécuter par l'extension.
//
// 2. La transcription locale des réunions : extension <—> cet hôte <— stdio (JSON par ligne) —> mia-transcribe.py
//
// Aucune dépendance : Node 18 ou plus récent suffit.
import { spawn, spawnSync } from 'node:child_process';
import { createServer, get as httpGet } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtempSync, rmSync, mkdirSync, statSync, readdirSync, readFileSync, writeFileSync, renameSync, existsSync, openSync, readSync, closeSync, cpSync, chmodSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, relative, resolve, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';
import { withPath, codespaceEnv, findExe, launchSpec, shellEnvCommand, parseShellEnv, agentEnv, termSpec, termTakesInput, askpassScript, askpassEnv } from './platform.mjs';
import { signalOp, stopSignal } from './signal.mjs';
import { codeOp } from './code.mjs';
import { gradleOp, stopCode } from './gradle.mjs';
import { commitOp } from './commit.mjs';
import { xcodeOp } from './xcode.mjs';
import { captureOp, finishCapture } from './capture.mjs';

// Chemin relatif au dépôt, toujours avec « / » (git et l'extension l'attendent, Windows compris).
const relPath = (from, to) => relative(from, to).split(sep).join('/');

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
// Mode « serveur statique » d'une application locale générée par Mia (lancé détaché par appsOp) : pas d'extension.
const STATIC_DIR = arg('--serve-static');
const SANDBOX_FILE = arg('--serve-sandbox');
const SERVE_ONLY = !!(STATIC_DIR || SANDBOX_FILE); // serveur détaché : pas de liaison avec l'extension
const copilotPath = arg('--copilot') || process.env.MIA_COPILOT_PATH || 'copilot';
const claudeAcpPath = arg('--claude-acp') || process.env.MIA_CLAUDE_ACP_PATH || '';
const claudePath = arg('--claude') || process.env.MIA_CLAUDE_PATH || ''; // Claude Code installé par les outils de Mia
const CLAUDE_ACP_PACKAGE = '@agentclientprotocol/claude-agent-acp';
const pythonPath = arg('--python') || process.env.MIA_PYTHON_PATH || '';
const workerPath = process.env.MIA_TRANSCRIBE_WORKER || join(dirname(fileURLToPath(import.meta.url)), 'mia-transcribe.py');
const speakPath = process.env.MIA_SPEAK_WORKER || join(dirname(fileURLToPath(import.meta.url)), 'mia-speak.py');

// macOS marque « venant de Chrome » (com.apple.quarantine) tout fichier écrit par un programme que Chrome a
// lancé, donc par cet hôte et ses enfants : paquets Python des serveurs MCP téléchargés par uvx pour la CLI
// Copilot, environnement de la transcription… Gatekeeper refuse ensuite d'ouvrir leurs modules compilés
// (.so), avec une alerte à chaque démarrage. On retire la marque avant de lancer ces programmes.
//
// Lancé par launchd (relais mia-relay.mjs, l'hôte a alors launchd pour parent), l'hôte sort de la lignée de
// Chrome : rien n'est marqué, il n'y a rien à retirer. Ce balayage récursif (plusieurs Go de cache uv, ~30 s)
// ne sert qu'en secours, quand Chrome lance l'hôte directement (agent launchd non installé).
const underLaunchd = process.platform === 'darwin' && process.ppid === 1;

function clearQuarantine(dirs) {
  if (process.platform !== 'darwin' || underLaunchd) return;
  for (const dir of dirs) {
    if (!dir || !existsSync(dir)) continue;
    try { spawnSync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', dir], { stdio: 'ignore', timeout: 30000 }); } catch { /* sans gravité : l'alerte reviendra */ }
  }
}

// ---------- Native messaging : trames « longueur sur 4 octets + JSON » ----------

// Chrome coupe la liaison au-delà de 1 Mo par message : ce que l'agent montre de son travail (résultat d'outil…) est alors raccourci.
const MESSAGE_MAX = 950000;
const clipStrings = (v, max) => (typeof v === 'string' ? (v.length > max ? `${v.slice(0, max)}… [raccourci]` : v)
  : Array.isArray(v) ? v.map((x) => clipStrings(x, max))
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clipStrings(x, max)])) : v);
function encodeMessage(message) {
  let body = Buffer.from(JSON.stringify(message));
  for (const max of [100000, 20000, 2000]) {
    if (body.length <= MESSAGE_MAX || !message.acp) break;
    body = Buffer.from(JSON.stringify({ ...message, acp: { ...message.acp, params: clipStrings(message.acp.params, max), ...(message.acp.result ? { result: clipStrings(message.acp.result, max) } : {}) } }));
  }
  return body;
}
function send(message) {
  const body = encodeMessage(message);
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([head, body]));
}

let inbox = Buffer.alloc(0);
if (!SERVE_ONLY) process.stdin.on('data', (chunk) => {
  inbox = Buffer.concat([inbox, chunk]);
  while (inbox.length >= 4) {
    const size = inbox.readUInt32LE(0);
    if (inbox.length < 4 + size) break;
    const raw = inbox.subarray(4, 4 + size);
    inbox = inbox.subarray(4 + size);
    try { onExtensionMessage(JSON.parse(raw.toString())); } catch { /* trame illisible : ignorée */ }
  }
});
if (!SERVE_ONLY) process.stdin.on('end', shutdown); // l'extension a fermé le port
// Connexion coupée pendant une écriture (panneau fermé, Mia rechargée, relais arrêté) : EPIPE. Sans
// écouteur, Node plante sans arrêter l'agent ; on s'arrête proprement à la place.
if (!SERVE_ONLY) for (const stream of [process.stdin, process.stdout]) stream.on('error', shutdown);

// ---------- Serveur MCP local : les outils de Mia vus par Copilot ----------

let tools = [];
const pendingCalls = new Map();
const token = randomBytes(24).toString('hex'); // le chemin secret tient lieu d'authentification locale

// Appels d'outils en attente côté MCP : identifiant JSON-RPC de l'agent → identifiant transmis à l'extension.
const mcpPending = new Map();
/** Appel abandonné par l'agent (délai dépassé, annulation) : l'extension retire sa carte de validation. */
function cancelCall(id, reason) {
  const resolve = pendingCalls.get(id);
  if (!resolve) return;
  pendingCalls.delete(id);
  send({ mcpCancel: { id, reason } });
  resolve({ text: reason, isError: true });
}

async function mcp(rpc, conn = {}) {
  if (rpc.method === 'notifications/cancelled') {
    const id = mcpPending.get(String(rpc.params?.requestId));
    if (id) cancelCall(id, "Appel annulé par l'agent.");
    return null;
  }
  const reply = (result) => ({ jsonrpc: '2.0', id: rpc.id, result });
  if (rpc.id === undefined) return null; // notification
  switch (rpc.method) {
    case 'initialize':
      return reply({ protocolVersion: rpc.params?.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'mia', version: '1' } });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools });
    case 'tools/call': {
      // Trop gros pour Chrome : refusé avec la marche à suivre, plutôt que raccourci (contenu abîmé) ou liaison coupée.
      if (Buffer.byteLength(JSON.stringify(rpc.params || {})) > MESSAGE_MAX) return reply({ content: [{ type: 'text', text: 'Erreur : contenu trop volumineux (plus de 900 Ko). Découpe-le en plusieurs appels.' }], isError: true });
      const id = randomBytes(8).toString('hex');
      const key = String(rpc.id);
      mcpPending.set(key, id);
      const result = await new Promise((resolve) => {
        pendingCalls.set(id, resolve);
        if (conn.alive) waits.set(id, conn.alive);
        send({ mcpCall: { id, name: rpc.params?.name, arguments: rpc.params?.arguments || {} } });
        // Connexion fermée par l'agent avant la réponse (délai dépassé) : il n'attend plus ce résultat.
        conn.onClose?.(() => cancelCall(id, "L'agent n'attend plus ce résultat (délai dépassé)."));
      }).finally(() => { mcpPending.delete(key); waits.get(id)?.(false); waits.delete(id); });
      return reply({ content: [{ type: 'text', text: String(result.text ?? '') }], isError: !!result.isError });
    }
    default:
      return { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: `Méthode inconnue : ${rpc.method}` } };
  }
}

// La CLI Copilot abandonne un outil muet depuis 180 s, sans réglage possible par ACP (MCP_TOOL_TIMEOUT est ignoré) ; une
// notification d'avancement repousse ce délai. L'extension le demande (mcpWait) seulement pendant qu'une carte attend
// l'utilisateur : un outil bloqué reste coupé par la CLI.
const ALIVE_MS = Number(process.env.MIA_MCP_ALIVE_MS) || 10000; // variable : tests seulement
const ALIVE_MAX_MS = 30 * 60 * 1000;
const waits = new Map(); // appel en attente → (on) => démarre ou arrête les avancements
/** Avancements de l'appel `rpc` : la réponse HTTP devient un flux SSE au premier. */
function keepAlive(req, res, rpc) {
  const progressToken = rpc.params?._meta?.progressToken;
  if (engine !== 'copilot' || progressToken === undefined || !/text\/event-stream/.test(req.headers.accept || '')) return () => {};
  let progress = 0;
  let timer;
  return (on) => {
    clearInterval(timer);
    if (!on) return;
    const since = Date.now();
    const beat = () => {
      if (res.destroyed || res.writableEnded || Date.now() - since > ALIVE_MAX_MS) { clearInterval(timer); return; }
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(sse({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: ++progress } }));
    };
    timer = setInterval(beat, ALIVE_MS);
    beat(); // tout de suite : la préparation de la carte a pu prendre une partie du délai
  };
}
const sse = (message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`;

const server = createServer((req, res) => {
  if (req.url !== `/mcp/${token}`) { res.writeHead(404).end(); return; }
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
  let body = '';
  req.setEncoding('utf8').on('data', (c) => { body += c; });
  req.on('end', async () => {
    try {
      const parsed = JSON.parse(body);
      const conn = { alive: Array.isArray(parsed) ? null : keepAlive(req, res, parsed), onClose: (fn) => res.on('close', () => { if (!res.writableEnded) fn(); }) };
      const answers = (await Promise.all([].concat(parsed).map((rpc) => mcp(rpc, conn)))).filter(Boolean);
      if (res.headersSent) { res.end(sse(answers[0])); return; }
      if (!answers.length) { res.writeHead(202).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(Array.isArray(parsed) ? answers : answers[0]));
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: e.message } }));
    }
  });
});

// ---------- CLI Copilot ----------

let cwd = null;
let ephemeralCwd = true; // vrai : dossier temporaire créé par Mia (à supprimer) ; faux : dossier de l'utilisateur (à garder)
let agent = null;
let engine = 'copilot';
let worker = null;
let speaker = null; // synthèse vocale locale (mia-speak.py), lancée à la première demande
let stderrTail = '';
let stopping = false;
let pathDirs = []; // dossiers du PATH complété (recherche des exécutables)
let engineVersion = ''; // version de Claude Code (moteur derrière l'adaptateur ACP)

function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const resolve of pendingCalls.values()) resolve({ text: 'Session interrompue.', isError: true });
  for (const id of terms.keys()) termStop(id);
  stopCode();
  agent?.kill();
  worker?.kill();
  speaker?.kill();
  stopSignal();
  server.close();
  try { if (cwd && ephemeralCwd) rmSync(cwd, { recursive: true, force: true }); } catch { /* dossier temporaire déjà supprimé */ }
  setTimeout(() => process.exit(0), 200);
}

/**
 * Environnement d'un shell de connexion interactif (variables de ~/.zshrc…), lu une fois par hôte et seulement si
 * une variable demandée manque. Sous Windows, les variables utilisateur sont déjà héritées : rien à lire.
 */
let shellEnvCache = null;
function loginShellEnv() {
  if (shellEnvCache) return shellEnvCache;
  shellEnvCache = {};
  if (process.platform === 'win32') return shellEnvCache;
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  try {
    const { command, args } = shellEnvCommand(shell, process.execPath);
    const out = spawnSync(command, args, { encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    shellEnvCache = parseShellEnv(out.stdout || '');
  } catch { /* shell illisible : on s'en tient aux variables de Mia */ }
  return shellEnvCache;
}
/** Noms définis sur l'ordinateur (hôte ou shell de connexion), parmi ceux demandés. */
function envPresent(names = []) {
  const list = (Array.isArray(names) ? names : []).map(String);
  const missing = list.filter((n) => !process.env[n]);
  const shell = missing.length ? loginShellEnv() : {};
  return list.filter((n) => process.env[n] || shell[n]);
}

function startAgent(options = {}) {
  // Dossier de travail : celui choisi par l'utilisateur (projets persistants, scopé à ce dossier), sinon
  // un dossier temporaire vide — Copilot n'a alors aucun fichier de l'utilisateur sous la main.
  const wanted = (options.workdir || '').trim();
  if (wanted) {
    const dir = /^~[\\/]/.test(wanted) ? join(homedir(), wanted.slice(2)) : wanted;
    try {
      try { if (!statSync(dir).isDirectory()) throw new Error('pas un dossier'); }
      catch { mkdirSync(dir, { recursive: true }); } // dossier choisi mais absent : on le crée
      cwd = dir; ephemeralCwd = false;
    } catch (e) {
      send({ fatal: `Dossier de travail inutilisable (${dir}) : ${e.message}. Corrigez-le dans les réglages (Copilot CLI).` });
      shutdown(); return;
    }
  } else {
    cwd = mkdtempSync(join(tmpdir(), 'mia-acp-')); ephemeralCwd = true;
  }
  // Chrome lance l'hôte avec un PATH minimal : on y ajoute les emplacements d'installation usuels.
  const { env: hostEnv, dirs } = withPath(codespaceEnv(process.env));
  pathDirs = dirs;
  // Variables des skills : celles de l'ordinateur (y compris le shell de connexion), sinon celles saisies dans Mia.
  const names = Array.isArray(options.envNames) ? options.envNames.map(String) : [];
  const mia = options.env && typeof options.env === 'object' ? options.env : {};
  const asked = [...names, ...Object.keys(mia)];
  const { env } = agentEnv(hostEnv, { names, mia, shell: asked.some((n) => !hostEnv[n]) ? loginShellEnv() : {} });
  // Un outil de Mia qui attend la validation de l'utilisateur peut durer : Claude Code abandonne sinon un appel MCP
  // au bout de 60 s, alors que la carte reste ouverte (l'agent croit à un échec et recommence). CLI Copilot : keepAlive.
  if (!env.MCP_TOOL_TIMEOUT) env.MCP_TOOL_TIMEOUT = String(30 * 60 * 1000);
  // Connecteurs MCP : tous ceux de la CLI (Work IQ, Atlassian, Notion, Google…) sont actifs, sauf ceux désactivés
  // pour Mia dans les réglages, coupés au lancement, avant toute connexion OAuth. Leurs outils ne sont pas autorisés
  // d'office : la CLI en demande l'accord, que Mia donne seule pour les lectures (lib/acp.js, mcpReadOnly).
  const off = (options.mcpOff || []).map((n) => String(n).trim()).filter(Boolean);
  engine = options.engine === 'claude' ? 'claude' : 'copilot';
  if (engine === 'claude') { startClaude(env); return; }
  const args = [
    '--acp',
    '--no-custom-instructions',
    ...(options.allowAll ? ['--allow-all-tools'] : []),
    ...off.map((n) => `--disable-mcp-server=${n}`),
    // Les outils de Mia sont autorisés d'office. Le terminal et l'écriture de fichiers : refusés en dur
    // seulement si l'utilisateur ne les a pas activés ; sinon la CLI demande une validation à chaque action
    // (carte d'approbation de Mia), sauf « tout autoriser » qui les approuve d'office.
    '--allow-tool=mia',
    ...(options.shellWrite ? [] : ['--deny-tool=shell', '--deny-tool=write']),
    // Dossiers accessibles en plus du dossier de travail (dépôt de Mia pour l'auto-amélioration).
    ...addDirs(options.addDirs).map((d) => `--add-dir=${d}`),
    ...(options.model ? ['--model', options.model] : []),
    // Fenêtre de contexte longue (≈ 1 M de jetons au lieu de 200 000) pour les modèles qui l'acceptent.
    ...(options.longContext ? ['--context', 'long_context'] : []),
  ];
  clearQuarantine([
    join(homedir(), '.copilot/.uv-cache'), join(homedir(), '.copilot/.uv-tools'), join(homedir(), '.local/share/uv'),
    process.env.UV_CACHE_DIR, process.env.UV_TOOL_DIR, process.env.UV_PYTHON_INSTALL_DIR,
  ]);
  runAgent(copilotPath, args, env, 'CLI Copilot', `CLI Copilot introuvable (« ${copilotPath} »). Installez-la, puis relancez l'installateur des outils de Mia.`);
}

// Claude Code : ses permissions, ses MCP et son modèle sont réglés par session (session/new), côté extension.
function startClaude(env) {
  // L'adaptateur utilise de préférence le « claude » installé (même version, même connexion que le terminal).
  // Sous Windows, un « claude.cmd » (installé par npm) est remplacé par son script, que l'adaptateur sait lancer.
  const claude = claudePath || findExe('claude', pathDirs);
  if (claude && !env.CLAUDE_CODE_EXECUTABLE) {
    const spec = launchSpec(claude, [], { dirs: pathDirs });
    env.CLAUDE_CODE_EXECUTABLE = spec.shell ? claude : spec.args[0] || spec.command;
  }
  // Version de Claude Code lui-même (l'adaptateur ACP ne donne que la sienne) : affichée par la vérification.
  if (env.CLAUDE_CODE_EXECUTABLE) {
    try {
      const v = launchSpec(env.CLAUDE_CODE_EXECUTABLE, ['--version'], { dirs: pathDirs, env });
      const out = spawnSync(v.command, v.args, { env, shell: v.shell, windowsHide: true, timeout: 5000, encoding: 'utf8' });
      engineVersion = /\d+\.\d+\.\d+[\w.-]*/.exec(out.stdout || '')?.[0] || '';
    } catch { /* version inconnue : sans gravité */ }
  }
  const found = claudeAcpPath || findExe('claude-agent-acp', pathDirs);
  if (found) runAgent(found, [], env, 'Claude Code', `Adaptateur Claude Code introuvable (« ${found} »).`);
  else runAgent('npx', ['-y', CLAUDE_ACP_PACKAGE], env, 'Claude Code', `Ni « claude-agent-acp » ni « npx » trouvés : installez Node.js 22+, puis « npm install -g ${CLAUDE_ACP_PACKAGE} ».`);
}

/**
 * Serveurs MCP de Claude Code (« claude mcp list », qui vérifie aussi leur connexion) : texte brut, analysé par
 * l'extension (parseClaudeMcpList). Lancé depuis le dossier de travail s'il existe, pour voir aussi les serveurs
 * du projet (.mcp.json) que verra la session.
 */
function claudeMcpList(req = {}) {
  const { env, dirs } = withPath(process.env);
  const claude = claudePath || findExe('claude', dirs);
  if (!claude) return Promise.reject(new Error('Claude Code (« claude ») introuvable sur cet ordinateur.'));
  let dir = homedir();
  try { const w = expandHome(String(req.workdir || '').trim()); if (w && statSync(w).isDirectory()) dir = w; } catch { /* dossier absent : dossier personnel */ }
  const spec = launchSpec(claude, ['mcp', 'list'], { dirs, env });
  return new Promise((resolveList, reject) => {
    const p = spawn(spec.command, spec.args, { cwd: dir, env, shell: spec.shell, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error('« claude mcp list » ne répond pas (60 s).')); }, 60000);
    p.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    p.stderr.setEncoding('utf8').on('data', (d) => { out += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolveList({ text: out });
      else reject(new Error(`« claude mcp list » a échoué (code ${code}) : ${out.trim().split('\n').pop() || ''}`.trim()));
    });
  });
}

function runAgent(command, args, env, name, notFound) {
  const spec = launchSpec(command, args, { dirs: pathDirs, env });
  agent = spawn(spec.command, spec.args, { cwd, env, shell: spec.shell, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  agent.on('error', (e) => {
    send({ fatal: e.code === 'ENOENT' ? notFound : `Impossible de lancer ${name} : ${e.message}` });
    shutdown();
  });
  agent.stderr.setEncoding('utf8').on('data', (d) => { stderrTail = (stderrTail + d).slice(-1500); });
  let out = '';
  agent.stdout.setEncoding('utf8').on('data', (d) => {
    out += d;
    let i;
    while ((i = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, i).trim();
      out = out.slice(i + 1);
      if (!line) continue;
      try { send({ acp: JSON.parse(line) }); } catch { /* sortie non JSON : ignorée */ }
    }
  });
  agent.on('exit', (code) => {
    if (!stopping) send({ fatal: `${name} s'est arrêté (code ${code}). ${stderrTail.trim().split('\n').pop() || ''}`.trim() });
    shutdown();
  });
  server.listen(0, '127.0.0.1', () => {
    send({ ready: true, cwd, mcpUrl: `http://127.0.0.1:${server.address().port}/mcp/${token}`, ...(engineVersion ? { engineVersion } : {}) });
  });
}

// ---------- Sessions Copilot existantes (repli quand la CLI ne sait pas les lister elle-même) ----------

// Début d'un fichier (les journaux de session peuvent être gros : seul le début sert au titre).
function head(file, bytes = 65536) {
  const fd = openSync(file, 'r');
  try { const buf = Buffer.alloc(bytes); return buf.subarray(0, readSync(fd, buf, 0, bytes, 0)).toString('utf8'); }
  finally { closeSync(fd); }
}

// Premier message de l'utilisateur d'un journal JSONL, quel que soit le nom exact des champs.
function firstUserMessage(file) {
  try {
    for (const line of head(file).split('\n')) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (!/user/i.test(String(e.type || e.role || ''))) continue;
      const c = e.data?.content ?? e.content ?? e.text ?? e.message?.content;
      const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text || '').join(' ') : '';
      if (text.trim()) return text.trim().replace(/\s+/g, ' ').slice(0, 120);
    }
  } catch { /* journal illisible */ }
  return '';
}

const yamlField = (text, key) => (new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(text)?.[1] || '').trim().replace(/^(['"])(.*)\1$/, '$2');

function listLocalSessions() {
  const root = join(homedir(), '.copilot', 'session-state');
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return []; }
  const sessions = [];
  for (const e of entries) {
    const dir = e.isDirectory();
    if (!dir && !e.name.endsWith('.jsonl')) continue;
    const id = dir ? e.name : e.name.slice(0, -'.jsonl'.length);
    if (!/^[\w-]+$/.test(id)) continue;
    const path = join(root, e.name);
    let title = ''; let cwd = ''; let updatedAt = 0;
    try { updatedAt = statSync(path).mtimeMs; } catch { /* entrée disparue */ }
    if (dir) {
      try {
        const meta = readFileSync(join(path, 'workspace.yaml'), 'utf8');
        title = yamlField(meta, 'summary'); cwd = yamlField(meta, 'cwd');
      } catch { /* pas de métadonnées */ }
      try { updatedAt = Math.max(updatedAt, statSync(join(path, 'events.jsonl')).mtimeMs); } catch { /* pas de journal */ }
    }
    if (!title) title = firstUserMessage(dir ? join(path, 'events.jsonl') : path);
    sessions.push({ id, title, cwd, updatedAt });
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100);
}

/**
 * Session d'une conversation temporaire de Mia, effacée du disque : le dossier ou fichier de ce nom exact, là où chaque CLI range ses
 * sessions. Rend le nombre d'éléments retirés (0 : déjà partie, ou rangée ailleurs).
 */
function forgetSession({ engine, id }) {
  if (!/^[A-Za-z0-9][\w-]{0,99}$/.test(String(id || ''))) throw new Error('identifiant de session invalide');
  const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)); } catch { return []; } };
  const roots = engine === 'claude' ? list(join(homedir(), '.claude', 'projects')) : [join(homedir(), '.copilot', 'session-state')];
  let removed = 0;
  for (const root of roots) {
    for (const name of [id, `${id}.jsonl`]) {
      const path = join(root, name);
      if (existsSync(path)) { rmSync(path, { recursive: true, force: true }); removed++; }
    }
  }
  return { removed };
}

// ---------- Ancien dépôt de skills (remplacé par les catalogues) ----------
//
// Mia lisait un clone git local (dossier réglé par l'utilisateur) : un dossier par skill avec son SKILL.md, dans
// .github/skills/, sinon skills/, sinon à la racine. Il n'en reste que la lecture servant à la migration : l'adresse
// du dépôt (qui devient un catalogue) et ses skills (installés comme skills perso). Aucune écriture.

const expandHome = (p) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

function skillsBase(repo) {
  for (const sub of ['.github/skills', 'skills']) if (existsSync(join(repo, sub))) return join(repo, sub);
  return repo;
}

function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { meta: {}, body: text.trim() };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return { meta, body: m[2].trim() };
}

function listRepoSkills(repo) {
  const base = skillsBase(repo);
  const skills = [];
  for (const e of readdirSync(base, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const file = join(base, e.name, 'SKILL.md');
    if (!existsSync(file)) continue;
    const { meta, body } = frontMatter(readFileSync(file, 'utf8'));
    if (!body) continue;
    skills.push({ id: e.name.toLowerCase(), name: meta.name || e.name, description: meta.description || '', prompt: body,
      ...(meta['mia-context'] ? { context: meta['mia-context'] } : {}), path: relPath(repo, file) });
  }
  return skills.sort((a, b) => a.id.localeCompare(b.id));
}

function git(repo, args, { full = false, timeout = 0 } = {}) {
  return new Promise((resolve) => {
    const p = spawn('git', ['-C', repo, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...(timeout ? { timeout } : {}), env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    let out = '';
    p.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    p.stderr.setEncoding('utf8').on('data', (d) => { out += d; });
    p.on('error', (e) => resolve({ code: -1, out: e.message }));
    // « close » et non « exit » : exit peut arriver avant la fin de la lecture de la sortie (résultat vide sous charge).
    p.on('close', (code) => resolve({ code, out: full ? out : out.trim().slice(-800) }));
  });
}


/** Migration de l'ancien dépôt de skills : adresse du dépôt (origin) et skills qu'il contient. */
async function legacySkillsRepo(req) {
  const repo = expandHome(String(req.dir || '').trim());
  if (!repo || !existsSync(join(repo, '.git'))) throw new Error(`« ${repo || '(vide)'} » n'est pas un clone git.`);
  const url = await git(repo, ['remote', 'get-url', 'origin']);
  return { url: url.code === 0 ? url.out.trim() : '', skills: listRepoSkills(repo) };
}

// ---------- Catalogues partagés (skills, pages, apps) ----------
//
// Un catalogue est un dépôt git (GitHub, GitLab, d'entreprise ou non) que Mia clone elle-même dans
// ~/.mia/catalogues/<id> : un cache, remis à l'état du dépôt à chaque synchronisation, où l'on ne travaille jamais.
//   skills/<id>/SKILL.md           skills (format SKILL.md ; un skill encore dans .github/skills/<id>/ est lu, et déplacé
//                                  dans skills/ quand on le repartage)
//   pages/<id>/page.json + page.html
//   apps/<id>/app.json + fichiers
//   mia-catalog.json               facultatif : { name, description, roles: [], tags: [], publish } (métiers et tags proposés ;
//                                  publish: "direct" = partages poussés sur la branche principale, sinon par pull request)
//   <élément>/README.md            facultatif : descriptif (Markdown) ; <élément>/screenshots/*.png|jpg|webp : captures
// Partager = une branche poussée : l'extension ouvre ensuite la page de pull request (merge request) de la forge.
// Poussé directement sur la branche principale si le catalogue le veut (publish: "direct", choisi par qui peut y
// écrire) ou s'il est encore vide ; branche protégée ou droits insuffisants : repli sur la pull request. Identifiants git habituels de l'utilisateur, aucun jeton.
const CATALOGS_ROOT = join(homedir(), '.mia', 'catalogues');
const CATALOG_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ITEM_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const CATALOG_URL = /^(https?:\/\/|ssh:\/\/|git@[\w.-]+:|file:\/\/|\/)[^\s]+$/;
const CATALOG_MAX = 900_000; // un message de l'hôte vers l'extension fait 1 Mo au plus
const SEP = '\x1f';
const SHOT_EXT = /\.(png|jpe?g|webp|gif)$/i;
const SHOT_MAX = 400_000; // octets par capture
const SHOT_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/** Descriptif (README.md, tronqué) et noms des captures d'un élément, lus dans le clone. */
function itemExtras(dir, path) {
  const readme = existsSync(join(dir, path, 'README.md')) ? readFileSync(join(dir, path, 'README.md'), 'utf8').trim() : '';
  const shotDir = join(dir, path, 'screenshots');
  const shots = existsSync(shotDir) ? readdirSync(shotDir).filter((f) => SHOT_EXT.test(f) && statSync(join(shotDir, f)).size <= SHOT_MAX).sort().slice(0, 6) : [];
  return { ...(readme ? { readme: readme.length > 4000 ? `${readme.slice(0, 4000)}…` : readme } : {}), ...(shots.length ? { shots } : {}) };
}

/** Captures d'un élément, en base64 (fiche détaillée, et renvoyées telles quelles quand on repartage l'élément). */
function catalogMedia(dir, req) {
  const path = itemPath(dir, req.type, req.item);
  const out = [];
  let total = 0;
  for (const name of itemExtras(dir, path).shots || []) {
    const buf = readFileSync(join(dir, path, 'screenshots', name));
    if ((total += buf.length * 1.37) > CATALOG_MAX) break;
    out.push({ path: `screenshots/${name}`, mime: SHOT_MIME[name.split('.').pop().toLowerCase()], base64: buf.toString('base64') });
  }
  return { shots: out };
}

function catalogDir(req) {
  const id = String(req.id || '');
  if (!CATALOG_ID.test(id)) throw new Error(`Identifiant de catalogue invalide : ${id}`);
  return join(CATALOGS_ROOT, id);
}

/** Dossier d'un élément dans le clone (relatif, avec « / »). */
/** Emplacements d'un skill : skills/<id> (celui où Mia écrit), puis l'ancien .github/skills/<id>. */
const skillPaths = (item) => [`skills/${item}`, `.github/skills/${item}`];
/** Chemins à suivre dans l'historique git d'un élément (un skill a pu changer de dossier). */
const historyPaths = (dir, type, item) => (type === 'skill' ? skillPaths(item) : [itemPath(dir, type, item)]);

function itemPath(dir, type, item) {
  if (!ITEM_ID.test(String(item || ''))) throw new Error(`Identifiant invalide : ${item}`);
  if (type === 'skill') return skillPaths(item).find((p) => existsSync(join(dir, p))) || `skills/${item}`;
  if (type === 'page') return `pages/${item}`;
  if (type === 'app') return `apps/${item}`;
  throw new Error(`Type inconnu : ${type}`);
}

const readJsonText = (text) => { try { return JSON.parse(text); } catch { return null; } };
const readJson = (file) => { try { return readJsonText(readFileSync(file, 'utf8')); } catch { return null; } };
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean);

async function defaultBranch(dir) {
  await git(dir, ['remote', 'set-head', 'origin', '-a']);
  const r = await git(dir, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (r.code === 0 && r.out.startsWith('origin/')) return r.out.slice(7);
  // Dépôt sans HEAD distant connu : première branche distante, sinon dépôt vide.
  const b = await git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin']);
  const first = b.out.split('\n').map((x) => x.trim()).find((x) => x && x !== 'origin/HEAD' && x !== 'origin');
  return first ? first.replace(/^origin\//, '') : '';
}

/** Clone (ou met à jour) le catalogue : le clone suit exactement la branche principale du dépôt. */
async function catalogSync(req) {
  const dir = catalogDir(req);
  const url = String(req.url || '').trim();
  if (!CATALOG_URL.test(url) || url.startsWith('-')) throw new Error(`Adresse de dépôt non reconnue : « ${url} » (https://…, git@…, ssh://…).`);
  if (existsSync(join(dir, '.git'))) {
    const cur = await git(dir, ['remote', 'get-url', 'origin']);
    if (cur.code !== 0 || cur.out !== url) rmSync(dir, { recursive: true, force: true });
  }
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(CATALOGS_ROOT, { recursive: true });
    rmSync(dir, { recursive: true, force: true });
    const r = await git(CATALOGS_ROOT, ['clone', '-q', '-c', 'core.symlinks=false', '--', url, dir]);
    if (r.code !== 0) throw new Error(`Clonage impossible : ${r.out || 'raison inconnue'}. Vérifiez l'adresse et vos accès git (identifiants ou clé SSH).`);
  } else {
    const r = await git(dir, ['fetch', '-q', '--prune', 'origin']);
    if (r.code !== 0) throw new Error(`Mise à jour impossible (git fetch) : ${r.out}`);
  }
  // Lien symbolique d'un catalogue : écrit comme un simple texte, il ne peut pas faire lire un fichier de l'ordinateur.
  await git(dir, ['config', 'core.symlinks', 'false']);
  const branch = await defaultBranch(dir);
  if (branch) {
    const r = await git(dir, ['checkout', '-q', '-f', '-B', branch, `origin/${branch}`]);
    if (r.code !== 0) throw new Error(`git checkout a échoué : ${r.out}`);
    await git(dir, ['clean', '-fdq']);
  }
  return { branch, ...(await catalogList(dir, branch)) };
}

/** Dernier commit qui touche un chemin, et empreinte (arbre git) de son contenu actuel. */
async function lastChange(dir, path) {
  const [log, tree] = await Promise.all([
    git(dir, ['log', '-1', `--format=%H${SEP}%an${SEP}%aI${SEP}%s`, '--', path]),
    git(dir, ['rev-parse', `HEAD:${path}`]),
  ]);
  const [commit, author, date, subject] = log.out.split(SEP);
  return { commit: commit || '', author: author || '', date: date || '', subject: subject || '', tree: tree.code === 0 ? tree.out : '' };
}

async function catalogList(dir, branch) {
  const manifest = readJson(join(dir, 'mia-catalog.json')) || {};
  if (!branch) return { manifest, items: [], empty: true };
  const items = [];
  const seen = new Set();
  for (const skillBase of ['skills', '.github/skills'].filter((s) => existsSync(join(dir, s)))) {
    for (const e of readdirSync(join(dir, skillBase), { withFileTypes: true })) {
      const file = join(dir, skillBase, e.name, 'SKILL.md');
      if (!e.isDirectory() || !ITEM_ID.test(e.name) || !existsSync(file) || seen.has(e.name)) continue;
      seen.add(e.name);
      const { meta, body } = frontMatter(readFileSync(file, 'utf8'));
      if (!body) continue;
      let source = null;
      try { source = meta['mia-source'] ? JSON.parse(meta['mia-source']) : null; } catch { source = null; }
      items.push({ type: 'skill', id: e.name, path: `${skillBase}/${e.name}`, name: meta.name || e.name, description: meta.description || '',
        prompt: body, ...(meta['mia-context'] ? { context: meta['mia-context'] } : {}), ...(meta['mia-env'] ? { env: String(meta['mia-env']).split(/[\s,;]+/).filter(Boolean) } : {}), version: meta['mia-version'] || '',
        roles: list(meta['mia-roles']), tags: list(meta['mia-tags']), requires: meta['mia-requires'] || '', forkedFrom: meta['mia-forked-from'] || source?.forkedFrom || '',
        ...(list(meta['mia-renamed-from']).length ? { renamedFrom: list(meta['mia-renamed-from']) } : {}),
        ...itemExtras(dir, `${skillBase}/${e.name}`) });
    }
  }
  for (const [type, folder, file] of [['page', 'pages', 'page.json'], ['app', 'apps', 'app.json']]) {
    if (!existsSync(join(dir, folder))) continue;
    for (const e of readdirSync(join(dir, folder), { withFileTypes: true })) {
      const meta = e.isDirectory() && ITEM_ID.test(e.name) ? readJson(join(dir, folder, e.name, file)) : null;
      if (!meta) continue;
      const base = { type, id: e.name, path: `${folder}/${e.name}`, version: String(meta.version || ''), roles: list(meta.roles), tags: list(meta.tags),
        requires: String(meta.requires || ''), forkedFrom: String(meta.forkedFrom || ''), description: String(meta.description || meta.summary || ''),
        ...itemExtras(dir, `${folder}/${e.name}`) };
      items.push(type === 'page'
        ? { ...base, name: String(meta.title || e.name), recipe: String(meta.recipe || ''), external: meta.external === true }
        : { ...base, name: String(meta.name || e.name), static: meta.static === true || !Array.isArray(meta.start), start: Array.isArray(meta.start) ? meta.start.map(String) : [] });
    }
  }
  await Promise.all(items.map(async (it) => Object.assign(it, await lastChange(dir, it.path))));
  // Garde-fou de taille : les consignes des skills sont tronquées au-delà (relues en entier par « get »).
  let size = JSON.stringify(items).length;
  for (const it of items) { if (size < CATALOG_MAX) break; if (it.prompt?.length > 2000) { size -= it.prompt.length - 2000; it.prompt = `${it.prompt.slice(0, 2000)}…`; it.truncated = true; } }
  return { manifest, items: items.sort((a, b) => (b.date || '').localeCompare(a.date || '')) };
}

/** Fichiers d'un élément à une révision donnée (HEAD par défaut) : texte en clair, binaire ou trop gros à null. */
async function catalogGet(dir, req) {
  itemPath(dir, req.type, req.item); // contrôle l'identifiant et le type
  const rev = /^[0-9a-f]{7,40}$/i.test(String(req.rev || '')) ? req.rev : 'HEAD';
  // Le dossier où l'élément se trouvait à cette version (un skill a pu passer de .github/skills à skills).
  let path = '', ls = null;
  for (const p of historyPaths(dir, req.type, req.item)) {
    ls = await git(dir, ['ls-tree', '-r', '-l', '--full-tree', rev, '--', p], { full: true });
    path = p;
    if (ls.code !== 0 || ls.out.trim()) break;
  }
  if (ls.code !== 0) throw new Error(`Élément introuvable à cette version : ${path}`);
  const files = [];
  let total = 0;
  for (const line of ls.out.split('\n')) {
    const m = /^\d+ blob (\w+)\s+(\d+)\t(.+)$/.exec(line.trim());
    if (!m) continue;
    const rel = m[3].slice(path.length + 1);
    const size = Number(m[2]);
    if (size > 300_000 || !TEXT_EXT.test(rel) || total + size > CATALOG_MAX) { files.push({ path: rel, content: null, size }); continue; }
    const show = await git(dir, ['show', `${rev}:${m[3]}`], { full: true });
    total += size;
    files.push({ path: rel, content: show.code === 0 ? show.out : null });
  }
  if (!files.length) throw new Error(`Élément introuvable : ${path}`);
  return { path, rev, files };
}

/** Historique d'un élément (du plus récent au plus ancien), depuis une révision exclue si donnée. */
async function catalogHistory(dir, req) {
  const path = itemPath(dir, req.type, req.item);
  const since = /^[0-9a-f]{7,40}$/i.test(String(req.since || '')) ? req.since : '';
  // Révision de départ absente du dépôt (historique réécrit) : tout l'historique.
  const known = since && (await git(dir, ['cat-file', '-e', `${since}^{commit}`])).code === 0;
  const paths = historyPaths(dir, req.type, req.item);
  const r = await git(dir, ['log', '-30', `--format=%H${SEP}%an${SEP}%aI${SEP}%B\x1e`, ...(known ? [`${since}..HEAD`] : []), '--', ...paths], { full: true });
  const meta = (type) => (type === 'skill' ? 'SKILL.md' : type === 'page' ? 'page.json' : 'app.json');
  const commits = [];
  for (const chunk of r.out.split('\x1e')) {
    const [commit, author, date, message] = chunk.replace(/^\s+/, '').split(SEP);
    if (!commit || !/^[0-9a-f]{40}$/.test(commit)) continue;
    let head = { code: 1 };
    for (const p of paths) if (head.code !== 0) head = await git(dir, ['show', `${commit}:${p}/${meta(req.type)}`], { full: true });
    let version = '';
    if (head.code === 0) version = req.type === 'skill' ? frontMatter(head.out).meta['mia-version'] || '' : String(readJsonText(head.out)?.version || '');
    commits.push({ commit, author, date, message: (message || '').trim(), version });
  }
  return { path, commits, sinceKnown: !!known };
}

async function catalogDiff(dir, req) {
  const from = /^[0-9a-f]{7,40}$/i.test(String(req.from || '')) ? req.from : '';
  if (!from) throw new Error('Révision de départ manquante.');
  const r = await git(dir, ['diff', '--no-color', '-M', from, 'HEAD', '--', ...historyPaths(dir, req.type, req.item)], { full: true });
  if (r.code !== 0) throw new Error(`git diff a échoué : ${r.out.slice(-400)}`);
  return { diff: r.out.length > 60000 ? `${r.out.slice(0, 60000)}\n[… diff tronqué]` : r.out };
}

/**
 * Partage : écrit l'élément sur une nouvelle branche partie de la branche principale, commit, push. Dépôt encore
 * vide : premier commit poussé directement sur « main » (il n'y a rien sur quoi ouvrir une pull request).
 */
async function catalogPublish(req) {
  const { branch: base } = await catalogSync(req);
  const dir = catalogDir(req);
  const branch = String(req.branch || '');
  if (!/^mia\/[\w./-]{1,100}$/.test(branch) || branch.includes('..')) throw new Error(`Nom de branche refusé : ${branch}`);
  // Un skill s'écrit toujours dans skills/<id> ; s'il était dans l'ancien .github/skills/<id>, il y est retiré (déplacé).
  const path = req.type === 'skill' ? (itemPath(dir, 'skill', req.item), `skills/${req.item}`) : itemPath(dir, req.type, req.item);
  const moved = req.type === 'skill' ? [`.github/skills/${req.item}`] : [];
  const files = Array.isArray(req.files) ? req.files : [];
  if (!files.length || files.length > 200) throw new Error('Rien à partager (ou plus de 200 fichiers).');
  const direct = !base || readJson(join(dir, 'mia-catalog.json'))?.publish === 'direct';
  let r = base
    ? await git(dir, ['checkout', '-q', '-f', '-B', branch, `origin/${base}`])
    : await git(dir, ['checkout', '-q', '-f', '--orphan', 'main']);
  if (r.code !== 0) throw new Error(`Création de la branche impossible : ${r.out}`);
  const full = join(dir, path);
  rmSync(full, { recursive: true, force: true });
  for (const old of moved) rmSync(join(dir, old), { recursive: true, force: true });
  mkdirSync(full, { recursive: true });
  for (const f of files) {
    const p = String(f?.path || '').replace(/^\.\//, '');
    if (!APP_FILE.test(p) || p.length > 200) throw new Error(`Chemin de fichier refusé : ${f?.path}`);
    const out = resolve(full, p);
    if (!out.startsWith(full + sep)) throw new Error(`Chemin de fichier refusé : ${f?.path}`);
    // Capture d'écran : seul contenu binaire accepté (base64), dans screenshots/.
    if (f.base64 != null && !(/^screenshots\/[^/]+$/.test(p) && SHOT_EXT.test(p))) throw new Error(`Fichier binaire refusé : ${p}`);
    const content = f.base64 != null ? Buffer.from(String(f.base64), 'base64') : String(f.content ?? '');
    if (f.base64 != null && content.length > SHOT_MAX) throw new Error(`Capture trop lourde : ${p} (400 Ko au plus)`);
    if (Buffer.byteLength(content) > FILE_MAX) throw new Error(`Fichier trop gros : ${p} (2 Mo au plus)`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, content);
  }
  const back = () => (base ? git(dir, ['checkout', '-q', '-f', base]) : Promise.resolve());
  try {
    r = await git(dir, ['add', '-A', '--', path]);
    if (r.code === 0 && moved.length) r = await git(dir, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...moved]);
    if (r.code !== 0) throw new Error(`git add a échoué : ${r.out}`);
    if (base && (await git(dir, ['diff', '--cached', '--quiet', `origin/${base}`, '--', path, ...moved])).code === 0) return { unchanged: true, path };
    return await commitAndPush(dir, { base, branch, direct, path, message: String(req.message || `Partage de ${path} depuis Mia`).slice(0, 2000) });
  } finally {
    await back();
    if (base) await git(dir, ['branch', '-q', '-D', branch]);
  }
}

/** Commit de ce qui est indexé, puis envoi : sur la branche principale si `direct` (repli en pull request), sinon sur `branch`. */
async function commitAndPush(dir, { base, branch, direct, path, message }) {
  let refused = '';
  let r = await git(dir, ['commit', '-q', '-m', message]);
  // Pas d'identité git sur cet ordinateur : commit signé « Utilisateur de Mia » plutôt qu'un échec.
  if (r.code !== 0 && /user\.(name|email)|identity/i.test(r.out)) r = await git(dir, ['-c', 'user.name=Utilisateur de Mia', '-c', 'user.email=mia@localhost', 'commit', '-q', '-m', message]);
  if (r.code !== 0) throw new Error(`git commit a échoué : ${r.out}`);
  const remote = (await git(dir, ['remote', 'get-url', 'origin'])).out;
  if (direct) {
    const main = base || 'main';
    const push = await git(dir, ['push', '-q', 'origin', `HEAD:refs/heads/${main}`]);
    if (push.code === 0) return { path, branch: main, base: main, direct: true, remote };
    if (!base) throw new Error(`Envoi impossible (git push) : ${push.out}. Vérifiez votre droit d'écriture sur le dépôt.`);
    // Branche principale protégée, ou pas le droit d'y écrire : la branche part en pull request.
    refused = push.out;
  }
  const push = await git(dir, ['push', '-q', '-u', 'origin', branch]);
  if (push.code !== 0) throw new Error(`Envoi impossible (git push) : ${push.out}. Vérifiez votre droit d'écriture sur le dépôt.`);
  return { path, branch, base, direct: false, remote, ...(refused ? { directRefused: refused.slice(0, 300) } : {}) };
}

/** En-tête « mia-renamed-from » d'un SKILL.md complété par l'ancien identifiant (les anciens noms restent). */
function withRenamedFrom(text, from) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return `---\nmia-renamed-from: ${JSON.stringify(from)}\n---\n\n${text}`;
  const lines = m[1].split(/\r?\n/);
  const i = lines.findIndex((l) => /^mia-renamed-from:/.test(l));
  const prev = i < 0 ? [] : lines[i].replace(/^mia-renamed-from:\s*/, '').replace(/^["']|["']$/g, '').split(/[\s,;]+/).filter(Boolean);
  const line = `mia-renamed-from: ${JSON.stringify([...new Set([...prev, from])].join(', '))}`;
  if (i < 0) lines.push(line); else lines[i] = line;
  return `---\n${lines.join('\n')}\n---${text.slice(m[0].length)}`;
}

/**
 * Renomme un skill du catalogue : dossier déplacé (git mv, historique gardé) vers skills/<to>, SKILL.md marqué
 * « mia-renamed-from » pour que les copies installées le retrouvent. Envoi direct ou en pull request, comme un partage.
 */
async function catalogRename(req) {
  if (req.type !== 'skill') throw new Error('Seuls les skills se renomment pour l’instant.');
  const from = String(req.from || ''); const to = String(req.to || '');
  if (!ITEM_ID.test(from) || !ITEM_ID.test(to) || from === to) throw new Error(`Identifiant refusé : « ${to} » (lettres, chiffres, tirets).`);
  const { branch: base } = await catalogSync(req);
  if (!base) throw new Error('Catalogue vide : rien à renommer.');
  const dir = catalogDir(req);
  const branch = String(req.branch || '');
  if (!/^mia\/[\w./-]{1,100}$/.test(branch) || branch.includes('..')) throw new Error(`Nom de branche refusé : ${branch}`);
  const direct = readJson(join(dir, 'mia-catalog.json'))?.publish === 'direct';
  let r = await git(dir, ['checkout', '-q', '-f', '-B', branch, `origin/${base}`]);
  if (r.code !== 0) throw new Error(`Création de la branche impossible : ${r.out}`);
  try {
    const fromPath = ['skills', '.github/skills'].map((b) => `${b}/${from}`).find((p) => existsSync(join(dir, p, 'SKILL.md')));
    if (!fromPath) throw new Error(`/${from} n'est plus dans le catalogue.`);
    const path = `skills/${to}`;
    if (existsSync(join(dir, path)) || existsSync(join(dir, '.github/skills', to))) throw new Error(`/${to} existe déjà dans le catalogue.`);
    mkdirSync(join(dir, 'skills'), { recursive: true });
    r = await git(dir, ['mv', fromPath, path]);
    if (r.code !== 0) throw new Error(`git mv a échoué : ${r.out}`);
    const md = join(dir, path, 'SKILL.md');
    writeFileSync(md, withRenamedFrom(readFileSync(md, 'utf8'), from));
    r = await git(dir, ['add', '-A', '--', path]); // l'ancien chemin est déjà retiré de l'index par git mv
    if (r.code !== 0) throw new Error(`git add a échoué : ${r.out}`);
    return await commitAndPush(dir, { base, branch, direct, path, message: String(req.message || `Renomme /${from} en /${to}`).slice(0, 2000) });
  } finally {
    await git(dir, ['checkout', '-q', '-f', base]);
    await git(dir, ['branch', '-q', '-D', branch]);
  }
}

/**
 * Mode de publication du catalogue (« direct » ou « review ») : écrit dans mia-catalog.json et poussé sur la branche
 * principale. Refusé par la forge à qui n'a pas le droit d'y écrire : c'est le choix de qui gère le dépôt.
 */
async function catalogConfigure(req) {
  if (!['direct', 'review'].includes(req.publish)) throw new Error(`Mode inconnu : ${req.publish}`);
  const { branch: base } = await catalogSync(req);
  const dir = catalogDir(req);
  const file = join(dir, 'mia-catalog.json');
  const manifest = readJson(file) || {};
  if ((manifest.publish === 'direct' ? 'direct' : 'review') === req.publish) return { publish: req.publish, unchanged: true };
  if (req.publish === 'direct') manifest.publish = 'direct'; else delete manifest.publish;
  if (!base) await git(dir, ['checkout', '-q', '-f', '--orphan', 'main']);
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  const message = req.publish === 'direct' ? 'Catalogue : partages publiés directement' : 'Catalogue : partages par pull request';
  let r = await git(dir, ['add', 'mia-catalog.json']);
  if (r.code === 0) r = await git(dir, ['commit', '-q', '-m', message]);
  if (r.code !== 0 && /user\.(name|email)|identity/i.test(r.out)) r = await git(dir, ['-c', 'user.name=Utilisateur de Mia', '-c', 'user.email=mia@localhost', 'commit', '-q', '-m', message]);
  if (r.code !== 0) throw new Error(`git commit a échoué : ${r.out}`);
  const push = await git(dir, ['push', '-q', 'origin', `HEAD:refs/heads/${base || 'main'}`]);
  if (push.code !== 0) {
    rmSync(dir, { recursive: true, force: true }); // commit local non poussé : le clone est refait à la prochaine lecture
    throw new Error(`Réglage refusé par le dépôt : seul qui peut écrire sur sa branche principale (non protégée) peut le changer. ${push.out}`);
  }
  return { publish: req.publish, ...(await catalogSync(req)) };
}

async function catalogOp(req) {
  if (req.op === 'legacy-skills') return legacySkillsRepo(req);
  if (req.op === 'sync') return catalogSync(req);
  if (req.op === 'configure') return catalogConfigure(req);
  if (req.op === 'publish') return catalogPublish(req);
  if (req.op === 'rename') return catalogRename(req);
  const dir = catalogDir(req);
  if (req.op === 'forget') { rmSync(dir, { recursive: true, force: true }); return { removed: true }; }
  if (!existsSync(join(dir, '.git'))) throw new Error('Catalogue pas encore récupéré : mettez-le à jour.');
  if (req.op === 'list') return catalogList(dir, await defaultBranch(dir));
  if (req.op === 'get') return catalogGet(dir, req);
  if (req.op === 'history') return catalogHistory(dir, req);
  if (req.op === 'diff') return catalogDiff(dir, req);
  if (req.op === 'media') return catalogMedia(dir, req);
  throw new Error(`Opération inconnue : ${req.op}`);
}

// ---------- Transcription locale ----------

function startTranscriber(options = {}) {
  if (!pythonPath) {
    send({ transcribeFatal: "Transcription locale non installée. Relancez l'installateur des outils de Mia en acceptant la transcription locale (la commande est dans Réglages → Transcription)." });
    return;
  }
  let fatal = false;
  const fail = (text) => { if (!fatal && !stopping) { fatal = true; send({ transcribeFatal: text }); } };
  const venv = isAbsolute(pythonPath) ? dirname(dirname(pythonPath)) : '';
  if (venv && existsSync(join(venv, 'pyvenv.cfg'))) clearQuarantine([venv]);
  worker = spawn(pythonPath, [workerPath, options.model || ''], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  worker.on('error', (e) => fail(`Impossible de lancer la transcription locale : ${e.message}. Relancez l'installateur des outils de Mia en acceptant la transcription locale (la commande est dans Réglages → Transcription).`));
  let errTail = '';
  worker.stderr.setEncoding('utf8').on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  let out = '';
  worker.stdout.setEncoding('utf8').on('data', (d) => {
    out += d;
    let i;
    while ((i = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, i).trim();
      out = out.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.fatal) fail(m.fatal);
      else if (m.ready) send({ transcribeReady: { model: m.model, voice: !!m.voice } });
      else if (m.status) send({ transcribeStatus: m.status });
      else send({ transcribed: m });
    }
  });
  worker.on('exit', (code) => fail(`La transcription locale s'est arrêtée (code ${code}). ${errTail.trim().split('\n').pop() || ''}`.trim()));
}

// ---------- Synthèse vocale locale (Piper, Kokoro) ----------

function startSpeaker() {
  if (speaker) return true;
  if (!pythonPath) {
    send({ speakFatal: "Voix naturelles indisponibles : l'environnement Python des outils de Mia n'est pas installé (installez la transcription locale avec les outils de Mia)." });
    return false;
  }
  const venv = isAbsolute(pythonPath) ? dirname(dirname(pythonPath)) : '';
  if (venv && existsSync(join(venv, 'pyvenv.cfg'))) clearQuarantine([venv]);
  speaker = spawn(pythonPath, [speakPath], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let errTail = '';
  speaker.stderr.setEncoding('utf8').on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  speaker.on('error', (e) => { send({ speakFatal: `Synthèse vocale impossible à lancer : ${e.message}` }); speaker = null; });
  speaker.on('exit', (code) => {
    if (!stopping) send({ speakFatal: `La synthèse vocale s'est arrêtée (code ${code}). ${errTail.trim().split('\n').pop() || ''}`.trim() });
    speaker = null;
  });
  let out = '';
  speaker.stdout.setEncoding('utf8').on('data', (d) => {
    out += d;
    let i;
    while ((i = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, i).trim();
      out = out.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.status) send({ speakStatus: m.status }); else send({ spoken: m });
    }
  });
  return true;
}

// ---------- Applications locales ----------
// Sites avec serveur rangés par l'utilisateur dans un dossier : <dossier>/<id>/app.json
//   { "name": "…", "start": ["node", "server.mjs"], "url": "http://localhost:4848" }
// L'extension n'envoie jamais de commande : seulement l'id de l'app et l'empreinte (SHA-256) de son app.json
// que l'utilisateur a autorisée dans les réglages. L'hôte relit app.json et refuse s'il a changé depuis.
// Le serveur est lancé détaché (il survit à l'hôte, relancé à chaque demande) ; son pid et son journal
// sont gardés dans ~/.mia/apps/.
const APP_ID = /^[A-Za-z0-9][\w.-]{0,63}$/;
const APPS_STATE = join(homedir(), '.mia', 'apps');
const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(\/\S*)?$/;

// Dossiers automatiques des apps : ~/.mia/applications/<dépôt>, hors de toute copie git (synchronisés par
// l'extension avec le dépôt GitHub). Avant la 1.132, le défaut était apps/ d'une copie locale du dépôt de
// sauvegarde : ses apps sont recopiées une fois dans le premier dossier automatique créé.
const APPS_ROOT = join(homedir(), '.mia', 'applications');
const APPS_OLD_DEFAULT = join(homedir(), 'workspace', 'projects', 'personal', 'mia-data', 'apps');

function appsBase(req) {
  const base = expandHome(String(req.dir || '').trim());
  if (!base || !isAbsolute(base)) throw new Error('Indiquez le dossier des apps en chemin absolu (ou commençant par ~/).');
  if (dirname(resolve(base)) === APPS_ROOT && !existsSync(base)) {
    const first = !existsSync(APPS_ROOT);
    mkdirSync(base, { recursive: true });
    if (first) try {
      for (const d of readdirSync(APPS_OLD_DEFAULT, { withFileTypes: true })) {
        if (d.isDirectory() && APP_ID.test(d.name) && existsSync(join(APPS_OLD_DEFAULT, d.name, 'app.json'))) {
          cpSync(join(APPS_OLD_DEFAULT, d.name), join(base, d.name), { recursive: true, filter: (src) => !/[\\/](\.[^\\/]*|node_modules)$/.test(src) });
        }
      }
    } catch { /* pas d'ancien dossier */ }
  }
  if (!existsSync(base) || !statSync(base).isDirectory()) throw new Error(`Dossier des apps introuvable : ${base}`);
  return base;
}

function readApp(base, id) {
  if (!APP_ID.test(String(id))) throw new Error(`Nom d'app invalide : ${id}`);
  const dir = join(base, id);
  const text = readFileSync(join(dir, 'app.json'), 'utf8');
  const hash = createHash('sha256').update(text).digest('hex');
  let a;
  try { a = JSON.parse(text); } catch { throw new Error(`${id}/app.json n'est pas du JSON valide.`); }
  // « static » : fichiers servis par le serveur statique de Mia (aucune commande de l'app).
  const isStatic = a.static === true;
  const start = Array.isArray(a.start) && a.start.length && a.start.every((x) => typeof x === 'string' && x) ? a.start : null;
  const url = typeof a.url === 'string' && LOCAL_URL.test(a.url) ? a.url : '';
  const problem = !isStatic && !start ? '« start » doit être une liste [commande, arguments…].' : !url ? '« url » doit être une adresse http://localhost:port.' : '';
  // source : provenance d'une app installée depuis un catalogue partagé (lib/catalog.js), sinon absente.
  const source = a.source && typeof a.source === 'object' && !Array.isArray(a.source) ? a.source : null;
  return { id, dir, hash, name: String(a.name || id), description: String(a.description || ''), start: isStatic ? [] : start || [], static: isStatic, url, problem, generated: a.generated === true, ...(source ? { source } : {}) };
}

/** Le serveur répond-il (n'importe quel code HTTP) ? */
const answers = (url, timeout = 800) => new Promise((done) => {
  if (!url) { done(false); return; }
  const req = httpGet(url, { timeout }, (res) => { res.resume(); done(true); });
  req.on('timeout', () => { req.destroy(); done(false); });
  req.on('error', () => done(false));
});
const pidFile = (id) => join(APPS_STATE, `${id}.pid`);
const logFile = (id) => join(APPS_STATE, `${id}.log`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const appPid = (id) => { try { const n = Number(readFileSync(pidFile(id), 'utf8')); return n > 0 && alive(n) ? n : 0; } catch { return 0; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logTail = (id) => { try { return readFileSync(logFile(id), 'utf8').trim().split('\n').slice(-5).join('\n'); } catch { return ''; } };
const publicApp = ({ dir, ...a }) => a;

async function appsOp(req) {
  const base = appsBase(req);
  if (req.op === 'list') {
    const ids = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(base, d.name, 'app.json'))).map((d) => d.name).sort();
    const apps = await Promise.all(ids.map(async (id) => {
      let app;
      try { app = readApp(base, id); } catch (e) { return { id, name: id, problem: e.message }; }
      return { ...publicApp(app), running: await answers(app.url), managed: !!appPid(id) };
    }));
    return { dir: base, apps };
  }
  if (req.op === 'write') return writeApp(base, req);
  if (req.op === 'files') return { dir: base, ...syncFiles(base) };
  if (req.op === 'get') return { path: req.path, base64: readFileSync(syncPath(base, req.path)).toString('base64') };
  if (req.op === 'put') return putFiles(base, req);
  const app = readApp(base, req.id);
  if (req.op === 'read') return readAppFiles(app);
  if (req.op === 'start') {
    if (app.problem) throw new Error(`${app.id}/app.json : ${app.problem}`);
    if (!req.hash || req.hash !== app.hash) throw new Error(`« ${app.name} » n'est pas autorisée, ou son app.json a changé depuis votre autorisation : autorisez-la dans les réglages de Mia.`);
    if (await answers(app.url)) return { url: app.url, started: false };
    mkdirSync(APPS_STATE, { recursive: true });
    const log = openSync(logFile(app.id), 'a');
    const { env, dirs } = withPath();
    env.PORT = new URL(app.url).port || '80'; // serveur propre à l'app : il écoute sur ce port
    const [cmd, ...args] = app.static ? ['node', HOST_FILE, '--serve-static', app.dir, '--port', String(new URL(app.url).port || 80)] : app.start;
    const spec = launchSpec(cmd === 'node' ? process.execPath : cmd, args, { dirs, env });
    let failed = null;
    const child = spawn(spec.command, spec.args, { cwd: app.dir, env, shell: spec.shell, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    child.on('error', (e) => { failed = e; });
    closeSync(log);
    if (child.pid) writeFileSync(pidFile(app.id), String(child.pid));
    child.unref();
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      if (failed) throw new Error(`Lancement impossible (${app.static ? 'serveur de Mia' : app.start.join(' ')}) : ${failed.message}`);
      if (child.exitCode !== null) throw new Error(`Le serveur s'est arrêté aussitôt (code ${child.exitCode}).\n${logTail(app.id)}`);
      if (await answers(app.url, 400)) return { url: app.url, started: true };
    }
    throw new Error(`Le serveur ne répond pas sur ${app.url} après 15 s (journal : ${logFile(app.id)}).`);
  }
  if (req.op === 'stop') return stopApp(app);
  throw new Error(`Opération inconnue : ${req.op}`);
}

async function stopApp(app) {
  {
    const pid = appPid(app.id);
    if (!pid) {
      if (await answers(app.url)) throw new Error(`Ce serveur n'a pas été lancé par Mia : arrêtez-le là où il a été lancé.`);
      return { stopped: false };
    }
    // Lancé détaché : il mène son propre groupe de processus (ses enfants s'arrêtent avec lui).
    try { process.kill(process.platform === 'win32' ? pid : -pid, 'SIGTERM'); } catch { try { process.kill(pid); } catch { /* déjà arrêté */ } }
    for (let i = 0; i < 20 && alive(pid); i++) await sleep(150);
    if (alive(pid)) try { process.kill(process.platform === 'win32' ? pid : -pid, 'SIGKILL'); } catch { /* déjà arrêté */ }
    rmSync(pidFile(app.id), { force: true });
    return { stopped: true };
  }
}

// ---------- Applications générées par Mia (outils create_app / update_app, après validation dans le chat) ----------
const HOST_FILE = fileURLToPath(import.meta.url);
const APP_FILE = /^(?!.*(^|\/)\.\.?(\/|$))[\w.\- ]+(\/[\w.\- ]+)*$/;
const FILE_MAX = 2 * 1024 * 1024;
const TEXT_EXT = /\.(html?|css|m?js|json|md|txt|svg|csv|xml|ya?ml)$/i;

/** Chemin d'un fichier de l'app : relatif, sans « .. », jamais app.json (écrit par Mia). */
function appFile(dir, path) {
  const p = String(path || '').trim().replace(/^\.\//, '');
  if (!APP_FILE.test(p) || p.length > 200 || p === 'app.json') throw new Error(`Chemin de fichier refusé : ${path}`);
  const full = resolve(dir, p);
  if (!full.startsWith(dir + sep)) throw new Error(`Chemin de fichier refusé : ${path}`);
  return full;
}

/** Port libre pour une nouvelle app : 4800-4999, ni pris par une autre app du dossier, ni occupé. */
async function freeAppPort(base) {
  const used = new Set();
  for (const d of readdirSync(base, { withFileTypes: true })) {
    try { used.add(new URL(JSON.parse(readFileSync(join(base, d.name, 'app.json'), 'utf8')).url).port); } catch { /* pas une app */ }
  }
  for (let port = 4800; port < 5000; port++) {
    if (!used.has(String(port)) && !(await answers(`http://localhost:${port}`, 300))) return port;
  }
  throw new Error('Aucun port libre entre 4800 et 4999.');
}

async function writeApp(base, req) {
  const id = String(req.id || '');
  if (!APP_ID.test(id)) throw new Error(`Nom d'app invalide : ${id} (lettres, chiffres, tirets)`);
  const dir = join(base, id);
  const files = Array.isArray(req.files) ? req.files : [];
  const remove = Array.isArray(req.remove) ? req.remove : [];
  if (files.length > 200) throw new Error('Trop de fichiers (200 au plus).');
  if (req.create && existsSync(dir)) throw new Error(`Une app « ${id} » existe déjà : la retoucher avec update_app, ou choisir un autre nom.`);
  if (!req.create && !existsSync(join(dir, 'app.json'))) throw new Error(`App « ${id} » introuvable.`);
  const targets = files.map((f) => {
    const content = String(f?.content ?? '');
    if (Buffer.byteLength(content) > FILE_MAX) throw new Error(`Fichier trop gros : ${f.path} (2 Mo au plus)`);
    return [appFile(dir, f.path), content];
  });
  const removed = remove.map((p) => appFile(dir, p));
  let meta = {};
  if (!req.create) { try { meta = JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')); } catch { meta = {}; } }
  const start = Array.isArray(req.start) ? req.start.filter((x) => typeof x === 'string' && x) : undefined;
  const port = req.create ? await freeAppPort(base) : null;
  const json = {
    name: String(req.name || meta.name || id).slice(0, 80),
    description: String(req.description ?? meta.description ?? '').slice(0, 300),
    // Commande donnée : serveur propre à l'app ; liste vide : servie par Mia ; omise : comme avant.
    ...((start ?? (Array.isArray(meta.start) ? meta.start : [])).length ? { start: start ?? meta.start } : { static: true }),
    url: meta.url || `http://localhost:${port}`,
    generated: true,
    // Provenance (catalogue partagé) : donnée à l'installation, gardée aux retouches ; null la retire.
    ...(req.source && typeof req.source === 'object' ? { source: req.source } : req.source !== null && meta.source ? { source: meta.source } : {}),
  };
  if (!existsSync(join(dir, 'index.html')) && json.static && !targets.some(([f]) => f === join(dir, 'index.html'))) {
    throw new Error('Une app sans serveur doit contenir un fichier index.html.');
  }
  // Serveur en marche lancé par Mia : arrêté, la prochaine ouverture repart des nouveaux fichiers.
  if (!req.create && appPid(id)) await stopApp({ id, url: json.url });
  mkdirSync(dir, { recursive: true });
  for (const [full, content] of targets) { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, content); }
  for (const full of removed) rmSync(full, { force: true });
  writeFileSync(join(dir, 'app.json'), `${JSON.stringify(json, null, 2)}\n`);
  const app = readApp(base, id);
  return { app: publicApp(app), written: targets.length, removed: removed.length };
}

/** Fichiers texte d'une app (pour la retoucher), sans node_modules ni fichiers cachés. */
function readAppFiles(app) {
  const out = [];
  const walk = (d, depth = 0) => {
    if (depth > 5 || out.length >= 100) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (TEXT_EXT.test(e.name) && statSync(full).size <= 300000) out.push({ path: relPath(app.dir, full), content: readFileSync(full, 'utf8') });
      else out.push({ path: relPath(app.dir, full), content: null });
    }
  };
  walk(app.dir);
  return { app: publicApp(app), files: out };
}

// ---------- Synchronisation des apps avec le dépôt GitHub (l'extension compare, l'hôte lit et écrit) ----------
// Chemins « <id>/<fichier> » ; empreinte git (sha1 de « blob <taille>\0<contenu> ») pour comparer sans tout lire.
// Fichiers cachés et node_modules ignorés ; au-delà de SYNC_MAX (un message de l'hôte fait 1 Mo au plus), non synchronisés.
const SYNC_MAX = 700_000;
const gitSha = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function syncPath(base, path) {
  const [id, ...rest] = String(path || '').split('/');
  const p = rest.join('/');
  if (!APP_ID.test(id) || !APP_FILE.test(p) || p.length > 200 || rest.some((x) => x.startsWith('.') || x === 'node_modules')) throw new Error(`Chemin refusé : ${path}`);
  const full = resolve(base, id, p);
  if (!full.startsWith(resolve(base, id) + sep)) throw new Error(`Chemin refusé : ${path}`);
  return full;
}

function syncFiles(base) {
  const files = [];
  const skipped = [];
  const walk = (dir, prefix, depth) => {
    if (depth > 6 || files.length >= 2000) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || !/^[\w.\- ]+$/.test(e.name)) continue;
      const full = join(dir, e.name);
      const path = `${prefix}/${e.name}`;
      if (e.isDirectory()) walk(full, path, depth + 1);
      else if (e.isFile()) {
        const size = statSync(full).size;
        if (size > SYNC_MAX) skipped.push(path); else files.push({ path, sha: gitSha(readFileSync(full)) });
      }
    }
  };
  for (const d of readdirSync(base, { withFileTypes: true })) {
    if (d.isDirectory() && APP_ID.test(d.name) && existsSync(join(base, d.name, 'app.json'))) walk(join(base, d.name), d.name, 0);
  }
  return { files, skipped };
}

/** Fichiers reçus du dépôt (base64) écrits, fichiers supprimés ailleurs retirés ; une app vidée disparaît. */
function putFiles(base, req) {
  const files = Array.isArray(req.files) ? req.files : [];
  const remove = Array.isArray(req.remove) ? req.remove : [];
  const targets = files.map((f) => [syncPath(base, f.path), Buffer.from(String(f.base64 || ''), 'base64')]);
  const removed = remove.map((p) => syncPath(base, p));
  for (const [full, buf] of targets) { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, buf); }
  for (const full of removed) {
    rmSync(full, { force: true });
    // Dossiers devenus vides, jusqu'à celui de l'app compris.
    for (let d = dirname(full); d.startsWith(resolve(base) + sep); d = dirname(d)) {
      try { if (readdirSync(d).length) break; rmSync(d, { recursive: true }); } catch { break; }
    }
  }
  return { written: targets.length, removed: removed.length };
}

// Serveur statique d'une app générée : fichiers du dossier seulement, sur 127.0.0.1, sans cache (retouches visibles).
const MIME = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', woff2: 'font/woff2' };
// Données de l'app : PUT / DELETE de fichiers JSON sous data/ (synchronisés avec le dépôt comme le reste du dossier).
// Acceptés seulement de l'app elle-même : adresse (Host) et origine (Origin) http://localhost:port ou 127.0.0.1:port,
// corps en application/json (une autre origine passerait par une pré-requête OPTIONS, refusée).
const DATA_MAX = 500_000; // sous la limite de synchronisation d'un fichier (SYNC_MAX)
const DATA_PATH = /^\/data\/(?:[\w\- ][\w.\- ]*\/){0,3}[\w\- ][\w.\- ]*\.json$/;
function appDataWrite(base, port, req, res, path) {
  const done = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const own = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!own.has(req.headers.host || '') || !own.has(String(req.headers.origin || '').replace(/^http:\/\//, ''))) return done(403, { error: "Écriture réservée à l'app elle-même." });
  if (!DATA_PATH.test(path)) return done(400, { error: 'Chemin attendu : data/<nom>.json.' });
  const full = resolve(base, `.${path}`);
  if (!full.startsWith(join(base, 'data') + sep)) return done(403, { error: 'Chemin refusé.' });
  if (req.method === 'DELETE') {
    try { rmSync(full, { force: true }); } catch (e) { return done(500, { error: e.message }); }
    return done(200, { ok: true });
  }
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return done(415, { error: 'Corps attendu en application/json.' });
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size <= DATA_MAX) chunks.push(c); });
  req.on('end', () => {
    if (size > DATA_MAX) return done(413, { error: `Fichier trop gros (plus de ${DATA_MAX / 1000} Ko).` });
    const text = Buffer.concat(chunks).toString('utf8');
    try { JSON.parse(text); } catch { return done(400, { error: 'JSON invalide.' }); }
    try {
      mkdirSync(dirname(full), { recursive: true });
      const tmp = join(dirname(full), `.${Date.now()}-${process.pid}.tmp`); // fichier caché : jamais synchronisé
      writeFileSync(tmp, text);
      renameSync(tmp, full);
    } catch (e) { return done(500, { error: e.message }); }
    done(200, { ok: true });
  });
}

// ---------- Cadre des pages générées (Firefox) ----------
// Firefox n'a pas de page « sandbox » d'extension : la page qui affiche le HTML généré (viewer/sandbox.html, envoyée
// par l'extension) est servie ici, sur 127.0.0.1, par un petit serveur détaché qui survit à l'hôte. Seuls les
// cadres d'une extension Firefox peuvent l'afficher (frame-ancestors) ; l'extension l'isole en plus (attribut sandbox).
const SANDBOX_PORT = 4790;
const SANDBOX_STATE = join(homedir(), '.mia', 'page-sandbox.html');
const sandboxUrl = `http://127.0.0.1:${SANDBOX_PORT}/`;
const isSandbox = (timeout = 800) => new Promise((done) => {
  const req = httpGet(sandboxUrl, { timeout }, (res) => { res.resume(); done(res.headers['x-mia'] === 'sandbox'); });
  req.on('timeout', () => { req.destroy(); done(false); });
  req.on('error', () => done(false));
});
async function pagesOp(req) {
  if (req.op !== 'sandbox') throw new Error(`Opération inconnue : ${req.op}`);
  const html = String(req.html || '');
  if (!html || html.length > 200000) throw new Error('Page du cadre absente ou trop grande.');
  mkdirSync(dirname(SANDBOX_STATE), { recursive: true });
  writeFileSync(SANDBOX_STATE, html); // relue à chaque requête : une nouvelle version de Mia la remplace
  if (await isSandbox()) return { url: sandboxUrl, started: false };
  if (await answers(sandboxUrl)) throw new Error(`Le port ${SANDBOX_PORT} est déjà pris par un autre programme.`);
  const child = spawn(process.execPath, [HOST_FILE, '--serve-sandbox', SANDBOX_STATE], { detached: true, windowsHide: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 40; i++) { await sleep(150); if (await isSandbox(400)) return { url: sandboxUrl, started: true }; }
  throw new Error(`Le cadre des pages ne répond pas sur ${sandboxUrl}.`);
}
function serveSandbox(file, port = SANDBOX_PORT) {
  createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let body;
    try { body = readFileSync(file); } catch { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-mia': 'sandbox',
      'content-security-policy': 'frame-ancestors moz-extension:' });
    res.end(req.method === 'HEAD' ? undefined : body);
  }).listen(port, '127.0.0.1');
}

function serveStatic(root, port) {
  const base = resolve(root);
  // Un site ouvert dans le navigateur peut faire pointer son propre nom vers 127.0.0.1 : seules les adresses de l'app répondent.
  const own = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  createServer((req, res) => {
    if (!own.has(req.headers.host || '')) { res.writeHead(403); res.end(); return; }
    if (req.method === 'PUT' || req.method === 'DELETE') {
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); res.end(); return; }
      appDataWrite(base, port, req, res, path);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); res.end(); return; }
    let full = resolve(base, `.${path}`);
    if (full !== base && !full.startsWith(base + sep)) { res.writeHead(403); res.end(); return; }
    try { if (statSync(full).isDirectory()) full = join(full, 'index.html'); } catch { /* introuvable : 404 plus bas */ }
    if (full.endsWith(`${sep}app.json`) || !existsSync(full)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); return; }
    const ext = full.split('.').pop().toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': /^text|json|svg/.test(type) ? `${type}; charset=utf-8` : type, 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : readFileSync(full));
  }).listen(port, '127.0.0.1');
}

/** Dossiers supplémentaires donnés à l'agent : chemins absolus (« ~ » accepté) de dossiers existants. */
function addDirs(list) {
  return (Array.isArray(list) ? list : []).map((d) => expandHome(String(d || '').trim())).filter((d) => {
    try { return isAbsolute(d) && statSync(d).isDirectory(); } catch { return false; }
  });
}
/**
 * Dépôt de Mia (auto-amélioration, mode développement) : le dossier donné, sinon celui d'où l'hôte est lancé
 * (native/ d'une copie du dépôt, cas de « sh native/install.sh »). Reconnu à son manifest.json « Mia » et à
 * lib/storage.js ; la copie installée par les outils de Mia (sans le code de l'extension) n'est pas un dépôt.
 */
function selfDirOp(req = {}) {
  const wanted = expandHome(String(req.dir || '').trim());
  const dir = wanted ? resolve(wanted) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  let manifest;
  try { manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); } catch { manifest = null; }
  if (manifest?.short_name !== 'Mia' || !existsSync(join(dir, 'lib', 'storage.js'))) {
    throw new Error(wanted ? `${dir} n'est pas une copie du dépôt de Mia (manifest.json et lib/ introuvables).`
      : "Dépôt de Mia introuvable : l'hôte natif n'est pas lancé depuis une copie du dépôt. Indiquez le dossier à la main.");
  }
  return { dir, version: manifest.version || '', git: existsSync(join(dir, '.git')) };
}

/**
 * Mise à jour de Mia depuis son dépôt. « check » : récupère la branche suivie (git fetch), sans toucher aux fichiers.
 * « apply » : avance rapide jusqu'à elle, sans crochets git. Jamais de fusion, d'abandon ni de mise de côté : avec des
 * modifications ou des commits locaux, rien n'est changé et la raison est rendue.
 * @returns {{ state: 'uptodate'|'ready'|'blocked', branch, to, notes: string[], commits: string[], message? }}
 *   to : version du dépôt ; notes : nouveautés du CHANGELOG absentes de la version qui tourne (`running`).
 */
async function selfUpdateOp(req = {}) {
  const { dir, git: isRepo } = selfDirOp({ dir: req.dir });
  if (!isRepo) throw new Error(`${dir} n'est pas une copie git : la mise à jour automatique n'est pas possible.`);
  const run = async (args, what) => { const r = await git(dir, args, { full: true, timeout: 60000 }); if (r.code !== 0) throw new Error(`${what} : ${r.out.trim().slice(-300) || 'raison inconnue'}`); return r.out.trim(); };
  const branch = await run(['rev-parse', '--abbrev-ref', 'HEAD'], 'Branche illisible');
  const remoteOf = await git(dir, ['config', `branch.${branch}.remote`]);
  const mergeOf = await git(dir, ['config', `branch.${branch}.merge`]);
  if (branch === 'HEAD' || remoteOf.code !== 0 || mergeOf.code !== 0 || remoteOf.out === '.') throw new Error(`La branche « ${branch} » de ${dir} ne suit aucune branche distante.`);
  const target = `refs/remotes/${remoteOf.out}/${mergeOf.out.replace(/^refs\/heads\//, '')}`;
  await run(['fetch', '-q', '--no-tags', remoteOf.out], 'Vérification impossible (git fetch)');
  const [ahead, behind] = (await run(['rev-list', '--left-right', '--count', `HEAD...${target}`], 'Comparaison impossible')).split(/\s+/).map(Number);
  const tip = behind ? target : 'HEAD';
  const show = async (ref, file) => { const r = await git(dir, ['show', `${ref}:${file}`], { full: true }); return r.code === 0 ? r.out : ''; };
  const to = readJsonText(await show(tip, 'manifest.json'))?.version || '';
  // Commit de la version qui tourne : juste avant celui qui en a changé le numéro.
  const version = /^[\d.]{1,20}$/.test(req.running || '') ? req.running : '';
  let base = '';
  if (version && to !== version) {
    const [last] = (await git(dir, ['log', '--format=%H', '-S', `"version": "${version}"`, tip, '--', 'manifest.json'], { full: true })).out.trim().split('\n');
    if (/^[0-9a-f]{40}$/.test(last || '')) base = `${last}^`;
  }
  const bullets = (md) => md.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim());
  // Nouveautés : seulement les sections à partir de la version qui tourne (« Prochaine version » comprise). Une
  // section plus ancienne réécrite (historique regroupé, par exemple) n'est pas une nouveauté à tester.
  const key = (v) => v.split('.').slice(0, 3).reduce((n, x) => n * 1000 + (Number(x) || 0), 0);
  const recent = (md) => md.split(/^## /m).filter((block, i) => {
    const last = (block.split('\n')[0].split(' — ')[0].match(/\d+(\.\d+)+/g) || []).at(-1);
    return i === 0 || !last || key(last) >= key(version);
  }).join('## ');
  const old = base ? new Set(bullets(await show(base, 'CHANGELOG.md'))) : null;
  const notes = old ? bullets(recent(await show(tip, 'CHANGELOG.md'))).filter((n) => !old.has(n)).slice(0, 60) : [];
  const commits = base ? (await git(dir, ['log', '-100', '--no-merges', '--format=%s', `${base}..${tip}`], { full: true })).out.trim().split('\n').filter(Boolean) : [];
  const out = { branch, to, notes, commits };
  if (behind) {
    const dirty = (await run(['status', '--porcelain', '--untracked-files=no'], 'État du dossier illisible')).split('\n').filter(Boolean).length;
    const why = ahead ? `${ahead} commit${ahead > 1 ? 's' : ''} pas encore poussé${ahead > 1 ? 's' : ''}` : dirty ? `${dirty} fichier${dirty > 1 ? 's' : ''} modifié${dirty > 1 ? 's' : ''}` : '';
    if (why) return { ...out, state: 'blocked', message: `${behind} commit${behind > 1 ? 's' : ''} à récupérer, mais ${dir} contient ${why} sur « ${branch} ». Mia n'y touche pas : enregistrez-les ou retirez-les, la mise à jour suivra.` };
    if (req.op === 'apply') await run(['-c', 'core.hooksPath=/dev/null', 'merge', '-q', '--ff-only', target], 'Mise à jour impossible (git merge)');
  }
  return { ...out, state: to && to !== version ? 'ready' : 'uptodate' };
}

/**
 * Icône d'onglet pour un site qui interdit les images intégrées : écrite dans icons/onglets/ du dossier de l'extension
 * (Chrome la sert malgré la politique du site). Nom = empreinte du contenu ; les ICONS_KEPT plus récentes sont gardées,
 * une icône retirée est réécrite au besoin.
 */
const ICONS_KEPT = 300;
function tabIconOp(req = {}) {
  const svg = String(req.svg || '');
  if (svg.length > 20_000 || !/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^<>]*>/.test(svg) || !svg.endsWith('</svg>')
    || /<(?!\/?(svg|linearGradient|stop|g|rect|path|circle|ellipse|line|polyline|polygon)[\s/>])|[\s/"']on\w+\s*=|href|&/i.test(svg)) throw new Error('Icône refusée.');
  const dir = join(selfDirOp({ dir: req.dir }).dir, 'icons', 'onglets');
  const name = `${createHash('sha256').update(svg).digest('hex')}.svg`;
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.${process.pid}.tmp`);
  writeFileSync(tmp, svg);
  renameSync(tmp, join(dir, name));
  const files = readdirSync(dir).filter((f) => /^[0-9a-f]{64}\.svg$/.test(f) && f !== name);
  if (files.length >= ICONS_KEPT) {
    const byAge = files.map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const { f } of byAge.slice(ICONS_KEPT - 1)) rmSync(join(dir, f), { force: true });
  }
  return { name };
}

/**
 * État de l'hôte pour la page « État de Mia » : ce qui est installé sur ce poste, sans rien lancer ni nommer de dossier.
 * Un hôte d'avant cette opération ne répond pas : la page le signale comme « à mettre à jour ».
 */
function diagOp() {
  let version = '';
  try { version = selfDirOp().version; } catch { /* copie installée sans le code de l'extension */ }
  return {
    node: process.version, platform: process.platform, arch: process.arch, version,
    python: !!pythonPath && (!isAbsolute(pythonPath) || existsSync(pythonPath)), worker: existsSync(workerPath), speaker: existsSync(speakPath),
    claude: !!(claudeAcpPath || claudePath),
  };
}

// ---------- Terminal ----------
// Commande tapée par l'utilisateur dans le chat de Mia (jamais par le modèle) : lancée par son shell, avec
// l'environnement de son terminal. La sortie part au fil de l'eau ; ses réponses aux questions de la commande arrivent
// par termInput (une ligne à la fois, pas de vrai terminal) ; l'arrêt tue tout le groupe.
const terms = new Map(); // id -> processus
const TERM_MAX = 2 * 1024 * 1024; // au-delà, la sortie n'est plus transmise (la commande continue)

function termStop(id) {
  const child = terms.get(id);
  if (!child?.pid) return;
  if (process.platform === 'win32') { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill()); return; }
  // Le shell d'abord, puis son groupe : tué après son enfant, il lancerait la commande suivante de la ligne.
  const kill = (sig) => { try { child.kill(sig); } catch { /* déjà terminé */ } try { process.kill(-child.pid, sig); } catch { /* groupe déjà terminé */ } };
  kill('SIGTERM');
  setTimeout(() => { if (terms.get(id) === child) kill('SIGKILL'); }, 2000).unref();
}

/** Script askpass de sudo (platform.mjs), écrit dans ~/.mia et réservé à l'utilisateur ; '' s'il n'y en a pas. */
function askpassPath() {
  const script = askpassScript();
  if (!script) return '';
  const file = join(homedir(), '.mia', 'askpass.sh');
  try {
    let current = '';
    try { current = readFileSync(file, 'utf8'); } catch { /* pas encore écrit */ }
    if (current !== script) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, script, { mode: 0o700 }); }
    chmodSync(file, 0o700);
    return file;
  } catch { return ''; }
}

/** Réponse de l'utilisateur à une commande en cours : une ligne, ou la fin de saisie (`end`). */
function termInput({ id, text, end } = {}) {
  const stdin = terms.get(id)?.stdin;
  if (!stdin?.writable) return;
  if (end) stdin.end();
  else if (typeof text === 'string') stdin.write(`${text}${process.platform === 'win32' ? '\r\n' : '\n'}`);
}

function termRun({ id, command, cwd: wanted } = {}) {
  const fail = (error) => send({ termResult: { ok: false, id, error } });
  if (typeof command !== 'string' || !command.trim()) return fail('Commande vide.');
  if (terms.has(id)) return fail('Commande déjà en cours.');
  let dir = homedir();
  const asked = wanted ? expandHome(String(wanted)) : '';
  try { if (asked && isAbsolute(asked) && statSync(asked).isDirectory()) dir = asked; } catch { /* dossier disparu : dossier personnel */ }
  const base = withPath(process.env).env;
  const env = { ...base, ...loginShellEnv(), TERM: 'dumb', PAGER: 'cat', GIT_PAGER: 'cat', NO_COLOR: '1' };
  // sudo sans terminal : la fenêtre de mot de passe du système en repli (un askpass déjà réglé par l'utilisateur est gardé).
  if (!env.SUDO_ASKPASS) Object.assign(env, askpassEnv(env, { file: askpassPath(), command }));
  const spec = termSpec(command, { env });
  const input = termTakesInput(command);
  let child;
  try {
    child = spawn(spec.command, spec.args, { cwd: dir, env, shell: spec.shell, detached: process.platform !== 'win32', windowsHide: true, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe', spec.tracksDir ? 'pipe' : 'ignore'] });
  } catch (e) { return fail(e.message); }
  child.stdin?.on('error', () => { /* la commande a fermé son entrée ou s'est terminée */ });
  terms.set(id, child);
  send({ termStarted: { id, cwd: dir, home: homedir(), input } });
  let sent = 0; let after = '';
  const forward = (stream) => {
    const dec = new StringDecoder('utf8');
    stream.on('data', (d) => {
      if (sent >= TERM_MAX) return;
      sent += d.length;
      send({ termOut: { id, text: dec.write(d) } });
      if (sent >= TERM_MAX) send({ termOut: { id, text: '\n[Sortie trop longue : la suite n’est plus affichée.]\n' } });
    });
  };
  forward(child.stdout); forward(child.stderr);
  child.stdio[3]?.on('data', (d) => { after += d; });
  let done = false;
  const finish = (r) => { if (done) return; done = true; terms.delete(id); send({ termResult: { id, ...r } }); };
  child.on('error', (e) => finish({ ok: false, error: e.message }));
  child.on('close', (code, signal) => {
    let next = after.trim().split('\n').pop() || dir;
    try { if (!statSync(next).isDirectory()) next = dir; } catch { next = dir; }
    finish({ ok: true, code, signal: signal || '', cwd: next });
  });
}

function onExtensionMessage(msg) {
  if (msg.speak) { if (startSpeaker()) speaker.stdin.write(`${JSON.stringify(msg.speak)}\n`); return; }
  if (msg.start) startAgent(msg.start);
  else if (msg.transcribeStart) startTranscriber(msg.transcribeStart);
  else if (msg.transcribe && worker?.stdin.writable) worker.stdin.write(`${JSON.stringify(msg.transcribe)}\n`);
  else if (msg.tools) tools = msg.tools;
  else if (msg.mcpWait) waits.get(msg.mcpWait.id)?.(!!msg.mcpWait.on);
  else if (msg.term) termRun(msg.term);
  else if (msg.termInput) termInput(msg.termInput);
  else if (msg.termStop) termStop(msg.termStop.id);
  else if (msg.listSessions) send({ localSessions: engine === 'copilot' ? listLocalSessions() : [] });
  else if (msg.sessionForget) {
    try { send({ sessionForgetResult: { ok: true, ...forgetSession(msg.sessionForget) } }); } catch (e) { send({ sessionForgetResult: { ok: false, error: e.message } }); }
  }
  else if (msg.catalog) {
    catalogOp(msg.catalog).then((r) => send({ catalogResult: { ok: true, ...r } }), (e) => send({ catalogResult: { ok: false, error: e.message } }));
  }
  else if (msg.apps) {
    appsOp(msg.apps).then((r) => send({ appsResult: { ok: true, ...r } }), (e) => send({ appsResult: { ok: false, error: e.message } }));
  }
  else if (msg.pages) {
    pagesOp(msg.pages).then((r) => send({ pagesResult: { ok: true, ...r } }), (e) => send({ pagesResult: { ok: false, error: e.message } }));
  }
  else if (msg.selfDir) {
    try { send({ selfDirResult: { ok: true, ...selfDirOp(msg.selfDir) } }); } catch (e) { send({ selfDirResult: { ok: false, error: e.message } }); }
  }
  else if (msg.selfUpdate) {
    selfUpdateOp(msg.selfUpdate).then((r) => send({ selfUpdateResult: { ok: true, ...r } }), (e) => send({ selfUpdateResult: { ok: false, error: e.message } }));
  }
  else if (msg.tabIcon) {
    try { send({ tabIconResult: { ok: true, ...tabIconOp(msg.tabIcon) } }); } catch (e) { send({ tabIconResult: { ok: false, error: e.message } }); }
  }
  else if (msg.signal) {
    signalOp(msg.signal, send).then((r) => send({ signalResult: { ok: true, ...r } }), (e) => send({ signalResult: { ok: false, error: e.message } }));
  }
  else if (msg.code) {
    send({ codeStarted: true }); // avant toute lecture : l'extension sait que cet hôte connaît la fonction
    // Au plus un message toutes les 400 ms ; le dernier arrive toujours (c'est lui qui reste affiché pendant une étape longue).
    let told = ''; let timer = null;
    const progress = (text) => { told = text.slice(0, 200); timer ||= setTimeout(() => { timer = null; send({ codeProgress: told }); }, 400); };
    // Lignes d'un journal suivi en direct : par paquets, les plus anciennes sautées si l'application écrit trop vite.
    let rows = []; let flush = null; let lost = 0;
    const out = () => { clearTimeout(flush); flush = null; if (!rows.length) return; send({ codeLog: { rows, ...(lost ? { lost } : {}) } }); rows = []; lost = 0; };
    const emit = (row) => { if (row.reset) rows = []; rows.push(row.text ? { ...row, text: row.text.slice(0, 800) } : row); if (rows.length > 800) { lost += rows.length - 800; rows = rows.slice(-800); } flush ||= setTimeout(out, 200); };
    emit.data = (base64) => send({ codeData: base64 }); // fichier rendu par morceaux (aperçu d'une capture)
    const over = (r) => { out(); clearTimeout(timer); send({ codeResult: r }); };
    Promise.resolve().then(() => captureOp(msg.code, loginShellEnv, progress, emit) ?? xcodeOp(msg.code, loginShellEnv, progress, emit) ?? gradleOp(msg.code, loginShellEnv, progress, emit) ?? commitOp(msg.code, loginShellEnv, progress) ?? codeOp(msg.code, loginShellEnv)).then((r) => over({ ok: true, ...r }), (e) => over({ ok: false, error: e.message }));
  }
  else if (msg.codeStop) stopCode();
  else if (msg.codeFinish) finishCapture();
  else if (msg.diag) {
    try { send({ diagResult: { ok: true, ...diagOp() } }); } catch (e) { send({ diagResult: { ok: false, error: e.message } }); }
  }
  else if (msg.envCheck) {
    try { send({ envCheckResult: { ok: true, present: envPresent(msg.envCheck.names) } }); } catch (e) { send({ envCheckResult: { ok: false, error: e.message } }); }
  }
  else if (msg.claudeMcp) {
    claudeMcpList(msg.claudeMcp).then((r) => send({ claudeMcpResult: { ok: true, ...r } }), (e) => send({ claudeMcpResult: { ok: false, error: e.message } }));
  }
  else if (msg.acp && agent?.stdin.writable) agent.stdin.write(`${JSON.stringify(msg.acp)}\n`);
  else if (msg.mcpResult) {
    pendingCalls.get(msg.mcpResult.id)?.(msg.mcpResult);
    pendingCalls.delete(msg.mcpResult.id);
  }
}

if (STATIC_DIR) serveStatic(STATIC_DIR, Number(arg('--port')) || 4800);
if (SANDBOX_FILE) serveSandbox(SANDBOX_FILE, Number(arg('--port')) || SANDBOX_PORT);
