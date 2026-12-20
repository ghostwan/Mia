// Ce que Mia a envoyé au modèle pour une réponse (expérimental, settings.experimental.requestView) : consignes,
// historique, contexte joint, outils proposés, appels d'outils et leurs résultats. Gardé sur cet ordinateur seulement
// (clé locale requestLogs, hors synchronisation : elle contient le texte des pages lues), pour les dernières réponses.
const KEY = 'requestLogs';
const MAX_LOGS = 30;
const MAX_TEXT = 60000; // caractères gardés par texte (page longue, résultat d'outil)

const clip = (s) => {
  const t = String(s ?? '');
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n… (${t.length - MAX_TEXT} caractères de plus, non gardés ici)` : t;
};

/** Contenu d'un message (texte, ou parties texte et images) en texte lisible. */
export function contentText(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p.type === 'text' ? p.text : p.type === 'image_url' || p.type === 'image' ? '[image jointe]' : `[${p.type || 'contenu'}]`)).join('\n');
  return JSON.stringify(content);
}

/** Messages envoyés à l'API (system, user, assistant avec appels d'outils, tool) en entrées lisibles. */
export function apiMessages(messages = []) {
  return messages.map((m) => ({
    role: m.role,
    text: clip(contentText(m.content)),
    ...(m.tool_calls?.length ? { calls: m.tool_calls.map((c) => `${c.function?.name} ${c.function?.arguments || ''}`) } : {}),
  }));
}

/** Outils proposés au modèle : nom et description. */
export const toolList = (defs = []) => defs.map((d) => ({ name: d.function?.name || d.name, description: d.function?.description || d.description || '' }));

export async function saveRequestLog(id, record) {
  const { [KEY]: logs = {} } = await chrome.storage.local.get(KEY);
  logs[id] = { ...record, at: Date.now() };
  const keep = Object.entries(logs).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_LOGS);
  await chrome.storage.local.set({ [KEY]: Object.fromEntries(keep) });
}

export async function getRequestLog(id) {
  const { [KEY]: logs = {} } = await chrome.storage.local.get(KEY);
  return logs[id] || null;
}

export { clip as clipLog };
