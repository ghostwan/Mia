// Fournisseurs de modèles : la CLI Copilot ou Claude Code (agent local en ACP, lib/acp.js),
// Claude (API Anthropic, clé de la Console), GitHub Models (API publique, jeton personnel)
// et tout endpoint compatible OpenAI.
import { getSettings, defaultModel } from './storage.js';
import { acpOneShot, cliOptions } from './acp.js';
import { sortPresetModels } from './endpoints.js';
import { recordUsage, messageParts } from './tokenlog.js';

export class ProviderError extends Error {
  constructor(message, { status, needsAuth = false } = {}) {
    super(message);
    this.status = status;
    this.needsAuth = needsAuth;
  }
}

async function readError(res) {
  let detail = '';
  try {
    const body = await res.text();
    try {
      const j = JSON.parse(body);
      detail = j.error?.message || j.message || j.error_description || body;
    } catch { detail = body; }
  } catch { /* corps illisible */ }
  return `${res.status} ${String(detail).slice(0, 300)}`.trim();
}

// ---------- Résolution de l'endpoint selon le fournisseur ----------

async function resolve(settings) {
  if (settings.provider === 'models') {
    if (!settings.models.pat) {
      throw new ProviderError('Renseignez un jeton GitHub (permission « models ») dans les réglages.', { needsAuth: true });
    }
    const org = settings.models.org.trim();
    const root = 'https://models.github.ai';
    return {
      chatUrl: org ? `${root}/orgs/${encodeURIComponent(org)}/inference/chat/completions` : `${root}/inference/chat/completions`,
      modelsUrl: `${root}/catalog/models`,
      headers: { Authorization: `Bearer ${settings.models.pat}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    };
  }
  const base = settings.custom.baseUrl.trim().replace(/\/$/, '');
  if (!base) throw new ProviderError("Renseignez l'URL de l'endpoint dans les réglages.", { needsAuth: true });
  return {
    chatUrl: `${base}/chat/completions`,
    modelsUrl: `${base}/models`,
    headers: settings.custom.apiKey ? { Authorization: `Bearer ${settings.custom.apiKey}` } : {},
  };
}

// ---------- Claude (API Anthropic, Messages API) ----------
// Appels HTTP directs : l'extension n'a volontairement ni dépendance ni étape de build,
// ce qui exclut le SDK officiel.

const ANTHROPIC_API = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2026-10-21';
// Modèles dont les classifieurs peuvent décliner une demande : on active le repli côté serveur.
const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/;

function anthropicHeaders(settings, betas = []) {
  if (!settings.anthropic.apiKey) {
    throw new ProviderError('Renseignez votre clé d’API Claude dans les réglages.', { needsAuth: true });
  }
  return {
    'x-api-key': settings.anthropic.apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
    // Autorise l'appel depuis un contexte navigateur (la clé reste dans l'extension de l'utilisateur).
    'anthropic-dangerous-direct-browser-access': 'true',
    ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}),
  };
}

function toAnthropicContent(content) {
  if (typeof content === 'string') return content;
  return (content || []).map((part) => {
    if (part.type === 'image_url') {
      const m = /^data:([^;]+);base64,(.*)$/s.exec(part.image_url?.url || '');
      return m ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } } : { type: 'text', text: '[image illisible]' };
    }
    return { type: 'text', text: part.text || '' };
  });
}

// Après un repli en cours de réponse, les blocs internes antérieurs au dernier bloc « fallback »
// ne doivent pas être renvoyés.
function echoable(raw) {
  const cut = raw.map((b) => b.type).lastIndexOf('fallback');
  if (cut < 0) return raw;
  return raw.filter((b, i) => i >= cut || !['thinking', 'redacted_thinking', 'tool_use'].includes(b.type));
}

/** Convertit l'historique interne (forme « chat completions ») vers la Messages API. */
export function toAnthropicRequest(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content ?? '') };
      const last = out[out.length - 1];
      // Tous les résultats d'un même tour vont dans un seul message utilisateur.
      if (last?.role === 'user' && Array.isArray(last.content) && last.content[0]?.type === 'tool_result') last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    } else if (m.role === 'assistant') {
      if (m.raw) {
        // Blocs natifs du tour en cours (réflexion comprise), renvoyés tels quels.
        out.push({ role: 'assistant', content: echoable(m.raw) });
      } else {
        const blocks = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const c of m.tool_calls || []) {
          let input = {};
          try { input = JSON.parse(c.function.arguments || '{}'); } catch { /* arguments illisibles */ }
          blocks.push({ type: 'tool_use', id: c.id, name: c.function.name, input });
        }
        if (blocks.length) out.push({ role: 'assistant', content: blocks.length === 1 && blocks[0].type === 'text' ? blocks[0].text : blocks });
      }
    } else {
      const content = toAnthropicContent(m.content);
      const last = out[out.length - 1];
      // Deux messages utilisateur de suite (précision envoyée pendant la réponse, après des résultats d'outils) :
      // la Messages API veut une alternance, ils sont réunis en un seul.
      if (last?.role === 'user') {
        const blocks = (c) => (typeof c === 'string' ? [{ type: 'text', text: c }] : c);
        last.content = [...blocks(last.content), ...blocks(content)];
      } else out.push({ role: 'user', content });
    }
  }
  return { system, messages: out };
}

async function anthropicTurn(settings, { messages, model, signal, onDelta, tools, toolChoice, track }) {
  const name = model || defaultModel(settings);
  const withFallback = FALLBACK_MODELS.test(name);
  const body = { model: name, max_tokens: 64000, stream: true, ...toAnthropicRequest(messages) };
  if (!body.system) delete body.system;
  if (tools?.length) {
    body.tools = tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters }));
    if (toolChoice === 'none') body.tool_choice = { type: 'none' };
  }
  if (withFallback) body.fallbacks = 'default';

  const res = await fetch(`${ANTHROPIC_API}/messages`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', ...anthropicHeaders(settings, withFallback ? ['server-side-fallback-2026-07-01'] : []) },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await readError(res);
    const hint = res.status === 401 ? ' — clé d’API invalide' : /credit balance/i.test(detail) ? ' — crédit épuisé : rechargez-le dans la Console Claude (Billing)' : '';
    throw new ProviderError(`Claude a répondu par une erreur : ${detail}${hint}`, { status: res.status, needsAuth: res.status === 401 });
  }

  const blocks = [];
  const partial = {}; // JSON des arguments d'outil en cours de réception, par index de bloc
  let stopReason = null;
  let full = '';
  const usage = { input: 0, output: 0 };
  Object.assign(track, { started: true, usage });
  const handle = (ev) => {
    if (ev.type === 'error') throw new ProviderError(ev.error?.message || 'Erreur de Claude');
    if (ev.type === 'message_start') {
      const u = ev.message?.usage || {};
      usage.input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      usage.output = u.output_tokens || 0;
      if (u.cache_read_input_tokens) usage.cached = u.cache_read_input_tokens;
      if (u.cache_creation_input_tokens) usage.written = u.cache_creation_input_tokens;
    } else if (ev.type === 'content_block_start') {
      blocks[ev.index] = { ...ev.content_block };
      // Une nouvelle réponse textuelle après un appel d'outil ou un repli : on sépare les paragraphes.
      if (ev.content_block.type === 'text' && full && !full.endsWith('\n')) { full += '\n\n'; }
    } else if (ev.type === 'content_block_delta') {
      const block = blocks[ev.index];
      const d = ev.delta || {};
      if (!block) return;
      if (d.type === 'text_delta') { block.text = (block.text || '') + d.text; full += d.text; track.text = full; onDelta?.(d.text, full); }
      else if (d.type === 'input_json_delta') partial[ev.index] = (partial[ev.index] || '') + d.partial_json;
      else if (d.type === 'thinking_delta') block.thinking = (block.thinking || '') + d.thinking;
      else if (d.type === 'signature_delta') block.signature = d.signature;
      else if (d.type === 'citations_delta') (block.citations ||= []).push(d.citation);
    } else if (ev.type === 'content_block_stop') {
      const block = blocks[ev.index];
      if (block?.type === 'tool_use') {
        try { block.input = JSON.parse(partial[ev.index] || '{}'); } catch { block.input = {}; }
      }
    } else if (ev.type === 'message_delta') {
      stopReason = ev.delta?.stop_reason ?? stopReason;
      if (ev.usage?.output_tokens != null) usage.output = ev.usage.output_tokens;
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const line = (l) => {
    if (!l.startsWith('data:')) return;
    let ev;
    try { ev = JSON.parse(l.slice(5).trim()); } catch { return; }
    handle(ev);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(line);
  }
  if (buffer) line(buffer);

  const raw = blocks.filter(Boolean);
  if (stopReason === 'refusal') {
    // Une réponse interrompue par un refus est incomplète : on ne l'affiche pas comme une réponse.
    throw new ProviderError('Claude a décliné cette demande (filtre de sécurité du modèle). Reformulez-la, ou choisissez un autre modèle dans le sélecteur.');
  }
  const toolCalls = stopReason === 'tool_use'
    ? raw.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }))
    : [];
  return { text: full, toolCalls, raw, truncated: stopReason === 'max_tokens', usage: usage.input || usage.output ? usage : null };
}

// ---------- Liste des modèles ----------

export async function listModels({ refresh = false } = {}) {
  const settings = await getSettings();
  if (settings.provider === 'copilot-cli') {
    // Les modèles sont annoncés par l'agent à l'ouverture d'une session : mémorisés sur l'ordinateur pour chaque
    // agent (cliModels), sinon ceux de la session de navigation en cours (ancien emplacement).
    const engine = settings.copilotCli?.engine === 'claude' ? 'claude' : 'copilot';
    const [{ cliModels = {} }, { acpModels = [] }] = await Promise.all([chrome.storage.local.get('cliModels'), chrome.storage.session.get('acpModels')]);
    return [{ id: '', name: `Modèle par défaut de ${engine === 'claude' ? 'Claude Code' : 'la CLI'}`, vision: true }, ...(cliModels[engine]?.length ? cliModels[engine] : acpModels)];
  }
  const cacheKey = `${settings.provider}|${settings.custom.baseUrl}`;
  const { modelsCache } = await chrome.storage.session.get('modelsCache');
  if (!refresh && modelsCache?.key === cacheKey) return modelsCache.models;

  const ep = settings.provider === 'anthropic'
    ? { modelsUrl: `${ANTHROPIC_API}/models?limit=1000`, headers: anthropicHeaders(settings) }
    : await resolve(settings);
  const res = await fetch(ep.modelsUrl, { headers: ep.headers });
  if (!res.ok) throw new ProviderError(`Liste des modèles indisponible : ${await readError(res)}`, { status: res.status });
  const json = await res.json();
  const raw = Array.isArray(json) ? json : json.data || [];
  let models;
  if (settings.provider === 'anthropic') {
    models = raw.map((m) => ({ id: m.id, name: m.display_name || m.id, vision: true }));
  } else if (settings.provider === 'models') {
    models = raw
      .filter((m) => !m.supported_output_modalities || m.supported_output_modalities.includes('text'))
      .filter((m) => !(m.supported_output_modalities || []).includes('embeddings'))
      .map((m) => ({ id: m.id, name: m.name || m.id, vision: (m.supported_input_modalities || []).includes('image') }));
  } else {
    models = sortPresetModels(settings.custom.baseUrl, raw.map((m) => ({ id: m.id, name: m.name || m.id, vision: true })));
  }
  const seen = new Set();
  models = models.filter((m) => m.id && !seen.has(m.id) && seen.add(m.id));
  await chrome.storage.session.set({ modelsCache: { key: cacheKey, models } });
  return models;
}

// ---------- Chat en streaming ----------

/**
 * Un tour de modèle en streaming. Le modèle peut répondre par du texte et/ou demander des outils.
 * `meter` : à qui imputer la consommation dans l'historique (lib/tokenlog.js) : { use, conv?, ctx? }.
 * @returns {Promise<{text: string, toolCalls: Array}>}
 */
export async function chatTurn({ messages, model, signal, onDelta, tools, toolChoice, onPermission, onSession, meter }) {
  const settings = await getSettings();
  // « Tout autoriser » ne vaut que pour le chat, sous les yeux de l'utilisateur : une tâche de fond ne fait que lire.
  // CLI Copilot : sans la boucle d'outils du panneau, c'est un échange simple par ACP.
  if (settings.provider === 'copilot-cli') return acpOneShot({ messages, ...cliOptions(settings, model), allowAll: false, signal, onDelta, onPermission, onSession, meter });
  const track = { started: false, usage: null, text: '' };
  const note = (usage, output) => recordUsage({ use: meter?.use, conv: meter?.conv, engine: settings.provider, model: model || defaultModel(settings), usage, output,
    parts: messageParts(messages, tools, meter?.ctx) });
  const request = { messages, model, signal, onDelta, tools, toolChoice, track };
  try {
    const turn = await (settings.provider === 'anthropic' ? anthropicTurn : openAiTurn)(settings, request);
    await note(turn.usage, turn.text + (turn.toolCalls.length ? JSON.stringify(turn.toolCalls) : ''));
    return turn;
  } catch (e) {
    // Réponse interrompue ou déclinée en cours de route : le modèle a travaillé, c'est compté aussi.
    if (track.started) await note(track.usage, track.text);
    throw e;
  }
}

async function openAiTurn(settings, { messages, model, signal, onDelta, tools, toolChoice, track }) {
  // « raw » ne concerne que Claude : les API de type OpenAI n'acceptent pas ce champ.
  messages = messages.map(({ raw, ...m }) => m);
  // Consommation en tokens : demandée dans le dernier morceau du flux ; retirée si le serveur refuse ce champ.
  let withUsage = true;
  const attempt = async () => {
    const ep = await resolve(settings);
    const headers = { 'Content-Type': 'application/json', ...ep.headers };
    const body = { model: model || defaultModel(settings), messages, stream: true };
    if (withUsage) body.stream_options = { include_usage: true };
    if (tools?.length) { body.tools = tools; if (toolChoice) body.tool_choice = toolChoice; }
    return fetch(ep.chatUrl, { method: 'POST', headers, signal, body: JSON.stringify(body) });
  };

  let res = await attempt();
  if (res.status === 400) {
    const detail = await readError(res);
    if (!/stream_options|include_usage/i.test(detail)) throw new ProviderError(`Le modèle a répondu par une erreur : ${detail}`, { status: 400 });
    withUsage = false;
    res = await attempt();
  }
  if (!res.ok) {
    throw new ProviderError(`Le modèle a répondu par une erreur : ${await readError(res)}`, {
      status: res.status, needsAuth: res.status === 401,
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  const calls = [];
  let usage = null;
  let truncated = false;
  track.started = true;
  const handle = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let json;
    try { json = JSON.parse(payload); } catch { return; }
    if (json.error) throw new ProviderError(json.error.message || 'Erreur du modèle');
    if (json.usage?.prompt_tokens != null) usage = track.usage = { input: json.usage.prompt_tokens, output: json.usage.completion_tokens || 0,
      ...(json.usage.prompt_tokens_details?.cached_tokens ? { cached: json.usage.prompt_tokens_details.cached_tokens } : {}) };
    if (json.choices?.[0]?.finish_reason === 'length') truncated = true;
    const delta = json.choices?.[0]?.delta;
    if (!delta) return;
    if (typeof delta.content === 'string' && delta.content) {
      full += delta.content;
      track.text = full;
      onDelta?.(delta.content, full);
    }
    for (const tc of delta.tool_calls || []) {
      const i = tc.index ?? calls.length - (tc.id ? 0 : 1);
      calls[i] ||= { id: '', type: 'function', function: { name: '', arguments: '' } };
      if (tc.id) calls[i].id = tc.id;
      if (tc.function?.name) calls[i].function.name += tc.function.name;
      if (tc.function?.arguments) calls[i].function.arguments += tc.function.arguments;
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(handle);
  }
  if (buffer) handle(buffer);
  const toolCalls = calls.filter((c) => c?.function.name)
    .map((c, i) => ({ ...c, id: c.id || `call_${i}`, function: { ...c.function, arguments: c.function.arguments || '{}' } }));
  return { text: full, toolCalls, truncated, usage };
}

/** Variante simple : renvoie uniquement le texte de la réponse. */
export async function chatStream(options) {
  return (await chatTurn(options)).text;
}
