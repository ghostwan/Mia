// Signal (expérimental) : l'hôte natif pilote signal-cli (https://github.com/AsamK/signal-cli), installé par
// l'utilisateur et associé à son compte comme appareil lié (QR code). Signal n'a pas de client web.
//
// signal-cli ne garde pas les messages : chaque relève (« receive ») les retire du serveur pour cet appareil. Ils
// sont donc ajoutés à un journal local, ~/.mia/signal/messages.jsonl (droits 600), propre à cet ordinateur : chaque
// ordinateur associé reçoit sa propre copie de Signal, rien n'est synchronisé ni envoyé ailleurs qu'au modèle
// quand il lit une conversation. Aucun accusé de lecture n'est envoyé.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, chmodSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { withPath, findExe, launchSpec } from './platform.mjs';
import { qrMatrix } from './remote/qr.mjs';

const DIR = join(homedir(), '.mia', 'signal');
const LOG = join(DIR, 'messages.jsonl');
const KEEP = 5000; // messages gardés
const KEEP_DAYS = 90;
const TEXT_MAX = 4000; // caractères gardés par message
const INSTALL = "signal-cli n'est pas installé sur cet ordinateur (macOS : « brew install signal-cli » ; autres systèmes : github.com/AsamK/signal-cli). Réglages → Fonctions & services → Signal.";
const UNLINKED = "Signal n'est pas associé sur cet ordinateur : Réglages → Fonctions & services → Signal → « Associer à mon téléphone ».";
const CONV_ID = /^(g:[A-Za-z0-9+/=_-]{8,120}|u:(\+\d{6,15}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))$/;

function exe() {
  const { env, dirs } = withPath();
  const command = process.env.MIA_SIGNAL_CLI || findExe('signal-cli', dirs);
  if (!command) throw new Error(INSTALL);
  return { command, env, dirs };
}

/**
 * Lance signal-cli. `input` : texte donné sur l'entrée standard ; `onLine` : appelée à chaque ligne de sortie.
 * @returns {Promise<{ code: number, out: string, err: string }>}
 */
function cli(args, { input, onLine, timeout = 60000, hold } = {}) {
  const { command, env, dirs } = exe();
  const spec = launchSpec(command, args, { dirs, env });
  return new Promise((resolve) => {
    const p = spawn(spec.command, spec.args, { windowsHide: true, shell: spec.shell, env, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'], timeout });
    hold?.(p);
    let out = ''; let err = ''; let rest = '';
    p.stdout.setEncoding('utf8').on('data', (d) => {
      out += d;
      if (!onLine) return;
      const lines = (rest + d).split('\n'); rest = lines.pop();
      for (const l of lines) if (l.trim()) onLine(l.trim());
    });
    p.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    p.on('error', (e) => resolve({ code: -1, out, err: e.message }));
    p.on('close', (code) => { if (onLine && rest.trim()) onLine(rest.trim()); resolve({ code: code ?? -1, out, err }); });
    if (input != null) p.stdin.end(input);
  });
}

/** Dernière ligne utile de la sortie d'erreur de signal-cli (sans les avertissements de Java ni les traces). */
const reason = (r) => (r.err || r.out).split('\n').map((l) => l.trim()).filter((l) => l && !/^(WARN|INFO|Picked up|\tat |at )/.test(l)).pop()?.slice(0, 300) || `code ${r.code}`;

const jsonOf = (text) => { for (const l of String(text).split('\n').reverse()) { try { return JSON.parse(l); } catch { /* ligne de journal */ } } return null; };

async function accounts() {
  const r = await cli(['-o', 'json', 'listAccounts'], { timeout: 30000 });
  if (r.code !== 0) throw new Error(`signal-cli : ${reason(r)}`);
  return (jsonOf(r.out) || []).map((a) => a.number || a.uuid || a.aci).filter(Boolean);
}
async function account() {
  const [first] = await accounts();
  if (!first) throw new Error(UNLINKED);
  return first;
}

// ---------- Journal local ----------
function readLog() {
  let text = '';
  try { text = readFileSync(LOG, 'utf8'); } catch { return []; }
  const out = [];
  for (const l of text.split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch { /* ligne abîmée */ } }
  return out;
}
function writeLog(list, append = false) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const text = list.map((m) => `${JSON.stringify(m)}\n`).join('');
  if (append) appendFileSync(LOG, text, { mode: 0o600 }); else writeFileSync(LOG, text, { mode: 0o600 });
  try { chmodSync(LOG, 0o600); } catch { /* Windows */ }
}

/** Message du journal tiré d'une ligne JSON de « receive » ; null pour ce qui n'est pas un texte (accusés, saisie…). */
export function toMessage(line) {
  const e = line?.envelope;
  if (!e) return null;
  const sent = e.syncMessage?.sentMessage;
  const data = sent || e.dataMessage;
  const text = String(data?.message || '').trim();
  if (!data || !text) return null;
  const group = data.groupInfo?.groupId || '';
  const peer = sent ? (sent.destinationUuid || sent.destinationNumber || sent.destination) : (e.sourceUuid || e.sourceNumber || e.source);
  if (!group && !peer) return null;
  return {
    t: Number(data.timestamp || e.timestamp) || Date.now(),
    conv: group ? `g:${group}` : `u:${peer}`,
    ...(group && data.groupInfo.groupName ? { title: String(data.groupInfo.groupName).slice(0, 120) } : {}),
    ...(sent ? { me: true } : { from: String(e.sourceName || e.sourceNumber || e.source || '').slice(0, 120) }),
    text: text.slice(0, TEXT_MAX),
  };
}

/** Relève les nouveaux messages (ils quittent le serveur pour cet appareil) et les ajoute au journal. */
async function receive(acc, seconds = 3) {
  const fresh = [];
  const r = await cli(['-a', acc, '-o', 'json', 'receive', '-t', String(seconds), '--ignore-attachments', '--ignore-stories', '--ignore-avatars', '--ignore-stickers'], {
    timeout: 120000,
    onLine: (l) => { try { const m = toMessage(JSON.parse(l)); if (m) fresh.push(m); } catch { /* ligne de journal */ } },
  });
  if (fresh.length) {
    const known = new Set(readLog().map((m) => `${m.t}|${m.conv}`));
    const added = fresh.filter((m) => !known.has(`${m.t}|${m.conv}`));
    writeLog(added, true);
    let size = 0; try { size = statSync(LOG).size; } catch { /* pas encore de journal */ }
    if (size > 4_000_000) trim();
  }
  if (r.code !== 0 && !fresh.length) throw new Error(`Signal : relève impossible (${reason(r)}).`);
  return fresh.length;
}
function trim() {
  const since = Date.now() - KEEP_DAYS * 86400000;
  writeLog(readLog().filter((m) => m.t >= since).sort((a, b) => a.t - b.t).slice(-KEEP));
}

// ---------- Contacts et groupes (noms) ----------
const full = (x) => [x?.givenName, x?.familyName].filter(Boolean).join(' ');
const contactName = (c) => c.name || full(c) || full(c.profile) || c.profileName || c.username || c.number || '';
async function directory(acc) {
  const [c, g] = await Promise.all([
    cli(['-a', acc, '-o', 'json', 'listContacts'], { timeout: 30000 }),
    cli(['-a', acc, '-o', 'json', 'listGroups'], { timeout: 30000 }),
  ]);
  const names = new Map();
  for (const x of jsonOf(c.out) || []) {
    const name = contactName(x);
    for (const key of [x.uuid, x.number]) if (key && name) names.set(`u:${key}`, name);
  }
  const people = (jsonOf(c.out) || []).filter((x) => (x.uuid || x.number) && contactName(x) && !x.isBlocked).map((x) => ({ id: `u:${x.uuid || x.number}`, name: contactName(x) }));
  const groups = (jsonOf(g.out) || []).filter((x) => x.id && x.isMember !== false).map((x) => ({ id: `g:${x.id}`, name: x.name || 'Groupe sans nom', group: true }));
  for (const x of groups) names.set(x.id, x.name);
  return { names, people, groups };
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Conversations du journal, la plus récente d'abord. */
export function conversations(log, names = new Map()) {
  const by = new Map();
  for (const m of log) {
    let c = by.get(m.conv);
    if (!c) by.set(m.conv, c = { id: m.conv, name: '', group: m.conv.startsWith('g:'), count: 0 });
    c.count++;
    if (m.title) c.name = m.title; else if (!c.group && m.from) c.name = m.from;
    if (!c.last || m.t >= c.last.t) c.last = { t: m.t, me: !!m.me, from: m.from || '', text: m.text };
  }
  return [...by.values()].map((c) => ({ ...c, name: names.get(c.id) || c.name || c.id.slice(2) })).sort((a, b) => b.last.t - a.last.t);
}

// ---------- Opérations ----------
let linking = null; // association en cours (un seul QR code à la fois)

/**
 * @param {object} req  { op: 'status' | 'link' | 'conversations' | 'read' | 'resolve' | 'send', … }
 * @param {(m: object) => void} emit  message intermédiaire vers l'extension (QR code de l'association)
 */
export async function signalOp(req = {}, emit = () => {}) {
  if (req.op === 'status') {
    let cmd;
    try { cmd = exe().command; } catch { return { installed: false }; }
    const v = await cli(['--version'], { timeout: 20000 });
    if (v.code !== 0) return { installed: false, problem: reason(v) };
    const list = await accounts().catch(() => []);
    return { installed: true, path: cmd, version: (/(\d+(?:\.\d+)+)/.exec(v.out) || [])[1] || '', account: list[0] || '', messages: list.length ? readLog().length : 0 };
  }
  if (req.op === 'link') {
    linking?.kill();
    let uri = '';
    const r = await cli(['link', '-n', String(req.name || 'Mia').slice(0, 40)], {
      timeout: 5 * 60000,
      hold: (p) => { linking = p; },
      onLine: (l) => {
        const m = /(sgnl:\/\/linkdevice\?\S+|tsdevice:\/?\?\S+)/.exec(l);
        if (!m || uri) return;
        uri = m[1];
        emit({ signalLink: { qr: qrMatrix(uri).map((row) => row.map((d) => (d ? 1 : 0)).join('')) } });
      },
    });
    linking = null;
    if (r.code !== 0) throw new Error(uri ? `Association non terminée (${reason(r)}). Le QR code n'est valable que quelques minutes : recommencez.` : `Association impossible (${reason(r)}).`);
    const acc = await account();
    await receive(acc, 5).catch(() => 0); // première relève : contacts et groupes arrivent du téléphone
    return { account: acc };
  }
  const acc = await account();
  if (req.op === 'conversations') {
    let warning = '';
    const added = req.fresh === false ? 0 : await receive(acc).catch((e) => { warning = e.message; return 0; });
    const dir = await directory(acc).catch(() => ({ names: new Map(), people: [], groups: [] }));
    const since = Date.now() - Math.min(Number(req.days) || 14, KEEP_DAYS) * 86400000;
    const list = conversations(readLog(), dir.names).filter((c) => c.last.t >= since).slice(0, 40);
    const q = norm(req.query).trim();
    const found = q ? [...dir.people, ...dir.groups].filter((x) => norm(x.name).includes(q)).slice(0, 15) : null;
    return { added, warning, conversations: list, found };
  }
  if (req.op === 'read' || req.op === 'resolve' || req.op === 'send') {
    const id = String(req.id || '');
    if (!CONV_ID.test(id)) throw new Error('Conversation inconnue : donne un identifiant renvoyé par signal_conversations (« u:… » ou « g:… »).');
    const dir = await directory(acc).catch(() => ({ names: new Map(), people: [], groups: [] }));
    const log = readLog();
    const known = conversations(log, dir.names).find((c) => c.id === id);
    const name = known?.name || dir.names.get(id) || '';
    if (req.op === 'resolve') return { id, name, group: id.startsWith('g:'), known: !!name };
    if (req.op === 'read') {
      if (req.fresh !== false) await receive(acc).catch(() => 0);
      const list = readLog().filter((m) => m.conv === id).sort((a, b) => a.t - b.t).slice(-Math.min(Number(req.limit) || 40, 200));
      return { id, name: name || id.slice(2), messages: list.map((m) => ({ t: m.t, me: !!m.me, from: m.from || '', text: m.text })) };
    }
    const text = String(req.text || '').trim();
    if (!text) throw new Error('Message vide.');
    if (id.startsWith('g:') && !name) throw new Error('Groupe inconnu de Signal sur cet ordinateur.');
    const r = await cli(['-a', acc, 'send', '--message-from-stdin', ...(id.startsWith('g:') ? ['-g', id.slice(2)] : [id.slice(2)])], { input: text, timeout: 90000 });
    if (r.code !== 0) throw new Error(`Signal n'a pas envoyé le message (${reason(r)}).`);
    writeLog([{ t: Number((/\d{10,}/.exec(r.out) || [])[0]) || Date.now(), conv: id, ...(id.startsWith('g:') && name ? { title: name } : {}), me: true, text: text.slice(0, TEXT_MAX) }], true);
    return { id, name: name || id.slice(2) };
  }
  throw new Error(`Opération Signal inconnue : ${req.op}`);
}

/** Arrête une association en cours (port fermé par l'extension). */
export function stopSignal() { linking?.kill(); linking = null; }
