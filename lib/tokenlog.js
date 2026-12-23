// Historique de la consommation en tokens (settings.usage.history, actif par défaut) : chaque appel au modèle ajoute ses
// compteurs au jour en cours. Des nombres seulement, jamais de texte : fonction, fournisseur, modèle, identifiant de
// conversation. Noté à la source (chatTurn de lib/providers.js, AcpClient.prompt de lib/acp.js), affiché par usage/usage.html.
//
// Stockage : une clé par mois, « tokenUsage-AAAA-MM » = { id: 'AAAA-MM-<appareil>', month, device, updatedAt, rows, convs }
//   rows  : { 'JJ|fonction|fournisseur|modèle': compteurs }      convs : { 'JJ|<id de conversation>': compteurs }
// Compteurs (absents = 0) : n appels, in entrée (cache compris), out sortie, hit lus en cache, put mis en cache,
//   think réflexion, est appels estimés (le fournisseur n'a rien rapporté), prem requêtes premium Copilot, et la
//   composition estimée de l'entrée (PARTS).
// Chaque ordinateur n'écrit que ses mois (clé « usageDevice ») : la synchronisation (dossier usage/ du dépôt) range ceux
// des autres dans « tokenUsageOthers » et ne peut donc écraser aucun compteur.
import { estimateTokens } from './usage.js';

export const KEEP_MONTHS = 36;
export const PARTS = { sys: 'Consignes et mémoire', tools: 'Outils de Mia proposés', chat: 'Messages échangés', ctx: 'Pages et pièces jointes', res: "Résultats d'outils", agent: "Agent local et connecteurs" };
const COUNTERS = ['n', 'in', 'out', 'hit', 'put', 'think', 'est', 'prem', ...Object.keys(PARTS)];
const IMAGE_TOKENS = 1500; // ordre de grandeur d'une image
const OTHERS = 'tokenUsageOthers';
const monthKey = (month) => `tokenUsage-${month}`;

/** Familles de fonctions (une couleur chacune dans le graphique, toujours la même). */
export const FAMILIES = { chat: 'Chat', skill: 'Skills', cr: 'Comptes rendus', todo: 'To-do', bg: 'Tâches de fond', other: 'Autres' };
const USES = {
  chat: ['Chat', 'chat'], inline: ['Bulle de sélection', 'chat'], compact: ['Compactage de conversation', 'chat'], discuss: ['Discussions Teams suivies', 'chat'],
  cr: ['Comptes rendus', 'cr'], todo: ['Mise à jour de la to-do', 'todo'], actions: ['Actions relevées dans les réunions', 'todo'],
  routine: ['Routines', 'bg'], watch: ['Pages surveillées', 'bg'], topics: ['Mes sujets', 'bg'],
  agenda: ["Lecture de l'agenda", 'bg'], meeting: ['Fiches de réunion', 'bg'], leads: ['Pistes pendant une réunion', 'bg'],
  translate: ['Traduction de pages', 'other'], catalog: ['Catalogues', 'other'], icon: ['Icônes dessinées', 'other'], fix: ['Tri de vos corrections', 'other'], test: ['Tests de connexion', 'other'],
};
export const useLabel = (use) => (use.startsWith('skill:') ? `/${use.slice(6)}` : USES[use]?.[0] || 'Autre');
export const familyOf = (use) => (use.startsWith('skill:') ? 'skill' : USES[use]?.[1] || 'other');
const ENGINES = { copilot: 'Copilot CLI', claude: 'Claude Code', anthropic: 'API Claude', models: 'GitHub Models', custom: 'Compatible OpenAI' };
export const engineLabel = (engine) => ENGINES[engine] || engine;

// ---------- Composition de l'entrée (estimée sur le texte) ----------

function contentTokens(content) {
  if (content == null) return { text: 0, images: 0 };
  if (typeof content === 'string') return { text: estimateTokens(content.length), images: 0 };
  if (!Array.isArray(content)) return { text: estimateTokens(JSON.stringify(content).length), images: 0 };
  const out = { text: 0, images: 0 };
  for (const p of content) if (p.type === 'text') out.text += estimateTokens((p.text || '').length); else out.images += IMAGE_TOKENS;
  return out;
}

/**
 * Tokens estimés de ce que Mia envoie, par nature. `ctx` : part (en tokens) des messages qui vient des pages et pièces
 * jointes, connue de l'appelant (contextTokens).
 */
export function messageParts(messages = [], tools = [], ctx = 0) {
  const parts = { sys: 0, tools: tools?.length ? estimateTokens(JSON.stringify(tools).length) : 0, chat: 0, ctx: 0, res: 0 };
  for (const m of messages) {
    const { text, images } = contentTokens(m.content);
    parts[m.role === 'system' ? 'sys' : m.role === 'tool' ? 'res' : 'chat'] += text + (m.tool_calls ? estimateTokens(JSON.stringify(m.tool_calls).length) : 0);
    parts.ctx += images;
  }
  const moved = Math.min(ctx, parts.chat);
  parts.chat -= moved; parts.ctx += moved;
  return parts;
}

/** Part des messages d'une conversation due au contexte joint : ce qui est envoyé (api) en plus du texte tapé, images exclues. */
export const contextTokens = (messages = []) => messages.filter((m) => m.role === 'user' && m.api)
  .reduce((n, m) => n + Math.max(0, contentTokens(m.api).text - estimateTokens(String(m.text || '').length)), 0);

/**
 * Répartit l'entrée comptée par le fournisseur selon la composition estimée. Agent local : ce que Mia n'a pas envoyé
 * (`used`, contexte annoncé par l'agent, moins ce qui vient de Mia) revient à l'agent.
 */
export function shareInput(parts, input, { agent = false, used = 0 } = {}) {
  const known = Object.values(parts).reduce((a, b) => a + b, 0);
  const all = agent ? { ...parts, agent: Math.max(0, (used || input) - known) } : { ...parts };
  const base = Object.values(all).reduce((a, b) => a + b, 0);
  if (!base || !input) return {};
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, Math.round((v / base) * input)]).filter(([, v]) => v));
}

// ---------- Écriture ----------

const pad = (n) => String(n).padStart(2, '0');
const localMonth = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
function add(cell = {}, more) {
  const out = { ...cell };
  for (const k of COUNTERS) if (more[k]) out[k] = Math.round(((out[k] || 0) + more[k]) * 100) / 100;
  return out;
}
let queue = Promise.resolve();
/** Une écriture à la fois, entre toutes les pages de Mia et le service worker. */
const exclusive = (fn) => (globalThis.navigator?.locks ? navigator.locks.request('mia-token-usage', fn) : (queue = queue.then(fn, fn)));

/**
 * Note un appel au modèle. Ne lève jamais d'erreur : un compteur manqué ne doit pas gêner une réponse.
 * @param {{use?: string, engine: string, model?: string, conv?: string, usage?: ?object, parts?: object, output?: string,
 *   agent?: boolean, used?: number, at?: number}} call  usage null : estimation (parts et texte de la réponse `output`)
 */
export async function recordUsage({ use = 'other', engine, model = '', conv = '', usage = null, parts = {}, output = '', agent = false, used = 0, at = Date.now() }) {
  try {
    const { settings, cliModels } = await chrome.storage.local.get(['settings', 'cliModels']);
    if (settings?.usage?.history === false) return;
    const reported = usage && (usage.input || usage.output) ? usage : null;
    const sent = Object.values(parts).reduce((a, b) => a + b, 0);
    const input = reported ? reported.input || 0 : Math.max(used, sent);
    const prem = engine === 'copilot' ? cliModels?.copilot?.find((m) => m.id === model)?.cost : 0;
    const cell = { n: 1, in: input, out: reported ? reported.output || 0 : estimateTokens(output.length), hit: reported?.cached, put: reported?.written,
      think: reported?.thought, est: reported ? 0 : 1, prem, ...shareInput(parts, input, { agent, used }) };
    const d = new Date(at);
    const month = localMonth(d);
    const clean = (s) => String(s || '').replace(/\|/g, '/');
    await exclusive(async () => {
      const key = monthKey(month);
      const store = await chrome.storage.local.get([key, 'usageDevice']);
      const device = store.usageDevice || crypto.randomUUID().slice(0, 8);
      const item = store[key] || { id: `${month}-${device}`, month, device, updatedAt: 0, rows: {}, convs: {} };
      const row = [pad(d.getDate()), clean(use), clean(engine), clean(model)].join('|');
      item.rows[row] = add(item.rows[row], cell);
      if (conv) { const c = `${pad(d.getDate())}|${clean(conv)}`; item.convs[c] = add(item.convs[c], { n: 1, in: cell.in, out: cell.out }); }
      item.updatedAt = Math.max(at, item.updatedAt + 1);
      await chrome.storage.local.set({ [key]: item, ...(store.usageDevice ? {} : { usageDevice: device }) });
    });
  } catch (e) { console.warn('Consommation non notée', e); }
}

// ---------- Lecture et synchronisation ----------

/** Les `count` derniers mois, du plus récent au plus ancien (AAAA-MM). */
export const lastMonths = (count, now = Date.now()) => { const d = new Date(now); return Array.from({ length: count }, (_, i) => localMonth(new Date(d.getFullYear(), d.getMonth() - i, 1))); };

/** Mois notés sur cet ordinateur, et ceux reçus des autres. */
export async function readUsage(now = Date.now()) {
  const keys = lastMonths(KEEP_MONTHS, now).map(monthKey);
  const store = await chrome.storage.local.get([...keys, OTHERS]);
  return { own: keys.map((k) => store[k]).filter(Boolean), others: store[OTHERS] || [] };
}
/** Pour la synchronisation : tous les mois gardés, de tous les ordinateurs. */
export async function usageToSync(now = Date.now()) { const { own, others } = await readUsage(now); return [...own, ...others]; }
/** Après la fusion : seuls les mois des autres ordinateurs sont écrits ici. */
export async function usageFromSync(items = []) {
  const { usageDevice, [OTHERS]: before = [] } = await chrome.storage.local.get(['usageDevice', OTHERS]);
  const others = items.filter((x) => x.device !== usageDevice);
  if (JSON.stringify(others) !== JSON.stringify(before)) await chrome.storage.local.set({ [OTHERS]: others });
}
/** Mois trop anciens pour être gardés dans le dépôt. */
export const keptMonths = (items = [], now = Date.now()) => { const oldest = lastMonths(KEEP_MONTHS, now).at(-1); return items.filter((x) => x.month >= oldest); };

// ---------- Périodes et totaux ----------

export const UNITS = { day: { label: 'Jour', count: 30 }, month: { label: 'Mois', count: 12 }, quarter: { label: 'Trimestre', count: 8 } };
const quarterOf = (iso) => `${iso.slice(0, 4)}-T${Math.ceil(Number(iso.slice(5, 7)) / 3)}`;
/** Période (jour, mois, trimestre) d'une date AAAA-MM-JJ. */
export const bucketOf = (iso, unit) => (unit === 'day' ? iso : unit === 'month' ? iso.slice(0, 7) : quarterOf(iso));

/** Dernières périodes, de la plus ancienne à la période en cours : [{ key, short, long }]. */
export function periods(unit, now = Date.now()) {
  const d = new Date(now);
  const fmt = (o, date) => new Intl.DateTimeFormat('fr-FR', o).format(date);
  return Array.from({ length: UNITS[unit].count }, (_, k) => {
    const i = UNITS[unit].count - 1 - k;
    if (unit === 'day') {
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
      return { key: `${localMonth(day)}-${pad(day.getDate())}`, short: fmt({ day: 'numeric', month: 'short' }, day), long: fmt({ weekday: 'long', day: 'numeric', month: 'long' }, day) };
    }
    if (unit === 'month') {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      return { key: localMonth(m), short: fmt({ month: 'short' }, m), long: fmt({ month: 'long', year: 'numeric' }, m) };
    }
    const q = new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3 - i * 3, 1);
    const n = q.getMonth() / 3 + 1;
    return { key: `${q.getFullYear()}-T${n}`, short: `T${n} ${String(q.getFullYear()).slice(2)}`, long: `${n === 1 ? '1er' : `${n}e`} trimestre ${q.getFullYear()}` };
  });
}

/** Lignes à plat : { bucket, use, family, engine, model, cell }, et conversations : { bucket, conv, cell }. */
export function flatten(items, unit) {
  const rows = []; const convs = [];
  for (const it of items) {
    for (const [key, cell] of Object.entries(it.rows || {})) {
      const [day, use, engine, model] = key.split('|');
      rows.push({ bucket: bucketOf(`${it.month}-${day}`, unit), use, family: familyOf(use), engine, model, cell });
    }
    for (const [key, cell] of Object.entries(it.convs || {})) convs.push({ bucket: bucketOf(`${it.month}-${key.slice(0, 2)}`, unit), conv: key.slice(3), cell });
  }
  return { rows, convs };
}

/** Premier jour compté (AAAA-MM-JJ), '' si rien. */
export const firstDay = (items) => items.flatMap((it) => Object.keys(it.rows || {}).map((k) => `${it.month}-${k.slice(0, 2)}`)).sort()[0] || '';
/** Agent local : une ligne compte des demandes (il enchaîne lui-même les appels, sans les dire) ; ailleurs, chaque appel au modèle. */
export const isAgent = (engine) => engine === 'copilot' || engine === 'claude';

export const total = (list) => list.reduce((acc, x) => add(acc, x.cell), {});
export const tokensOf = (cell = {}) => (cell.in || 0) + (cell.out || 0);
/** Regroupe et trie par consommation : [{ key, cell }]. */
export function groupBy(list, keyOf) {
  const map = new Map();
  for (const x of list) { const k = keyOf(x); map.set(k, add(map.get(k), x.cell)); }
  return [...map].map(([key, cell]) => ({ key, cell })).sort((a, b) => tokensOf(b.cell) - tokensOf(a.cell));
}

// ---------- Pistes d'économie ----------

const MIN_TOTAL = 50000; // en dessous, rien d'utile à dire
const HEAVY_CALL = 60000; // entrée moyenne par appel au-delà de laquelle une conversation est lourde
const TASK_OF = { cr: 'cr', actions: 'cr', todo: 'todo', topics: 'topics', leads: 'live' };

/**
 * Ce qui pèse et peut baisser, du plus gros enjeu au plus petit (3 au plus).
 * @returns {{ id: string, share: number, use?: string, conv?: string, model?: string, value?: number, settings?: string }[]}
 */
export function savings({ rows, convs }, settings = {}) {
  const all = total(rows);
  const sum = tokensOf(all);
  if (sum < MIN_TOTAL) return [];
  const input = all.in || 1;
  const tips = [];
  const part = (k) => (all[k] || 0) / input;
  const tip = (id, stake, more = {}) => tips.push({ id, stake, share: stake / sum, ...more });
  if (part('tools') >= 0.25) tip('tools', all.tools, { settings: 'services' });
  if (part('agent') >= 0.4) tip('agent', all.agent, { settings: 'model/mcp-list' });
  if (part('ctx') >= 0.35) tip('ctx', all.ctx);
  if (part('res') >= 0.35) tip('res', all.res);
  const heavy = groupBy(convs, (x) => x.conv).find((c) => c.cell.in / c.cell.n >= HEAVY_CALL && c.cell.in >= input * 0.15);
  if (heavy) tip('conv', heavy.cell.in, { conv: heavy.key, value: Math.round(heavy.cell.in / heavy.cell.n) });
  const bg = rows.filter((r) => r.family === 'bg');
  const bgSum = tokensOf(total(bg));
  if (bgSum >= sum * 0.25) tip('bg', bgSum, { use: groupBy(bg, (r) => r.use)[0].key });
  const task = groupBy(rows.filter((r) => TASK_OF[r.use]), (r) => r.use).find((g) => tokensOf(g.cell) >= sum * 0.2 && !settings.taskModels?.[TASK_OF[g.key]]?.[settings.provider]);
  if (task) tip('task', tokensOf(task.cell), { use: task.key, settings: 'model' });
  // Copilot facture des requêtes premium, pas des tokens : un modèle à fort multiplicateur pèse plus que la taille des messages.
  const costly = groupBy(rows.filter((r) => r.cell.prem), (r) => r.model).find((g) => g.cell.prem / g.cell.n > 1 && g.cell.prem >= all.prem * 0.5);
  if (costly) tip('premium', tokensOf(costly.cell), { model: costly.key, value: Math.round((costly.cell.prem / costly.cell.n) * 10) / 10, settings: 'model' });
  return tips.sort((a, b) => b.stake - a.stake).slice(0, 3);
}
