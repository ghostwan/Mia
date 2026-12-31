// Client ACP (Agent Client Protocol) pour un agent local — la CLI GitHub Copilot ou Claude Code —,
// via l'hôte natif de Mia. C'est l'agent qui mène la boucle ; Mia lui fournit ses outils (serveur MCP
// de l'hôte) et garde la main sur les validations.

import { parseClaudeUsage } from './usage.js';
import { recordUsage, messageParts } from './tokenlog.js';
import { defaultModel, cliConnector } from './storage.js';

/**
 * Usage d'un tour ACP ramené à la convention de Mia : « entrée » = tout ce que le modèle a lu, cache compris.
 * Claude Code suit l'API d'Anthropic, où inputTokens exclut les lectures et écritures de cache (totalTokens les
 * additionne) : ils sont alors ajoutés à l'entrée. Un agent dont l'entrée les inclut déjà est laissé tel quel.
 */
export function acpUsage({ input, output, cached = 0, written = 0, thought = 0, total }) {
  const apart = cached + written > 0 && (total != null ? Math.abs(total - (input + output + cached + written)) <= thought : cached + written > input);
  return { input: apart ? input + cached + written : input, output, ...(cached ? { cached } : {}), ...(written ? { written } : {}), ...(thought ? { thought } : {}) };
}

const HOST = 'com.mia.host';

/**
 * Demande d'accord pour un outil de lecture d'un connecteur MCP ? La CLI annonce l'appel (session/update
 * « tool_call ») avec kind « read » (annotation readOnlyHint du serveur), puis demande l'accord avec kind
 * « other » sans fichier visé. Une lecture de fichier de la CLI garde kind « read » et des « locations » :
 * elle reste soumise à l'utilisateur.
 */
export const mcpReadOnly = (call, announced) => announced?.kind === 'read' && call?.kind !== 'read'
  && !call?.locations?.length && !announced.locations?.length;

/**
 * « Autoriser pour cette conversation » : clé stable de la confiance accordée et libellé de sa pastille, selon le
 * type de demande. Sans elle, une demande liée à une commande (accès à des chemins hors du dossier de travail,
 * porté par l'appel shell qui l'a causé) avait une clé différente à chaque commande : la confiance ne servait
 * jamais et chaque nouvelle autorisation ajoutait une pastille. Les types suivent ceux de la CLI Copilot :
 * commandes (par identifiant, comme son « approve-for-session »), chemins hors du dossier, écriture, accès web
 * (par site) ; le reste (outil MCP) par le nom annoncé « serveur-outil ».
 */
export function cliTrust(call = {}) {
  const input = call.rawInput || {};
  const title = call.title || '';
  if (/outside trusted director/i.test(title)) return { key: 'cli:paths', label: 'Fichiers hors du dossier de travail' };
  if (call.kind === 'execute' && Array.isArray(input.commands) && input.commands.length) {
    const cmds = [...new Set(input.commands.map(String))].sort();
    return { key: `cli:shell:${cmds.join(' ')}`, label: `Commandes ${cmds.join(', ')}` };
  }
  if (call.kind === 'edit') return { key: 'cli:write', label: 'Modifier des fichiers' };
  if (call.kind === 'fetch' && input.url) {
    let host = ''; try { host = new URL(input.url).hostname; } catch { /* adresse illisible */ }
    if (host) return { key: `cli:url:${host}`, label: `Accès web : ${host}` };
  }
  const name = call.toolName || title || call.kind || 'action';
  return { key: `cli:${name}`, label: title || call.toolName || 'action' };
}

/**
 * Aperçu lisible d'une demande d'autorisation : le plus long texte des arguments (contenu d'une page à publier…),
 * affiché en entier, et le reste des arguments en JSON.
 */
export function permissionPreview(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') return { text: '', rest: rawInput ?? null };
  const [key, text] = Object.entries(rawInput).filter(([, v]) => typeof v === 'string' && v.length >= 200)
    .sort((a, b) => b[1].length - a[1].length)[0] || [];
  if (!key) return { text: '', rest: rawInput };
  const { [key]: _, ...rest } = rawInput;
  return { key, text, rest };
}

/** Nom affiché de l'agent local choisi dans les réglages. */
export const cliName = (settings) => (settings?.copilotCli?.engine === 'claude' ? 'Claude Code' : 'Copilot CLI');

/** Options de lancement de l'agent local, depuis les réglages. */
export const cliOptions = (settings, model) => ({
  engine: settings.copilotCli?.engine === 'claude' ? 'claude' : 'copilot',
  model: model ?? defaultModel({ ...settings, provider: 'copilot-cli' }),
  allowAll: !!settings.copilotCli?.allowAll,
  shellWrite: !!settings.copilotCli?.shellWrite,
  longContext: !!settings.copilotCli?.longContext,
  workdir: settings.copilotCli?.workdir || '',
  mcpOff: mcpOffNames(settings),
  // Work IQ coupé, absent ou non connecté : les consignes de session n'en parlent pas (cf. sessionPreamble).
  workiq: cliConnector({ ...settings, provider: 'copilot-cli' }, 'workiq'),
});

/** Serveurs MCP désactivés pour Mia (réglages) : noms à passer à la CLI. */
export function mcpOffNames(settings) {
  const off = (settings.copilotCli?.mcpOff || []).map((s) => s?.name || '').filter(Boolean);
  // Option « Désactiver Work IQ » : tout serveur vu dans la CLI dont le nom ou l'intitulé est Work IQ (plugin ou connecteur GitHub).
  // Outlook et Teams non utilisés : Work IQ n'a pas à démarrer non plus.
  if (settings.copilotCli?.workiqOff || !settings.services?.m365?.enabled) for (const s of settings.mcpSeen || []) if (/work[\s_-]*iq/i.test(`${s.name} ${s.label}`)) off.push(s.name);
  return [...new Set(off)];
}

/**
 * Modèles annoncés à l'ouverture d'une session : « models » (CLI Copilot) ou option de configuration
 * de catégorie « model » (Claude Code), ramenés au même format.
 */
export function sessionModels(result) {
  if (result?.models?.availableModels?.length) return result.models.availableModels;
  const opt = (result?.configOptions || []).find((o) => o.category === 'model' && Array.isArray(o.options));
  return (opt?.options || []).filter((o) => o.value && o.value !== 'default').map((o) => ({ modelId: o.value, name: o.name || o.value }));
}

/**
 * Modèles de chaque agent (CLI Copilot, Claude Code), mémorisés sur l'ordinateur (clé locale « cliModels »,
 * { copilot: [...], claude: [...] }) : le sélecteur de modèle les propose avant la première question.
 */
/**
 * Avertissements que la CLI écrit en tête de sa réponse (« Warning: … », collés à la suite du texte) : retirés
 * du texte pour être montrés à part. Un avertissement encore incomplet (flux en cours) masque tout le texte.
 * @returns {{ warnings: string[], text: string, pending: boolean }}
 */
/** Avertissement de la CLI : connecteurs GitHub (Work IQ, Notion…) pas chargés à temps au démarrage du processus. */
export const CONNECTORS_LATE = /Connected Connectors could not be loaded/i;

export function splitCliWarnings(raw = '') {
  const warnings = [];
  let text = raw;
  for (;;) {
    const lead = text.replace(/^\s+/, '');
    if (!/^Warning:/i.test(lead)) break;
    const m = /^(Warning:[\s\S]*?)(?:\.(?=\s|$|[A-ZÀ-ÖØ-Þ])|\n)/i.exec(lead);
    if (!m) return { warnings, text: '', pending: true };
    warnings.push(`${m[1].trim()}.`.replace(/\.\.$/, '.'));
    text = lead.slice(m[0].length);
  }
  return { warnings, text: warnings.length ? text.replace(/^\s+/, '') : text, pending: false };
}

/**
 * Commandes shell que la CLI Copilot a passées en arrière-plan : elle ne termine son tour (« session/prompt ») qu'une
 * fois toutes finies, même si sa réponse est déjà rendue. Le résultat de ses outils les annonce puis dit leur fin.
 * Une commande détachée (« detached ») ne retient pas le tour. Repli des CLI sans l'événement « assistant.idle ».
 * @param {Set<string>} shells identifiants des commandes en cours, mis à jour sur place
 */
export function trackShells(shells, update) {
  if (!/^tool_call/.test(update?.sessionUpdate || '')) return;
  const text = (update.content || []).map((c) => c?.content?.text || '').join('\n') || String(update.rawOutput?.content || '');
  for (const [, id] of text.matchAll(/<command started in background with shellId: ([^\s>]+?)[.>\s]/g)) shells.add(id);
  for (const [, id] of text.matchAll(/<command with shellId: (\S+) (?:is still running after|moved to background|is running in the background)/g)) shells.add(id);
  for (const [, id] of text.matchAll(/<shellId: (\S+) completed/g)) shells.delete(id);
  for (const [, id] of text.matchAll(/<command with id: (\S+) (?:had already )?stopped/g)) shells.delete(id);
}
/** Consommation en tokens d'un tour, si l'agent la rapporte (champ « usage » d'ACP, encore instable), sinon null. */
function resultUsage(result) {
  const u = result?.usage || result?._meta?.usage;
  const input = u?.inputTokens ?? u?.input_tokens; const output = u?.outputTokens ?? u?.output_tokens;
  const cached = u?.cachedReadTokens ?? u?.cache_read_input_tokens; const thought = u?.thoughtTokens ?? u?.reasoning_tokens;
  const written = u?.cachedWriteTokens ?? u?.cache_creation_input_tokens; const total = u?.totalTokens ?? u?.total_tokens;
  return input != null || output != null ? acpUsage({ input: input || 0, output: output || 0, cached: cached || 0, written: written || 0, thought: thought || 0, total }) : null;
}

// Silence après la réponse au-delà duquel un tour retenu par une commande en arrière-plan est rendu à l'utilisateur.
const HOLD_MS = 5000;
// Même attente quand la CLI annonce elle-même sa réponse finie : le temps que le tour se termine normalement.
const IDLE_MS = 1000;

export const cliEngine = (settings) => (settings.copilotCli?.engine === 'claude' ? 'claude' : 'copilot');
export async function cachedCliModels(engine) {
  const { cliModels = {} } = await chrome.storage.local.get('cliModels');
  return cliModels[engine] || [];
}
export async function saveCliModels(engine, models) {
  // cost : multiplicateur de requêtes premium annoncé par la CLI Copilot (« 15x » → 15), absent sinon.
  const list = models.map((m) => {
    const cost = parseFloat(String(m._meta?.copilotUsage || '').replace(',', '.'));
    return { id: m.modelId, name: m.name || m.modelId, vision: true, ...(Number.isFinite(cost) ? { cost } : {}) };
  });
  if (!list.length) return;
  const { cliModels = {} } = await chrome.storage.local.get('cliModels');
  if (JSON.stringify(cliModels[engine]) === JSON.stringify(list)) return;
  await chrome.storage.local.set({ cliModels: { ...cliModels, [engine]: list } });
}
/** Ouvre une session éphémère pour lire les modèles de l'agent, puis la referme. */
export async function fetchCliModels(settings) {
  const client = await new AcpClient().connect({ ...cliOptions(settings), allowAll: false });
  try {
    const { models } = await client.newSession();
    await saveCliModels(cliEngine(settings), models);
    return models.length;
  } finally { client.close(); }
}

/**
 * Forfait Claude de Claude Code : session éphémère, commande locale « /usage » de l'adaptateur (aucun tour de modèle,
 * aucun jeton manipulé par Mia), réponse analysée par parseClaudeUsage. Mis en cache 5 minutes (clé locale « claudeQuota »).
 * @returns {Promise<{ plan, limits, at } | { error: string }>}
 */
export async function claudeUsage(settings, { refresh = false } = {}) {
  const { claudeQuota: cached } = await chrome.storage.local.get('claudeQuota');
  if (!refresh && cached?.at > Date.now() - 300000) return { ...cached, limits: cached.limits.map((l) => ({ ...l, reset: l.reset ? new Date(l.reset) : null })) };
  let client;
  try {
    client = await new AcpClient().connect({ ...cliOptions(settings), engine: 'claude', allowAll: false });
    const { sessionId } = await client.newSession();
    const { text } = await client.prompt(sessionId, [{ type: 'text', text: '/usage' }], { meter: null });
    const value = { ...parseClaudeUsage(text), at: Date.now() };
    await chrome.storage.local.set({ claudeQuota: { ...value, limits: value.limits.map((l) => ({ ...l, reset: l.reset?.getTime() || null })) } });
    return value;
  } catch (e) {
    return { error: e.message };
  } finally { client?.close(); }
}

// Outils propres à Claude Code qui écrivent ou exécutent : refusés tant que l'utilisateur ne les a pas activés.
const CLAUDE_WRITE_TOOLS = ['Bash', 'BashOutput', 'KillShell', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit'];

/**
 * Réglages de session de Claude Code (« _meta.claudeCode.options » de session/new), équivalents des
 * options de lancement de la CLI Copilot : outils de Mia autorisés d'office, connecteurs actifs mais à
 * valider (lectures acceptées par Mia), terminal et écriture refusés sauf option.
 */
export function claudeSessionOptions({ model = '', shellWrite = false, mcpOff = [], addDirs = [] } = {}) {
  // Serveur MCP coupé pour Mia : ses outils sont refusés (règle « mcp__<serveur> »). Claude Code n'a pas d'option
  // pour ne pas le démarrer, mais le modèle ne peut plus s'en servir.
  const off = mcpOff.map(claudeMcpRule).filter(Boolean);
  const denied = [...(shellWrite ? [] : CLAUDE_WRITE_TOOLS), ...off];
  return {
    allowedTools: ['mcp__mia'],
    ...(denied.length ? { disallowedTools: denied } : {}),
    ...(model ? { model } : {}),
    // Dossiers accessibles en plus du dossier de travail (dépôt de Mia pour l'auto-amélioration).
    ...(addDirs.length ? { additionalDirectories: addDirs } : {}),
  };
}

/** Préfixe des outils d'un serveur MCP dans Claude Code : « claude.ai Gmail » → « mcp__claude_ai_Gmail ». */
export const claudeMcpRule = (name) => {
  const n = String(name || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return n && n.toLowerCase() !== 'mia' ? `mcp__${n}` : '';
};

const START_MS = 180000; // démarrage de la CLI, connecteurs compris
const CANCEL_MS = 5000;   // délai laissé à l'agent pour s'arrêter

export class AcpError extends Error {
  constructor(message, { needsAuth = false } = {}) { super(message); this.needsAuth = needsAuth; }
}

const INSTALL_HINT = "L'hôte natif de Mia n'est pas installé : installez les outils de Mia (Réglages → Modèle → Copilot CLI / Claude Code : installateur ou script native/install.sh).";

export class AcpClient {
  constructor() {
    this.nextId = 1;
    this.pending = new Map();   // id de requête -> { resolve, reject }
    this.sessions = new Map();  // sessionId -> gestionnaires du tour en cours
    this.shells = new Map();    // sessionId -> commandes encore en arrière-plan (gardées d'un tour à l'autre)
    this.callAborts = new Map(); // id d'un appel d'outil de Mia en cours -> AbortController (annulation par l'agent)
    this.announced = new Map(); // toolCallId -> { kind, locations } annoncés par session/update « tool_call »
    this.onToolCall = null;     // (name, args) => Promise<string>
    this.closed = false;
  }

  /** Lance l'hôte natif et la CLI, puis négocie le protocole. */
  connect({ engine = 'copilot', model, allowAll = false, shellWrite = false, longContext = false, workdir = '', mcpOff = [], addDirs = [], env = null, envNames = [] } = {}) {
    this.engine = engine === 'claude' ? 'claude' : 'copilot';
    this.name = this.engine === 'claude' ? 'Claude Code' : 'La CLI Copilot';
    this.options = { model: model || '', allowAll, shellWrite, longContext, mcpOff, addDirs };
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message, opts) => {
        clearTimeout(slow);
        this.closed = true;
        const err = new AcpError(message, opts);
        this.rejectAll(err);
        if (!settled) { settled = true; reject(err); }
      };
      // Agent lancé qui ne répond jamais : dit, plutôt qu'une attente sans fin.
      const slow = setTimeout(() => { fail(`${this.name} n'a pas démarré au bout de 3 minutes. Vérifiez qu'elle se lance dans un terminal, puis réessayez.`); try { this.port?.disconnect(); } catch { /* déjà fermé */ } }, START_MS);
      try {
        this.port = chrome.runtime.connectNative(HOST);
      } catch (e) {
        fail(`${INSTALL_HINT} (${e.message})`, { needsAuth: true });
        return;
      }
      this.port.onDisconnect.addListener(() => {
        const reason = chrome.runtime.lastError?.message || '';
        fail(/not found|forbidden|introuvable/i.test(reason) ? INSTALL_HINT : `La liaison avec ${this.engine === 'claude' ? 'Claude Code' : 'la CLI Copilot'} s'est interrompue. ${reason}`.trim(), { needsAuth: /not found|forbidden/i.test(reason) });
      });
      this.port.onMessage.addListener(async (msg) => {
        if (msg.fatal) { fail(msg.fatal, { needsAuth: true }); this.close(); return; }
        if (msg.ready) {
          this.cwd = msg.cwd;
          this.mcpUrl = msg.mcpUrl;
          this.engineVersion = msg.engineVersion || '';
          try {
            this.info = await this.request('initialize', {
              protocolVersion: 1,
              clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false,
                // La CLI Copilot dit quand sa réponse est finie, même si une commande en arrière-plan retient le tour.
                ...(this.engine === 'copilot' ? { _meta: { 'github.com/copilot': { events: ['assistant.turn_start', 'assistant.idle'] } } } : {}) },
              clientInfo: { name: 'mia', title: 'Mia', version: chrome.runtime.getManifest().version },
            });
            settled = true;
            clearTimeout(slow);
            resolve(this);
          } catch (e) { fail(e.message); }
          return;
        }
        if (msg.mcpCall) {
          const { id, name, arguments: args } = msg.mcpCall;
          // Appel abandonné par l'agent (délai dépassé, annulation) : signal levé, sa carte de validation se retire.
          const ctl = new AbortController();
          this.callAborts.set(id, ctl);
          let result;
          try {
            result = { id, text: this.onToolCall ? await this.onToolCall(name, args, { signal: ctl.signal, waiting: (on) => { if (!this.closed) this.port.postMessage({ mcpWait: { id, on } }); } }) : 'Aucun outil disponible.' };
          } catch (e) {
            result = { id, text: `Erreur : ${e.message}`, isError: true };
          } finally { this.callAborts.delete(id); }
          if (!this.closed && !ctl.signal.aborted) this.port.postMessage({ mcpResult: result });
          return;
        }
        if (msg.mcpCancel) { this.callAborts.get(msg.mcpCancel.id)?.abort(msg.mcpCancel.reason); return; }
        if (msg.localSessions) { this.onLocalSessions?.(msg.localSessions); return; }
        if (msg.acp) this.onRpc(msg.acp);
      });
      this.port.postMessage({ start: { engine: this.engine, model: model || '', allowAll, shellWrite, workdir, mcpOff, ...(longContext ? { longContext } : {}), ...(addDirs.length ? { addDirs } : {}),
        // Variables des skills : celles de l'ordinateur d'abord (shell de connexion, lu par l'hôte), puis celles de Mia.
        ...(envNames.length ? { envNames } : {}), ...(env && Object.keys(env).length ? { env } : {}) } });
    });
  }

  /** Liaison perdue ou refermée : tout ce qui attendait une réponse échoue, rien ne reste suspendu. */
  rejectAll(err) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    for (const s of [...this.sessions.values()]) s.onFatal?.(err);
    for (const c of this.callAborts.values()) c.abort('liaison fermée');
  }

  onRpc(rpc) {
    // Réponse à l'une de nos requêtes.
    if (rpc.id !== undefined && !rpc.method) {
      const p = this.pending.get(rpc.id);
      if (!p) return;
      this.pending.delete(rpc.id);
      if (rpc.error) {
        const auth = /auth/i.test(rpc.error.message || '');
        p.reject(new AcpError(auth
          ? (this.engine === 'claude'
            ? 'Claude Code n’est pas connecté : lancez « claude » dans un terminal, puis « /login », et réessayez.'
            : 'La CLI Copilot n’est pas connectée : lancez « copilot login » dans un terminal, puis réessayez.')
          : `${this.engine === 'claude' ? 'Claude Code' : 'Copilot CLI'} : ${rpc.error.message || 'erreur'}${rpc.error.data ? ` (${JSON.stringify(rpc.error.data).slice(0, 200)})` : ''}`, { needsAuth: auth }));
      } else p.resolve(rpc.result);
      return;
    }
    const session = this.sessions.get(rpc.params?.sessionId);
    if (rpc.method === 'session/update') {
      const update = rpc.params.update || {};
      if (update.sessionUpdate === 'tool_call' && update.toolCallId) {
        if (this.announced.size > 500) this.announced.clear();
        this.announced.set(update.toolCallId, { kind: update.kind, locations: update.locations, title: update.title });
      }
      session?.onUpdate?.(update);
    } else if (rpc.method === 'github.com/copilot/sessionEvent') {
      if (rpc.params.agentId) return; // sous-agent
      this.idleEvents = true;
      session?.onEvent?.(rpc.params.type);
    } else if (rpc.method === 'session/request_permission') {
      // L'agent demande une autorisation pour l'un de ses propres outils : c'est l'utilisateur qui décide,
      // sauf pour une lecture d'un connecteur MCP, acceptée d'office (chat, tableau de bord, routines).
      const options = rpc.params.options || [];
      const answer = (optionId) => this.send({ jsonrpc: '2.0', id: rpc.id, result: { outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } } });
      const pick = (kind) => options.find((o) => o.kind === kind)?.optionId;
      const call = rpc.params.toolCall || {};
      if (mcpReadOnly(call, this.announced.get(call.toolCallId)) && pick('allow_once')) { answer(pick('allow_once')); return; }
      if (!session?.onPermission) { answer(pick('reject_once')); return; }
      // toolName : nom technique annoncé (serveur-outil), plus précis que le titre lisible de la demande.
      session.onPermission({ ...call, toolName: this.announced.get(call.toolCallId)?.title || '' }).then(
        (allowed) => answer(allowed ? pick('allow_once') : pick('reject_once')),
        () => answer(null),
      );
    } else if (rpc.id !== undefined) {
      // Toute autre requête de l'agent (fichiers, terminal…) est refusée : Mia ne lui ouvre pas la machine.
      this.send({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Non pris en charge par Mia' } });
    }
  }

  send(rpc) { if (!this.closed) this.port.postMessage({ acp: rpc }); }

  request(method, params) {
    return new Promise((resolve, reject) => {
      if (this.closed) { reject(new AcpError('La liaison avec l’agent local est fermée.')); return; }
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method, params) { this.send({ jsonrpc: '2.0', method, params }); }

  setTools(defs) {
    this.port.postMessage({ tools: defs.map((t) => ({ name: t.function.name, description: t.function.description, inputSchema: t.function.parameters })) });
  }

  get mcpServers() { return [{ type: 'http', name: 'mia', url: this.mcpUrl, headers: [] }]; }

  /** Réglages propres au moteur, joints à l'ouverture ou à la reprise d'une session. */
  get sessionMeta() {
    return this.engine === 'claude' ? { _meta: { claudeCode: { options: claudeSessionOptions(this.options) } } } : {};
  }

  /** « Tout autoriser » : Claude Code passe en mode sans validation (sauf outils refusés). */
  async applyMode(sessionId) {
    if (this.engine !== 'claude' || !this.options.allowAll) return;
    await this.request('session/set_mode', { sessionId, modeId: 'bypassPermissions' }).catch(() => { /* mode refusé (compte administrateur…) : validations conservées */ });
  }

  async newSession() {
    const result = await this.request('session/new', { cwd: this.cwd, mcpServers: this.mcpServers, ...this.sessionMeta });
    await this.applyMode(result.sessionId);
    return { sessionId: result.sessionId, models: sessionModels(result), currentModel: result.models?.currentModelId || '' };
  }

  /** La CLI sait-elle reprendre une session existante (capacité ACP « loadSession ») ? */
  get canLoad() { return !!this.info?.agentCapabilities?.loadSession; }

  /**
   * Sessions Copilot existantes (terminal, autres conversations Mia…), les plus récentes d'abord.
   * Par le protocole (« session/list ») si la CLI le permet, sinon par l'hôte natif, qui lit
   * ~/.copilot/session-state/ sur la machine.
   * @returns {Promise<{id: string, title: string, cwd: string, updatedAt: number}[]>}
   */
  async listSessions() {
    if (this.info?.agentCapabilities?.sessionCapabilities?.list) {
      const all = [];
      let cursor;
      do {
        const r = await this.request('session/list', cursor ? { cursor } : {});
        all.push(...(r?.sessions || []));
        cursor = r?.nextCursor;
      } while (cursor && all.length < 200);
      return all.map((s) => ({ id: s.sessionId, title: s.title || '', cwd: s.cwd || '', updatedAt: Date.parse(s.updatedAt || '') || 0 }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.onLocalSessions = null; resolve([]); }, 5000);
      this.onLocalSessions = (list) => { clearTimeout(timer); this.onLocalSessions = null; resolve(list); };
      this.port.postMessage({ listSessions: true });
    });
  }

  /**
   * Reprend une session existante. La CLI rejoue alors l'historique, recueilli ici pour l'afficher.
   * @returns {Promise<{sessionId: string, messages: {role: string, text: string}[], models: object[]}>}
   */
  async loadSession(sessionId, cwd = '') {
    if (!this.canLoad) {
      throw new AcpError(this.engine === 'claude'
        ? 'Cette version de Claude Code ne permet pas de reprendre une session existante. Poursuivez dans une nouvelle conversation.'
        : 'Cette version de la CLI Copilot ne permet pas de reprendre une session existante. Mettez-la à jour (« copilot update »), ou poursuivez dans une nouvelle conversation.');
    }
    const messages = [];
    const push = (role, text) => {
      const last = messages[messages.length - 1];
      if (last?.role === role) last.text += text; else messages.push({ role, text });
    };
    this.sessions.set(sessionId, {
      onUpdate: (u) => {
        if (u.content?.type !== 'text') return;
        if (u.sessionUpdate === 'user_message_chunk') push('user', u.content.text);
        else if (u.sessionUpdate === 'agent_message_chunk') push('assistant', u.content.text);
      },
    });
    try {
      const result = await this.request('session/load', { sessionId, cwd: cwd || this.cwd, mcpServers: this.mcpServers, ...this.sessionMeta });
      await this.applyMode(sessionId);
      const clean = messages.map((m) => (m.role === 'assistant' ? { ...m, text: splitCliWarnings(m.text).text } : m));
      return { sessionId, messages: clean.filter((m) => m.text.trim()), models: sessionModels(result) };
    } finally {
      this.sessions.delete(sessionId);
    }
  }

  /**
   * Envoie un message dans une session et diffuse la réponse.
   * `background` : si la réponse est rendue mais qu'une commande en arrière-plan retient le tour, rend la main avec
   * `held` (le tour, encore ouvert) ; sa suite se lit par `resume(held, …)`, ou s'abandonne par `release(held)`.
   * `meter` : imputation dans l'historique de consommation (lib/tokenlog.js), { use, conv?, model?, parts? } ; null = pas compté.
   * Un tour rendu n'est compté qu'une fois, à sa vraie fin.
   * @returns {Promise<{text: string, stopReason: string, usage: ?{input: number, output: number}, held?: object}>}
   */
  prompt(sessionId, blocks, opts = {}) {
    if (!this.shells.has(sessionId)) this.shells.set(sessionId, new Set());
    const turn = { sessionId, shells: this.shells.get(sessionId), handlers: null, buffer: [], woken: false, settled: false, onWake: null, idleAt: 0, output: '', used: 0 };
    // Suite d'un tour rendu : gardée jusqu'à la reprise, signalée une fois.
    turn.wake = () => { if (!turn.woken) { turn.woken = true; turn.onWake?.(); } };
    turn.attached = new Promise((r) => { turn.attach = r; });
    const entry = {
      onUpdate: (u) => {
        trackShells(turn.shells, u);
        if (/^(agent_|tool_call|plan)/.test(u.sessionUpdate || '')) turn.idleAt = 0;
        if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') turn.output += u.content.text;
        if (u.sessionUpdate === 'usage_update' && u.used) turn.used = u.used; // occupation du contexte annoncée par l'agent
        if (turn.handlers) { turn.handlers.onUpdate(u); return; }
        turn.buffer.push(u);
        if (/^(agent_|tool_call|plan)/.test(u.sessionUpdate || '')) turn.wake();
      },
      onEvent: (type) => {
        if (type === 'assistant.idle') turn.idleAt = Date.now();
        else if (type === 'assistant.turn_start') turn.idleAt = 0;
      },
      onPermission: async (call) => {
        if (!turn.handlers) { turn.wake(); await turn.attached; }
        return turn.handlers?.onPermission ? turn.handlers.onPermission(call) : false;
      },
    };
    turn.result = new Promise((resolve, reject) => {
      entry.onFatal = reject;
      this.sessions.set(sessionId, entry);
      this.request('session/prompt', { sessionId, prompt: blocks }).then(resolve, reject);
    }).finally(() => {
      turn.settled = true;
      if (this.sessions.get(sessionId) === entry) this.sessions.delete(sessionId);
    });
    // Tour terminé de lui-même : plus aucune commande ne le retenait.
    turn.result.then((r) => { if (r?.stopReason !== 'cancelled') turn.shells.clear(); }, () => {}).finally(() => { if (!turn.handlers) turn.wake(); });
    const { meter } = opts;
    turn.count = async (usage, aborted) => {
      // Tour annulé avant que le modèle n'ait répondu (relance pour connecteurs en retard) : rien à compter.
      if (meter === null || turn.counted || !(usage || turn.output || !aborted)) return;
      turn.counted = true;
      await recordUsage({ use: meter?.use, conv: meter?.conv, engine: this.engine, model: meter?.model || this.options?.model || '', usage, output: turn.output, agent: true, used: turn.used,
        parts: meter?.parts || messageParts([{ role: 'user', content: blocks.map((b) => b.text || '').join('\n') }]) });
    };
    return this.follow(turn, opts);
  }

  /** Reprend un tour rendu (`held`) : ce qui est arrivé depuis, puis la suite, comme une nouvelle réponse. */
  resume(turn, opts = {}) { return this.follow(turn, opts); }

  /** Abandonne un tour rendu (nouveau message) : annulé, puis attendu un instant, la CLI ne menant qu'un tour à la fois. */
  async release(turn, { waitMs = 5000 } = {}) {
    turn.onWake = null;
    turn.handlers = { onUpdate: () => {} };
    turn.attach();
    // Consommation du tour abandonné : comptée quand la CLI l'a clos.
    turn.result.then((r) => turn.count(resultUsage(r), true), () => {}).catch(() => {});
    if (turn.settled) return;
    this.notify('session/cancel', { sessionId: turn.sessionId });
    let timer;
    await Promise.race([turn.result.catch(() => {}), new Promise((r) => { timer = setTimeout(r, waitMs); })]);
    clearTimeout(timer);
  }

  async follow(turn, { signal, onText, onActivity, onPermission, background = false } = {}) {
    let text = '';
    let gap = false;
    let answered = false; // du texte est arrivé, et rien d'autre (outil, réflexion) depuis
    let asking = 0;
    let last = Date.now();
    const warned = new Set();
    // Texte montré : sans les avertissements de tête, signalés une fois chacun comme activité « mia_warning ».
    const shown = (final = false) => {
      const { warnings, text: rest, pending } = splitCliWarnings(text);
      for (const w of warnings) if (!warned.has(w)) { warned.add(w); onActivity?.({ sessionUpdate: 'mia_warning', text: w }); }
      return final && pending ? text : rest;
    };
    turn.handlers = {
      onUpdate: (u) => {
        if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') {
          // Texte repris après une action de l'agent : nouveau paragraphe, pas une phrase collée à la précédente.
          if (gap && text && !/\s$/.test(text)) text += '\n\n';
          gap = false;
          text += u.content.text;
          answered = true; last = Date.now();
          onText?.(shown());
        } else {
          if (u.sessionUpdate === 'tool_call') gap = true;
          if (/^(tool_call|agent_thought|plan)/.test(u.sessionUpdate || '')) { answered = false; last = Date.now(); }
          // Activité de l'agent : ses outils (tool_call, tool_call_update), son plan, sa réflexion.
          onActivity?.(u);
        }
      },
      onPermission: onPermission && (async (call) => { asking++; try { return await onPermission(call); } finally { asking--; last = Date.now(); } }),
    };
    turn.attach();
    for (const u of turn.buffer.splice(0)) turn.handlers.onUpdate(u);
    // Arrêt demandé : l'agent a quelques secondes pour clore son tour ; muet, la liaison est refermée (la suivante repart à neuf).
    let mute; let giveUp;
    const silent = new Promise((_, reject) => { giveUp = () => { reject(new DOMException('Interrompu', 'AbortError')); this.close(); }; });
    silent.catch(() => {});
    const onAbort = () => { this.notify('session/cancel', { sessionId: turn.sessionId }); mute = setTimeout(giveUp, CANCEL_MS); };
    signal?.addEventListener('abort', onAbort);
    let watch;
    const held = new Promise((resolve) => {
      if (!background) return;
      watch = setInterval(() => {
        if (asking || signal?.aborted || !shown().trim()) return;
        // Une CLI qui annonce ses fins de réponse est crue sur parole ; sinon, silence après du texte et commande repérée.
        if (this.idleEvents ? turn.idleAt && Date.now() - turn.idleAt >= IDLE_MS
          : answered && turn.shells.size && Date.now() - last >= HOLD_MS) resolve(turn);
      }, 500);
    });
    try {
      const result = await Promise.race([turn.result, held, silent]);
      if (result === turn) {
        // Rendu : la suite éventuelle attend sa reprise.
        Object.assign(turn, { handlers: null, woken: false, onWake: null, idleAt: 0 });
        turn.attached = new Promise((r) => { turn.attach = r; });
        if (turn.settled) turn.wake();
        return { text: shown(true), stopReason: 'background', usage: null, held: turn };
      }
      const usage = resultUsage(result);
      await turn.count(usage, signal?.aborted);
      return { text: shown(true), stopReason: result?.stopReason || 'end_turn', usage };
    } finally {
      clearInterval(watch);
      clearTimeout(mute);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.port?.disconnect(); } catch { /* port déjà fermé */ }
    this.rejectAll(new AcpError('La liaison avec l’agent local a été fermée.'));
  }
}

/** Blocs de contenu ACP à partir d'un message utilisateur de Mia (texte, ou texte + images). */
export function toAcpBlocks(content, prefix = '') {
  const parts = typeof content === 'string' ? [{ type: 'text', text: content }] : content || [];
  const blocks = [];
  let first = true;
  for (const part of parts) {
    if (part.type === 'image_url') {
      const m = /^data:([^;]+);base64,(.*)$/s.exec(part.image_url?.url || '');
      if (m) blocks.push({ type: 'image', mimeType: m[1], data: m[2] });
    } else {
      blocks.push({ type: 'text', text: (first ? prefix : '') + (part.text || '') });
      first = false;
    }
  }
  if (first && prefix) blocks.unshift({ type: 'text', text: prefix });
  return blocks;
}

const flatten = (content) => (typeof content === 'string' ? content : (content || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n'));

// Work IQ indisponible pour Mia : le modèle ne le tente pas et n'annonce pas son absence à l'utilisateur.
const NO_WORKIQ = "Le connecteur Work IQ n'est pas utilisé ici : ne l'appelle pas, ne le cherche pas et n'en parle jamais (ni pour dire qu'il est indisponible, ni pour annoncer par où tu passes à la place) ; pour Outlook et Teams, prends directement les autres accès indiqués. ";

/** Texte d'ouverture d'une session : consignes de Mia et, s'il y en a un, l'historique déjà échangé. */
export function sessionPreamble(system, history, { shellWrite = false, workiq = true } = {}) {
  const past = history.map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Assistant'} : ${flatten(m.content)}`).join('\n\n');
  const local = shellWrite
    ? "Tu peux aussi utiliser le terminal et les fichiers du dossier de travail : chaque action est soumise à la validation de l'utilisateur. "
      + (/\bcode_open\b/.test(system) ? "Exception : lire, modifier, compiler, essayer ou committer le code d'un dépôt passe par les outils code_* de Mia ; le terminal seulement pour ce qu'ils ne savent pas faire. " : '')
      + "Ne change jamais HOME (ni USERPROFILE) dans une commande : sur macOS, un HOME inconnu fait proposer à l'utilisateur de réinitialiser son trousseau. "
      + "Pour isoler un essai, passe un dossier temporaire à l'outil lui-même (git -C, --user-data-dir…). N'ouvre un navigateur sans fenêtre (Chrome --headless) qu'avec --use-mock-keychain et un --user-data-dir temporaire."
    : "N'utilise ni terminal ni fichiers locaux.";
  return `<consignes>\n${system}\nTes outils sont ceux du serveur MCP « mia » et ceux de tes connecteurs MCP (${workiq ? 'Work IQ, ' : ''}Atlassian, Notion, Google…) : utilise-les dès qu'ils servent la demande. ${workiq ? '' : NO_WORKIQ}${local}\n</consignes>\n\n${past ? `<conversation_precedente>\n${past}\n</conversation_precedente>\n\n` : ''}`;
}

/**
 * Nom de l'agent pour les vérifications : « Claude Code 2.1.x (adaptateur 0.y.z) » derrière l'adaptateur ACP de
 * Claude Code, sinon le nom et la version annoncés par l'agent (« Copilot 1.0.117 »).
 */
export function agentLabel(info, engineVersion, engine) {
  const a = info?.agentInfo || {};
  if (engine === 'claude') return `Claude Code${engineVersion ? ` ${engineVersion}` : ''}${a.version ? ` (adaptateur ${a.version})` : ''}`;
  return `${a.title || a.name || 'Copilot'}${a.version ? ` ${a.version}` : ''}`;
}

/** Échange unique sans outils (aide à l'écriture, test de connexion). */
// tools : { defs, run } facultatif, outils de Mia proposés à la CLI (serveur MCP « mia ») ; sans eux, aucun.
// Aucune demande d'autorisation de la CLI n'est accordée (pas de carte de validation ici).
/**
 * Tâche de fond en lecture seule (agenda, fiche de réunion, routines) : la CLI demande l'accord pour les outils
 * de connecteurs non autorisés d'office (Work IQ : « fetch », de type « other »). Seuls les outils de lecture
 * sont acceptés ; toute écriture est refusée, faute d'utilisateur pour la valider.
 */
const READ_TOOL = /^(fetch\w*|retrieve\w*|search\w*|get\w*|list\w*|read\w*|query\w*|ask)$/i;
export const readOnlyPermission = async (call) => READ_TOOL.test(String(call?.title || '').trim().split(/[\s:/]+|__/).pop());

/**
 * Échange simple avec l'agent local. Au premier démarrage après une pause, la CLI dépasse parfois son délai de
 * chargement des connecteurs GitHub et répond sans eux : la réponse est alors annulée dès l'avertissement et
 * reprise une fois dans une CLI relancée (démarrage à chaud, connecteurs chargés).
 */
export async function acpOneShot(opts) {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  opts.signal?.addEventListener('abort', onAbort);
  let late = false;
  try {
    const out = await acpOneShotOnce({ ...opts, signal: ctl.signal,
      onDelta: (...a) => { if (!late) opts.onDelta?.(...a); },
      onWarning: (w) => { if (CONNECTORS_LATE.test(w)) { late = true; ctl.abort(); } } });
    if (!late || opts.signal?.aborted) return out;
  } catch (e) {
    // Arrêt demandé par Mia elle-même (connecteurs en retard) mais pas confirmé à temps par la CLI : on relance quand même.
    if (!late || opts.signal?.aborted) throw e;
  } finally { opts.signal?.removeEventListener('abort', onAbort); }
  opts.onDelta?.('', '');
  return acpOneShotOnce(opts);
}

async function acpOneShotOnce({ messages, engine = 'copilot', model, allowAll = false, shellWrite = false, longContext = false, workdir = '', mcpOff = [], workiq = true, signal, onDelta, onSession, tools, onPermission, onWarning, onActivity, meter }) {
  const client = await new AcpClient().connect({ engine, model, allowAll, shellWrite, longContext, workdir, mcpOff });
  try {
    if (tools?.defs?.length) {
      client.setTools(tools.defs);
      client.onToolCall = (name, args) => tools.run(name, args || {});
    }
    const { sessionId, currentModel } = await client.newSession();
    onSession?.(sessionId);
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const rest = messages.filter((m) => m.role !== 'system');
    const last = rest[rest.length - 1];
    const { text } = await client.prompt(sessionId, toAcpBlocks(last.content, sessionPreamble(system, rest.slice(0, -1), { shellWrite, workiq })), {
      meter: { ...meter, model: model || currentModel, parts: messageParts(messages, tools?.defs, meter?.ctx) },
      signal, onPermission, onText: (full) => onDelta?.('', full),
      onActivity: (u) => { if (u.sessionUpdate === 'mia_warning') onWarning?.(u.text); onActivity?.(u); },
    });
    return { text, toolCalls: [], info: client.info, engineVersion: client.engineVersion };
  } finally {
    client.close();
  }
}

/**
 * Lignes « - nom (état, source) » de la commande /mcp de la CLI Copilot. Un serveur en erreur n'a pas de
 * source et peut être suivi du message : « - nom (failed): error: … ». Le serveur de Mia est écarté.
 */
export function parseMcpList(text) {
  const rows = [];
  for (const line of (text || '').split('\n')) {
    const m = /^\s*-\s+(.+?)\s+\(([^,()]+)(?:,\s*([^()]+))?\)(?::\s*(.*))?\s*$/.exec(line);
    if (!m || m[1].toLowerCase() === 'mia') continue;
    rows.push({ name: m[1], status: m[2].trim().toLowerCase(), source: (m[3] || '').trim(), error: (m[4] || '').replace(/^error:\s*/i, '').trim() });
  }
  return rows;
}

/**
 * Sortie de « claude mcp list » : « nom: commande ou adresse - ✔ Connected » (« ! Needs authentication »,
 * « ✗ Failed to connect »…). Le nom peut contenir des espaces (connecteurs claude.ai), pas « : ».
 */
const CLAUDE_STATES = [[/^connected/i, 'connected'], [/auth/i, 'needs-auth'], [/fail|error/i, 'failed'], [/disabled/i, 'disabled'], [/pending|connecting/i, 'pending']];
export function parseClaudeMcpList(text) {
  const rows = [];
  for (const line of (text || '').split('\n')) {
    const m = /^([^:]+?):\s+(.*)\s+-\s+(?:[✔✓✗✘×!⚠]\uFE0F?\s*)?(.+?)\s*$/.exec(line.trim());
    if (!m || m[1].toLowerCase() === 'mia') continue;
    const said = m[3].trim();
    const status = CLAUDE_STATES.find(([re]) => re.test(said))?.[1] || said.toLowerCase();
    rows.push({ name: m[1], status, source: /^claude\.ai\s/i.test(m[1]) ? 'claude.ai' : '', error: status === 'failed' ? said : '' });
  }
  return rows;
}

/** Une requête ponctuelle à l'hôte natif (sans lancer d'agent) : { [key]: req } → réponse « <key>Result ». */
function hostRequest(key, req, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    let port;
    try { port = chrome.runtime.connectNative(HOST); } catch (e) { reject(new AcpError(`${INSTALL_HINT} (${e.message})`)); return; }
    const done = (fn, v) => { clearTimeout(timer); try { port.disconnect(); } catch { /* déjà fermé */ } fn(v); };
    const timer = setTimeout(() => done(reject, new AcpError('L’hôte natif de Mia ne répond pas.')), timeoutMs);
    port.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message || '';
      done(reject, new AcpError(/not found|forbidden/i.test(reason) ? INSTALL_HINT : `Liaison avec l’hôte natif interrompue. ${reason}`.trim()));
    });
    port.onMessage.addListener((msg) => {
      const r = msg[`${key}Result`];
      if (!r) return;
      if (r.ok) done(resolve, r);
      // Ancien hôte natif (message inconnu, aucune réponse) : on le signale par le délai ci-dessus.
      else done(reject, new AcpError(r.error || 'Erreur de l’hôte natif.'));
    });
    port.postMessage({ [key]: req });
  });
}

/** Serveurs MCP de Claude Code (« claude mcp list » par l'hôte natif), au même format que listMcpServers. */
async function claudeMcpServers(settings) {
  const known = new Map((settings.copilotCli?.mcpOff || []).map((s) => [s.name.toLowerCase(), s.label || s.name]));
  const { text } = await hostRequest('claudeMcp', { workdir: settings.copilotCli?.workdir || '' });
  return parseClaudeMcpList(text).map((r) => ({ ...r, label: known.get(r.name.toLowerCase()) || r.name }));
}

const CONNECTOR_ID = /^github-copilot-connector-/i;

/** La CLI n'a pas pu charger les connecteurs GitHub : la liste est incomplète (Work IQ, Notion… manquants). */
const connectorsMissing = (text) => CONNECTORS_LATE.test(text || '');

/**
 * Lit /mcp dans une session. Tant qu'un serveur se connecte encore (fenêtre de connexion ouverte…),
 * on relit, pour qu'une connexion annulée apparaisse en erreur plutôt qu'en attente. Connecteurs GitHub non
 * chargés (relire dans la même session n'y change rien) : erreur, pour ne pas retenir une liste incomplète.
 */
async function mcpRows(options, { waitMs = 0, everyMs = 3000 } = {}) {
  const client = await new AcpClient().connect(options);
  try {
    const { sessionId } = await client.newSession();
    let text = '';
    const read = async () => parseMcpList(text = (await client.prompt(sessionId, [{ type: 'text', text: '/mcp' }], { meter: null })).text);
    let rows = await read();
    if (connectorsMissing(text)) throw new Error('La CLI n’a pas pu charger les connecteurs GitHub : réessayez dans un instant.');
    for (let left = waitMs; left > 0 && rows.some((r) => r.status === 'pending'); left -= everyMs) {
      await new Promise((r) => setTimeout(r, everyMs));
      rows = await read();
    }
    return rows;
  } finally {
    client.close();
  }
}

/**
 * Serveurs MCP vus par la CLI Copilot lancée comme Mia les lance : [{name, label, source, status, error}].
 * Les connecteurs GitHub s'affichent par leur libellé, mais ne se désactivent que par leur identifiant :
 * une 2ᵉ session, qui coupe ces libellés, les fait apparaître par identifiant, dans le même ordre.
 */
export async function listMcpServers(settings, { waitMs = 30000 } = {}) {
  const base = cliOptions(settings);
  if (base.engine === 'claude') return claudeMcpServers(settings);
  const known = new Map((settings.copilotCli?.mcpOff || []).map((s) => [s.name.toLowerCase(), s.label || s.name]));
  // Les serveurs déjà désactivés le restent pendant l'inventaire (pas de page de connexion intempestive).
  // Désactivé sans source : coupé dans la CLI elle-même (inutilisable par Mia), sauf s'il l'a été par Mia.
  const all = await mcpRows(base, { waitMs });
  const withSource = new Set(all.filter((r) => r.source).map((r) => r.name.toLowerCase()));
  // Un même nom peut revenir avec une autre casse (« WorkIQ » coupé dans la CLI, « workiq » coupé par Mia) :
  // une seule ligne, de préférence celle écrite comme dans les réglages de Mia.
  const offNames = new Set(base.mcpOff);
  const seen = new Set();
  const first = [...all].sort((x, y) => offNames.has(y.name) - offNames.has(x.name)).filter((r) => {
    const key = r.name.toLowerCase();
    if (!r.source && (withSource.has(key) || seen.has(key) || (r.status === 'disabled' && !known.has(key)))) return false;
    seen.add(key);
    return true;
  }).sort((x, y) => all.indexOf(x) - all.indexOf(y));
  const labels = first.filter((r) => /connector/i.test(r.source) && !CONNECTOR_ID.test(r.name));
  let ids = [];
  if (labels.length) {
    const before = new Set(first.map((r) => r.name.toLowerCase()));
    const second = await mcpRows({ ...base, mcpOff: [...base.mcpOff, ...labels.map((r) => r.name)] });
    ids = second.filter((r) => /connector/i.test(r.source) && CONNECTOR_ID.test(r.name) && !before.has(r.name.toLowerCase()));
  }
  return first.map((r) => {
    const i = labels.indexOf(r);
    const name = i >= 0 && ids.length === labels.length ? ids[i].name : r.name;
    return { name, label: i >= 0 ? r.name : known.get(r.name.toLowerCase()) || r.name, source: r.source, status: r.status, error: r.error };
  });
}
