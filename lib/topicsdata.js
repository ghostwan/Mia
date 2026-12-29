// Suivi de sujets : parties pures (sans accès à chrome ni aux outils), utilisables par la synchronisation (lib/githubsync.js).

/**
 * Étapes d'un sujet, dans l'ordre (la barre de « Mes sujets ») : les siennes (topic.steps, choisies par Mia au premier passage,
 * puis stables), à défaut celles d'un développement (sujets d'avant). « bloqué » : anciennes fiches ; c'est maintenant une alerte.
 */
export const STEPS = ['faisabilité', 'conception', 'implémentation', 'recette', 'livré'];
export const stepsOf = (topic) => (topic?.steps?.length >= 2 ? topic.steps : STEPS);
/** Usage de ce profil Chrome pour les sujets (réglage topicsCadre, jamais synchronisé) : 'pro' (défaut) ou 'perso'. */
export const cadreOf = (settings) => (settings?.topicsCadre === 'perso' ? 'perso' : 'pro');
/** Sujet de ce profil ? Un même dépôt peut servir aux deux ; un sujet d'avant, sans `cadre`, est du profil où l'on est. */
export const isMine = (topic, settings) => !topic.cadre || topic.cadre === cadreOf(settings);
/** Étapes proposées (liste ou réponse JSON du modèle), nettoyées ; null si elles ne conviennent pas (3 à 6, distinctes). */
export function parseSteps(v) {
  const raw = Array.isArray(v) ? v : v?.etapes;
  const steps = arr(raw).map((s) => str(s, 24)).filter((s, i, all) => s && all.findIndex((x) => fold(x) === fold(s)) === i);
  return steps.length >= 3 && steps.length <= 6 ? steps : null;
}
export const list = (text) => String(text || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, n = 400) => String(v ?? '').trim().slice(0, n);
/** Lien d'une source : http(s) ou « mia-meeting:<id> » (réunion enregistrée) ; '' sinon (champ absent des anciennes fiches). */
const link = (v) => { const u = str(v, 600); return /^(https?:\/\/|mia-meeting:[\w-]+$)/.test(u) ? u : ''; };
const item = (x) => ({ qui: str(x?.qui, 80), quoi: str(x?.quoi), depuis: str(x?.depuis, 20), source: str(x?.source, 200), url: link(x?.url), deduit: !!x?.deduit });

/** Fiche normalisée d'après la réponse du modèle (JSON, éventuellement entouré de texte ou de ```) ; null si illisible. */
export function parseFiche(text, steps) {
  const d = parseAnswer(text);
  return d && normalizeFiche(d, steps);
}
export function parseAnswer(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let d;
  try { d = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  return d && typeof d === 'object' ? d : null;
}

/** Rubriques de liste d'une fiche, et le champ qui porte le texte de chaque élément. */
export const SECTIONS = { attendu: 'quoi', j_attends: 'quoi', avancement: 'volet', decisions: 'texte', bloquants: 'texte' };
const ITEM = {
  attendu: item, j_attends: item,
  avancement: (x) => ({ volet: str(x?.volet, 120), niveau: str(x?.niveau, 40), responsable: str(x?.responsable, 80), source: str(x?.source, 200), url: link(x?.url), deduit: !!x?.deduit }),
  decisions: (x) => ({ texte: str(x?.texte), date: str(x?.date, 20), source: str(x?.source, 200), url: link(x?.url) }),
  bloquants: (x) => ({ texte: str(x?.texte), depuis: str(x?.depuis, 20), source: str(x?.source, 200), url: link(x?.url), deduit: !!x?.deduit }),
};
/** Élément d'une rubrique, normalisé (null s'il est vide). */
export function normalizeItem(section, x) {
  const v = ITEM[section]?.(x);
  return v && v[SECTIONS[section]] ? v : null;
}

/** Fiche normalisée d'après un objet (réponse du modèle ou fiche corrigée). */
export function normalizeFiche(d = {}, steps = STEPS) {
  const etat = [...steps, 'bloqué'].find((s) => fold(s) === fold(str(d.etat, 30))) || 'inconnu';
  return {
    etat,
    resume: str(d.resume, 700),
    ...Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, arr(d[k]).map((x) => normalizeItem(k, x)).filter(Boolean)])),
    consulte: str(d.consulte, 600),
  };
}

// ---------- Attentes marquées faites par l'utilisateur ----------
// topic.done : [{ kind: 'attendu' | 'j_attends' | 'bloquants', qui, quoi, at }] (champ facultatif, absent = rien de marqué). Une ligne
// marquée faite disparaît de la vue et du Markdown, y compris quand une actualisation la reformule à peine.
const words = (s) => new Set(fold(s).split(/[^a-z0-9#]+/).filter((w) => w.length > 2));
function close(a, b) {
  const x = words(a); const y = words(b);
  if (!x.size || !y.size) return fold(a).trim() === fold(b).trim();
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size) >= 0.8 && common / Math.max(x.size, y.size) >= 0.6;
}
const sameWho = (a, b) => { const x = fold(a).split(/\s+/)[0]; const y = fold(b).split(/\s+/)[0]; return !x || !y || x === y; };
/** Une attente du sujet est-elle marquée faite ? */
export const isDone = (topic, kind, x) => (topic?.done || []).some((d) => d.kind === kind && sameWho(d.qui, x.qui) && close(d.quoi, x[SECTIONS[kind]]));
/** Fiche du sujet sans les attentes marquées faites (null sans fiche). */
export function visibleFiche(topic) {
  const f = topic?.fiche?.data;
  if (!f) return null;
  return { ...f, attendu: f.attendu.filter((x) => !isDone(topic, 'attendu', x)), j_attends: f.j_attends.filter((x) => !isDone(topic, 'j_attends', x)), bloquants: f.bloquants.filter((x) => !isDone(topic, 'bloquants', x)) };
}

/** Copie lisible d'un sujet (Markdown) : GitHub Mobile, clients Copilot. */
export function topicToMarkdown(t) {
  const f = visibleFiche(t);
  const when = t.fiche?.at ? new Date(t.fiche.at).toISOString().slice(0, 10) : '—';
  const src = (x) => (x.source ? ` _(${x.url && /^https?:/.test(x.url) ? `[${x.source}](${x.url})` : x.source})_` : '');
  const flag = (x) => (x.deduit ? ' ⚠️ à confirmer' : '');
  const lines = [`# ${t.name}`, '', `État : **${f?.etat || 'inconnu'}** · mis à jour le ${when}`, ''];
  if (!f) return `${lines.join('\n')}${t.fiche?.text || '(pas encore de fiche)'}\n`;
  if (f.resume) lines.push(f.resume, '');
  const block = (title, rows) => { if (rows.length) lines.push(`## ${title}`, ...rows, ''); };
  block('On m\'attend', f.attendu.map((x) => `- **${x.qui || '?'}** : ${x.quoi}${x.depuis ? ` (depuis ${x.depuis})` : ''}${flag(x)}${src(x)}`));
  block('J\'attends', f.j_attends.map((x) => `- **${x.qui || '?'}** : ${x.quoi}${x.depuis ? ` (depuis ${x.depuis})` : ''}${flag(x)}${src(x)}`));
  block('Avancement', f.avancement.map((x) => `- ${x.volet} : ${x.niveau || '?'}${x.responsable ? ` — ${x.responsable}` : ''}${flag(x)}${src(x)}`));
  block('Décisions', f.decisions.map((x) => `- ${x.date ? `${x.date} : ` : ''}${x.texte}${src(x)}`));
  block('Blocages', f.bloquants.map((x) => `- ${x.texte}${x.depuis ? ` (depuis ${x.depuis})` : ''}${flag(x)}${src(x)}`));
  if (f.consulte) lines.push(`_Consulté : ${f.consulte}_`);
  return `${lines.join('\n')}\n`;
}

const DAY = 86400000;
const when = (x) => Date.parse(x?.depuis) || Infinity;
/**
 * Ce que « Mes sujets » montre d'un sujet : `steps` (ses étapes), `step` (rang, -1 inconnu) et une seule alerte, ou null : quelqu'un
 * attend l'utilisateur (la plus ancienne attente), sinon le sujet est bloqué. Vaut aussi pour les anciennes fiches détaillées.
 */
export function headline(topic) {
  const f = visibleFiche(topic);
  const steps = stepsOf(topic);
  if (!f) return { steps, step: -1, over: false, alert: null };
  // Ancienne fiche « bloqué » : son étape est celle du volet le moins avancé.
  const levels = f.avancement.map((x) => steps.indexOf(x.niveau.toLowerCase())).filter((i) => i >= 0);
  const step = steps.includes(f.etat) ? steps.indexOf(f.etat) : levels.length ? Math.min(...levels) : -1;
  const over = step === steps.length - 1;
  const out = { steps, step, over };
  if (over) return { ...out, alert: null };
  const mine = [...f.attendu].sort((a, b) => when(a) - when(b))[0];
  if (mine) return { ...out, alert: { kind: 'attendu', ...mine } };
  const stop = [...f.bloquants].sort((a, b) => when(a) - when(b))[0];
  if (stop) return { ...out, alert: { kind: 'bloquants', ...stop } };
  return { ...out, alert: f.etat === 'bloqué' ? { kind: 'bloquants', texte: '', depuis: '' } : null };
}
/** Ce qui, en changeant, mérite d'être signalé : l'étape ou l'alerte, pas une phrase reformulée. */
export const headKey = (topic) => { const { step, alert } = headline(topic); return [step, alert?.kind || '', fold(alert?.qui).split(/\s+/)[0] || '', alert?.depuis || ''].join('|'); };

/** Sujets à montrer : `open` (on m'attend, bloqués, les autres, terminés depuis une semaine) et `finished` (terminés plus tôt, archivés). */
export function sortTopics(topics = [], now = Date.now()) {
  const over = (t) => t.archived || (headline(t).over && !(now - (t.fiche.stepAt || 0) < 7 * DAY));
  const rank = (t) => { const h = headline(t); return h.alert?.kind === 'attendu' ? 0 : h.alert ? 1 : h.over ? 3 : 2; };
  const recent = (t) => t.fiche?.stepAt || t.createdAt || 0;
  const by = (a, b) => rank(a) - rank(b) || (rank(a) < 2 ? (when(headline(a).alert) - when(headline(b).alert)) || 0 : 0) || recent(b) - recent(a);
  return { open: topics.filter((t) => !over(t)).sort(by), finished: topics.filter(over).sort((a, b) => recent(b) - recent(a)) };
}
