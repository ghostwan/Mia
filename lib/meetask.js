// Questions posées à Mia pendant une réunion (choisi pour chaque transcription, dans l'enregistreur) : repérage dans
// la transcription en direct (« Mia, … »), contexte des dernières minutes, texte à lire à voix haute et choix
// d'une voix de synthèse locale. Fonctions pures, testées dans tests/unit/meetask.mjs.

import { stripStyles } from './markdown.js';

export const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Distance d'édition bornée (noms mal transcrits : « Mya » pour « Mia »). */
function near(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 3) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const j = (s, t) => s.slice(i + 1) === t.slice(i + 1) || s.slice(i + 1) === t.slice(i) || s.slice(i) === t.slice(i + 1);
  return j(a, b);
}

// Demandes de tâche : gardées pour le compte rendu (« rappelle-moi de… »), Mia en accuse seulement réception.
const TODO_RE = /^(rappelle|ajoute|note[sz]?\b|n'oublie|noublie|cree une tache|mets? (ca |le |la )?dans (ma|la) (liste|to-?do)|pense a me)/;

/**
 * Phrase transcrite adressée à Mia ? `names` : noms réglés (« Mia, Jarvis »).
 * @returns {null | {kind: 'ask'|'todo'|'name', question: string}} « name » : le nom seul, la question suit.
 */
export function parseAsk(text, names) {
  const raw = String(text || '').trim();
  // Mots séparés par des espaces ou des traits d'union (« Jean-Louis » transcrit « Jean Louis »).
  const words = [...raw.matchAll(/[^\s-]+/g)];
  const list = names.map((n) => n.trim()).filter(Boolean);
  for (let at = 0; at < words.length; at++) {
    // En cours de prise de parole : au début d'une phrase, ou en interpellation (« Attends, Mia, cherche… »).
    const before = at ? words[at - 1][0].at(-1) : '.';
    if (!/[.!?…,]/.test(before)) continue;
    for (const name of list) {
      const n = name.split(/[\s-]+/).length;
      if (words.length < at + n) continue;
      const said = words.slice(at, at + n).map((w) => w[0]).join(' ');
      const head = fold(said).replace(/[^a-z' ]/g, '').trim();
      const target = fold(name).replace(/-/g, ' ');
      // Le nom mal transcrit n'est toléré qu'en tête ; ailleurs il doit être exact, et suivi d'une virgule après une virgule.
      if (at ? head !== target || (before === ',' && !/[,:]$/.test(said)) : !near(head, target)) continue;
      const last = words[at + n - 1];
      const question = raw.slice(last.index + last[0].length).replace(/^[\s,.:;!?-]+/, '').trim();
      if (question.split(/\s+/).filter(Boolean).length < 2) return { kind: 'name', question };
      return { kind: TODO_RE.test(fold(question)) ? 'todo' : 'ask', question };
    }
  }
  return null;
}

/** Transcription des `minutes` dernières minutes (segments { t (s), speaker, text }), une réplique par ligne. */
export function recentTranscript(segments, nowSec, minutes = 10) {
  const from = nowSec - minutes * 60;
  return segments.filter((s) => s.t >= from && s.text).map((s) => `${s.speaker ? `${s.speaker} : ` : ''}${s.text}`).join('\n');
}

/** Demande envoyée au chat de Mia : la question, et la consigne de réponse adaptée au mode. */
export function askPrompt(question, { voice }) {
  return [
    `Question posée à voix haute pendant une réunion en cours (transcription automatique, des mots peuvent être mal reconnus) : « ${question} »`,
    'La transcription des dernières minutes de la réunion est jointe pour le contexte. Cherche si besoin, comme pour une question tapée.',
    voice
      ? 'Ta réponse sera lue à voix haute : commence par une ou deux phrases courtes, sans Markdown, sans liste ni lien, qui répondent directement. Le détail éventuel vient après une ligne vide.'
      : 'Réponds succinctement.',
  ].join('\n');
}

/** Réponse entière en texte lisible : sans Markdown, code, images ni adresses ; découpée en morceaux de ~220
 *  caractères aux fins de phrase (Chrome coupe les énoncés trop longs). */
export function speechChunks(markdown, max = 220) {
  const text = stripStyles(markdown)
    .replace(/```[\s\S]*?```/g, ' (bloc de code) ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*\|?\s*:?-{2,}.*$/gm, '')
    .replace(/[*_`#>~]/g, '')
    .replace(/\|/g, ' ')
    .replace(/^\s*([-•]|\d+[.)])\s+/gm, '')
    .replace(/\s*\n\s*/g, '. ')
    .replace(/(\.\s*){2,}/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  const out = [];
  let cur = '';
  for (const sentence of text.match(/[^.!?…]+[.!?…]*\s*/g) || []) {
    if ((cur + sentence).length > max && cur) { out.push(cur.trim()); cur = ''; }
    cur += sentence;
    while (cur.length > max) { const cut = cur.lastIndexOf(' ', max) > 40 ? cur.lastIndexOf(' ', max) : max; out.push(cur.slice(0, cut).trim()); cur = cur.slice(cut); }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((c) => /\w/.test(c));
}

/** Texte à lire : le premier paragraphe de la réponse, sans Markdown, borné à ~320 caractères. */
export function speakable(markdown) {
  const first = stripStyles(markdown).replace(/```[\s\S]*?```/g, ' ').split(/\n\s*\n/).map((p) => p.trim()).find(Boolean) || '';
  let s = first
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>|~]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > 320) s = `${s.slice(0, 320).replace(/[,;:]?\s+\S*$/, '')}…`;
  return s;
}

// Voix féminines connues (macOS, Windows, Linux), et marques de qualité des voix « naturelles ».
const FEMALE = /\b(audrey|aurelie|amelie|marie|julie|hortense|denise|celine|lea|chantal|virginie|sylvie|joana|eloise|vivienne|ariane|clara|elsa|samantha|karen|moira|tessa|serena|zira|aria|jenny|libby|female|femme|f\d)\b/;
const QUALITY = [/premium/, /enhanced|ameliore/, /natural|naturel|neural/];

/** Note d'une voix : qualité d'abord (Premium, Enhanced, Natural), puis voix féminine, puis voix par défaut. */
function score(v) {
  const name = fold(v.name);
  const q = QUALITY.findIndex((re) => re.test(name));
  return (q < 0 ? 0 : 30 - q * 10) + (FEMALE.test(name) ? 5 : 0) + (v.default ? 1 : 0);
}

/**
 * Voix de synthèse locale (aucune voix en ligne : le texte ne doit pas partir chez un tiers), de la langue voulue :
 * celle choisie dans les réglages (`preferred`, nom de la voix) si elle existe, sinon la plus naturelle, de
 * préférence féminine. `voices` : speechSynthesis.getVoices().
 */
export function pickVoice(voices, lang = 'fr', preferred = '') {
  const local = (voices || []).filter((v) => v.localService);
  const chosen = preferred && local.find((v) => v.name === preferred);
  if (chosen) return chosen;
  const base = lang.toLowerCase().split('-')[0];
  const same = local.filter((v) => v.lang?.toLowerCase().startsWith(base));
  return same.sort((a, b) => score(b) - score(a))[0] || null;
}

/** Voix locales d'une langue, de la plus naturelle à la moins naturelle (liste des réglages). */
export function localVoices(voices, lang = 'fr') {
  const base = lang.toLowerCase().split('-')[0];
  return (voices || []).filter((v) => v.localService && v.lang?.toLowerCase().startsWith(base)).sort((a, b) => score(b) - score(a));
}

/** Réglages de lecture : un peu plus lent et plus doux que la voix brute. */
export const VOICE_TUNING = { rate: 0.95, pitch: 1.05 };
