// Lexique de transcription : vos termes (projets, acronymes, noms) et ce que le moteur de transcription écrit à la place
// (« ZIA » ← « ZI », « zi a », « the eye »). Appliqué aux nouvelles transcriptions et à ce que Mia relit ou cherche dans
// les anciennes : le moteur n'a pas à être changé, et un lexique complété plus tard corrige aussi l'existant.
// Format d'édition, une ligne par terme : « ZIA = ZI, zi a, the eye » ; sans « = », le terme sert seulement à rétablir sa casse.

export const LEXICON_MAX = 500;
const VARIANT_MAX = 60;

/** Texte d'édition → entrées [{ term, variants: [] }]. Les lignes vides et celles qui commencent par # sont ignorées. */
export function parseLexicon(text = '') {
  const entries = [];
  const seen = new Set();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [head, ...rest] = line.split('=');
    const term = head.trim();
    if (!term || term.length > VARIANT_MAX || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    const variants = [...new Set(rest.join('=').split(/[,;|]/).map((v) => v.trim()).filter((v) => v && v.length <= VARIANT_MAX && v.toLowerCase() !== term.toLowerCase()))];
    entries.push({ term, variants });
    if (entries.length >= LEXICON_MAX) break;
  }
  return entries;
}

export const formatLexicon = (entries = []) => entries.map((e) => (e.variants?.length ? `${e.term} = ${e.variants.join(', ')}` : e.term)).join('\n');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ');
const compiled = new WeakMap();

/** Remplaçant prêt à l'emploi pour un lexique ({ enabled, entries }) ; rend un texte inchangé si le lexique est vide ou désactivé. */
export function compileLexicon(lexicon) {
  if (!lexicon || lexicon.enabled === false || !lexicon.entries?.length) return (text) => text;
  if (compiled.has(lexicon)) return compiled.get(lexicon);
  const map = new Map();
  for (const { term, variants = [] } of lexicon.entries) {
    for (const v of [term, ...variants]) if (v && !map.has(norm(v))) map.set(norm(v), term);
  }
  // Les plus longues d'abord : « zi a » l'emporte sur « zi ».
  const alts = [...map.keys()].sort((a, b) => b.length - a.length).map((v) => esc(v).replace(/ /g, '\\s+'));
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  const fn = (text) => (text ? String(text).replace(re, (m) => map.get(norm(m)) ?? m) : text);
  compiled.set(lexicon, fn);
  return fn;
}

export const applyLexicon = (text, lexicon) => compileLexicon(lexicon)(text);

/** Réunion dont les prises de parole sont corrigées (copie ; la réunion stockée n'est pas modifiée). */
export function correctMeeting(meeting, lexicon) {
  const fix = compileLexicon(lexicon);
  return { ...meeting, segments: (meeting.segments || []).map((s) => (s.text ? { ...s, text: fix(s.text) } : s)) };
}

// ---------- Apprentissage depuis une correction ----------

const clean = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const key = (w) => clean(w).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = (s) => String(s || '').split(/\s+/).filter((w) => key(w));

/**
 * Ce que l'utilisateur a corrigé dans une prise de parole : les passages remplacés (de 1 à `maxWords` mots de chaque côté),
 * sous la forme { variant, term } (« ZI » → « ZIA »). Un mot seulement ajouté ou retiré, ou une ponctuation changée, n'apprend rien.
 */
export function learnVariants(before, after, { maxWords = 4 } = {}) {
  const a = words(before), b = words(after);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    lcs[i][j] = key(a[i]) === key(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out = [];
  let i = 0, j = 0, del = [], ins = [];
  const flush = () => {
    if (del.length && ins.length && del.length <= maxWords && ins.length <= maxWords) {
      const variant = clean(del.join(' ')), term = clean(ins.join(' '));
      if (variant && term && variant !== term) out.push({ variant, term });
    }
    del = []; ins = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && key(a[i]) === key(b[j])) {
      // Même mot : seule la casse peut avoir changé (« jira » → « Jira »).
      if (clean(a[i]) !== clean(b[j]) && !del.length && !ins.length) out.push({ variant: clean(a[i]), term: clean(b[j]) });
      flush(); i++; j++;
    } else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) ins.push(b[j++]);
    else del.push(a[i++]);
  }
  flush();
  return out;
}

/** Le lexique avec « variant » → « term » en plus (variante ajoutée au terme existant, ou nouveau terme). */
export function addToLexicon(lexicon, { variant, term }) {
  const entries = (lexicon?.entries || []).map((e) => ({ ...e, variants: [...(e.variants || [])] }));
  let entry = entries.find((e) => e.term.toLowerCase() === term.toLowerCase());
  if (!entry) {
    if (entries.length >= LEXICON_MAX) return { enabled: lexicon?.enabled !== false, entries };
    entry = { term, variants: [] };
    entries.push(entry);
  }
  if (variant && variant.toLowerCase() !== term.toLowerCase() && !entry.variants.some((v) => v.toLowerCase() === variant.toLowerCase())) entry.variants.push(variant);
  return { enabled: lexicon?.enabled !== false, entries };
}

/** Nombre de prises de parole qui contiennent « variant » (mot entier) : combien de remplacements le lexique ferait. */
export function occurrences(texts, variant) {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${esc(variant).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'iu');
  return texts.filter((t) => re.test(t)).length;
}
