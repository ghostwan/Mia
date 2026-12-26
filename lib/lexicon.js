// Lexique de transcription : vos termes (projets, acronymes, noms) et ce que le moteur de transcription écrit à la place
// (« ZHA » ← « ZH », « zh a », « the hache »). Appliqué aux nouvelles transcriptions et à ce que Mia relit ou cherche dans
// les anciennes : le moteur n'a pas à être changé, et un lexique complété plus tard corrige aussi l'existant.
// Format d'édition, une ligne par terme : « ZHA = ZH, zh a, the hache » ; sans « = », le terme sert seulement à rétablir sa casse.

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
  // Les plus longues d'abord : « zh a » l'emporte sur « zh ».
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

// « + », « & » et « @ » font partie des noms (« Home + », « Canal+ ») ; le reste autour d'un mot est de la ponctuation.
const clean = (w) => w.replace(/^[^\p{L}\p{N}+&@]+|[^\p{L}\p{N}+&@]+$/gu, '');
const key = (w) => clean(w).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = (s) => String(s || '').split(/\s+/).filter((w) => key(w));

/**
 * Ce que l'utilisateur a corrigé dans une prise de parole : les passages remplacés (de 1 à `maxWords` mots de chaque côté),
 * sous la forme { variant, term } (« ZH » → « ZHA »). Un mot seulement ajouté ou retiré, ou une ponctuation changée, n'apprend rien.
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

const same = (a, b) => norm(a) === norm(b);

/**
 * Le lexique avec « variant » → « term » en plus (variante ajoutée au terme existant, ou nouveau terme). La dernière
 * correction l'emporte : « variant » n'est plus ni un terme (ses variantes suivent le nouveau) ni la variante d'un autre.
 */
export function addToLexicon(lexicon, { variant, term }) {
  let entries = (lexicon?.entries || []).map((e) => ({ ...e, variants: [...(e.variants || [])] }));
  let moved = [];
  if (variant && same(variant, term)) { const e = entries.find((x) => same(x.term, term)); if (e) e.term = term; }
  else if (variant) {
    moved = entries.filter((e) => same(e.term, variant)).flatMap((e) => e.variants).filter((v) => !same(v, term));
    entries = entries.filter((e) => !same(e.term, variant));
    for (const e of entries) if (!same(e.term, term)) e.variants = e.variants.filter((v) => !same(v, variant));
  }
  let entry = entries.find((e) => e.term.toLowerCase() === term.toLowerCase());
  if (!entry) {
    if (entries.length >= LEXICON_MAX) return { enabled: lexicon?.enabled !== false, entries };
    entry = { term, variants: [] };
    entries.push(entry);
  }
  if (variant && variant.toLowerCase() !== term.toLowerCase() && !entry.variants.some((v) => v.toLowerCase() === variant.toLowerCase())) entry.variants.push(variant);
  for (const v of moved) if (!entry.variants.some((x) => same(x, v))) entry.variants.push(v);
  return { enabled: lexicon?.enabled !== false, entries };
}

/** Le lexique sans « variant » → « term » (annule addToLexicon) ; un terme resté sans variante est retiré s'il venait d'être créé (`created`). */
export function removeFromLexicon(lexicon, { variant, term, created }) {
  const entries = (lexicon?.entries || []).map((e) => (same(e.term, term) ? { ...e, variants: (e.variants || []).filter((v) => !same(v, variant)) } : e))
    .filter((e) => !(created && same(e.term, term) && !e.variants?.length));
  return { enabled: lexicon?.enabled !== false, entries };
}

// Mots courants : les corriger une fois (« Mia sont » → « ont ») ne dit rien des autres transcriptions.
const COMMON = new Set(`a ai as au aux avait avec avez avons bien c ca car ce cela ces cet cette ceux chez comme d dans de deja depuis des dire dit
  doit donc du elle elles en encore entre es est et etait ete etes etre eu eux faire fait faut hier ici il ils j je l la le les leur leurs lui m ma mais me
  meme mes moi moins mon n ne ni non nos notre nous on ont ou oui par pas peu peut plus pour pourquoi qu quand que quel quelle qui quoi s sa sans se sera
  ses si son sont sous suis sur t ta te tes toi ton tous tout toute toutes tres tu un une va vers vont vos votre vous y
  lundi mardi mercredi jeudi vendredi samedi dimanche demain matin soir janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre
  the an and are at be but by do for from has have he her his i in is it its my no not of or our she so that their they this to was we were will with you your`.split(/\s+/));
const ELISION = /^(?:[cdjlmnst]|qu)['’](?=\p{L})/iu;

/** Nombre de lettres à changer pour passer de `a` à `b`. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) row = row.reduce((r, _, j) => [...r, j ? Math.min(r[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : i], []);
  return row[b.length];
}
const ENDING = /^(?:|e|s|x|t|r|z|es|ee|ees|er|ez|nt|ent)$/;
/** Mêmes mots, à l'accord ou à l'accent près (« le jour » → « les jours »). */
export function inflected(before, after) {
  const a = words(before).map(key), b = words(after).map(key);
  return a.length === b.length && a.every((w, i) => {
    let n = 0; while (n < w.length && w[n] === b[i][n]) n++;
    return n > 0 && ENDING.test(w.slice(n)) && ENDING.test(b[i].slice(n));
  });
}

const squash = (s) => words(s).map(key).join('');
const isClear = ({ variant, term }) => {
  const [a, b] = [squash(variant), squash(term)];
  if (/[+&@]/.test(variant + term)) return false;
  return a === b || (!/[\p{Lu}\d]/u.test(variant + term) && distance(a, b) / Math.max(a.length, b.length) <= 0.34);
};

/**
 * Ce que des corrections faites dans un texte apprennent au lexique, sans rien demander : [{ variant, term, clear }]. Le lexique
 * remplace partout, donc seules les vraies erreurs d'écriture ou d'écoute y entrent : un nom propre, un sigle, un terme, ou
 * un mot mal orthographié. Un mot courant, une date, un accord (« valide » → « validé »), un autre mot (« optimiste » →
 * « pessimiste ») ou une personne remplacée par une autre (`names` : noms connus) ne changent que le texte corrigé.
 * `clear` : écriture seule en cause, sans doute possible (faute, accent, casse, espace) ; sinon le modèle tranche (fixsort.js).
 * `whole` : { variant, term } si l'utilisateur a sélectionné une expression et l'a réécrite.
 */
export function learnFixes(before, after, { lexicon, names = [], whole } = {}) {
  const people = new Set(names.flatMap((n) => [n, ...String(n).split(/\s+/)]).map(key));
  // Expression remplacée d'un bloc : retenue entière (« OmniPlus Security » → « Home + Security »), pas seulement le mot qui diffère.
  const pair = whole && { variant: clean(whole.variant.trim()), term: clean(whole.term.trim()) };
  const short = (t) => words(t).length > 0 && words(t).length <= 4;
  const found = pair && short(pair.variant) && short(pair.term) ? [pair] : learnVariants(before, after);
  return found.map(({ variant, term }) => (ELISION.test(variant) && ELISION.test(term)
    ? { variant: variant.replace(ELISION, ''), term: term.replace(ELISION, '') } : { variant, term })).map((f) => ({ ...f, clear: isClear(f) })).filter(({ variant, term }) => {
    if (!variant || !term || variant === term || /[=,;|#]/.test(variant + term) || Math.max(variant.length, term.length) > VARIANT_MAX) return false;
    if (applyLexicon(variant, { ...lexicon, enabled: true }) === term) return false; // déjà retenu
    if (!words(variant).some((w) => /\p{L}/u.test(w) && !COMMON.has(key(w))) || words(term).every((w) => COMMON.has(key(w)))) return false;
    const [a, b] = [key(variant), key(term)];
    const gap = distance(a, b) / Math.max(a.length, b.length);
    if ((people.has(a) || (lexicon?.entries || []).some((e) => same(e.term, variant))) && gap > 0.34) return false;
    // Majuscule qui n'est pas celle d'un début de phrase : nom propre ou sigle.
    const at = after.indexOf(term);
    const opening = /(?:^|[.!?:…]\s+)[«"“(\s]*$/.test(after.slice(0, at));
    if (/\p{Lu}/u.test(opening ? term.slice(1) : term)) return true;
    if (/\p{Lu}/u.test(term)) return a !== b && gap <= 0.5 && /^\p{Lu}/u.test(variant);
    return !inflected(variant, term) && gap <= 0.34;
  });
}

/** Nombre de prises de parole qui contiennent « variant » (mot entier) : combien de remplacements le lexique ferait. */
export function occurrences(texts, variant) {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${esc(variant).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'iu');
  return texts.filter((t) => re.test(t)).length;
}
