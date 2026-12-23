// Reconnaissance des voix : Mia apprend la voix d'une personne quand vous indiquez qui parle,
// puis attribue seule les prises de parole suivantes. Une empreinte vocale est une donnée
// biométrique : elles restent sur cet appareil (sauf dépôt GitHub privé de Mia, si cette option est
// cochée), ne sont jamais envoyées à un modèle, et s'effacent une à une dans les réglages.
import { locked } from './lock.js';

const MATCH = 0.45;  // similarité minimale pour reconnaître quelqu'un
const MARGIN = 0.08; // écart minimal avec la deuxième personne la plus proche
const MAX_SAMPLES = 40;
const MATCH_ALL = 0.55;  // parmi toutes les voix apprises (aucun participant indiqué) : plus exigeant
const MARGIN_ALL = 0.12;

export const getVoices = async () => (await chrome.storage.local.get('voices')).voices || {};

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const unit = (v) => { const n = Math.sqrt(dot(v, v)) || 1; return v.map((x) => x / n); };

/**
 * Qui parle ? Compare l'empreinte aux voix apprises des personnes de `names`. `strict` : parmi beaucoup de voix
 * (aucun participant indiqué), seuils relevés pour limiter les confusions.
 * @returns {{name: string, score: number} | null} null si personne ne ressort nettement
 */
export function identify(emb, voices, names, { strict = false } = {}) {
  const ranked = names.filter((n) => voices[n]).map((name) => ({ name, score: dot(emb, voices[name].vec) })).sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  const [match, margin] = strict ? [MATCH_ALL, MARGIN_ALL] : [MATCH, MARGIN];
  return best && best.score >= match && best.score - (second?.score ?? -1) >= margin ? best : null;
}

/** Ajoute un échantillon à la voix d'une personne (moyenne des empreintes, plafonnée pour rester adaptable). */
export const learnVoice = locked(async (name, emb) => {
  const voices = await getVoices();
  const known = voices[name];
  const n = Math.min(known?.n || 0, MAX_SAMPLES - 1);
  voices[name] = { vec: unit(known ? known.vec.map((x, i) => (x * n + emb[i]) / (n + 1)) : emb).map((x) => Math.round(x * 1e4) / 1e4), n: n + 1, at: Date.now() };
  await chrome.storage.local.set({ voices });
});

export const forgetVoice = locked(async (name) => {
  const voices = await getVoices();
  delete voices[name];
  // Trace de l'oubli, pour qu'une synchronisation (dépôt GitHub) ne la fasse pas revenir.
  const { tombstones = {} } = await chrome.storage.local.get('tombstones');
  await chrome.storage.local.set({ voices, tombstones: { ...tombstones, [`voice:${name}`]: Date.now() } });
});

/**
 * Renomme une voix (faute de frappe…). Si `to` a déjà une voix, les deux sont fusionnées, pondérées
 * par leur nombre d'échantillons. @returns {'renamed' | 'merged' | 'unchanged'}
 */
export const renameVoice = locked(async (from, to) => {
  to = to.trim();
  const voices = await getVoices();
  if (!to || to === from || !voices[from]) return 'unchanged';
  const a = voices[from]; const b = voices[to];
  delete voices[from];
  if (b) {
    const n = Math.min(a.n + b.n, MAX_SAMPLES);
    voices[to] = { vec: unit(a.vec.map((x, i) => x * a.n + b.vec[i] * b.n)).map((x) => Math.round(x * 1e4) / 1e4), n, at: Date.now() };
  } else voices[to] = { ...a, at: Date.now() }; // date du jour : la trace d'un ancien oubli de ce nom ne l'efface pas
  // Trace de l'ancien nom, pour qu'une synchronisation (dépôt GitHub) ne le fasse pas revenir.
  const { tombstones = {} } = await chrome.storage.local.get('tombstones');
  await chrome.storage.local.set({ voices, tombstones: { ...tombstones, [`voice:${from}`]: Date.now() } });
  return b ? 'merged' : 'renamed';
});

/** Exporte les voix apprises (données biométriques locales) pour les transférer vers une autre instance. */
export async function exportVoices() {
  return { kind: 'mia-voices', version: 1, exportedAt: Date.now(), voices: await getVoices() };
}

/**
 * Importe des voix depuis un export. Une voix absente est ajoutée ; une voix de même nom est fusionnée
 * (moyenne pondérée par le nombre d'échantillons). Les embeddings restent locaux. @returns {{added, merged}}
 */
export const importVoices = locked(async (data) => {
  const incoming = data && data.voices && typeof data.voices === 'object' ? data.voices : (data && typeof data === 'object' ? data : null);
  if (!incoming) throw new Error('Fichier de voix illisible.');
  const voices = await getVoices();
  let added = 0; let merged = 0;
  for (const [name, v] of Object.entries(incoming)) {
    if (!v || !Array.isArray(v.vec) || !v.vec.length) continue;
    const n = Math.max(1, Math.round(v.n || 1));
    const b = voices[name];
    if (!b) { voices[name] = { vec: unit(v.vec).map((x) => Math.round(x * 1e4) / 1e4), n: Math.min(n, MAX_SAMPLES), at: Date.now() }; added++; }
    else {
      const total = Math.min(b.n + n, MAX_SAMPLES);
      voices[name] = { vec: unit(b.vec.map((x, i) => x * b.n + (v.vec[i] || 0) * n)).map((x) => Math.round(x * 1e4) / 1e4), n: total, at: Date.now() };
      merged++;
    }
  }
  await chrome.storage.local.set({ voices });
  return { added, merged };
});
