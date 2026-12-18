// Suivi de sujets : parties pures (sans accès à chrome ni aux outils), utilisables par la synchronisation (lib/githubsync.js).

export const STATES = ['faisabilité', 'conception', 'implémentation', 'recette', 'livré', 'bloqué', 'inconnu'];
export const list = (text) => String(text || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, n = 400) => String(v ?? '').trim().slice(0, n);
/** Lien d'une source : http(s) ou « mia-meeting:<id> » (réunion enregistrée) ; '' sinon (champ absent des anciennes fiches). */
const link = (v) => { const u = str(v, 600); return /^(https?:\/\/|mia-meeting:[\w-]+$)/.test(u) ? u : ''; };
const item = (x) => ({ qui: str(x?.qui, 80), quoi: str(x?.quoi), depuis: str(x?.depuis, 20), source: str(x?.source, 200), url: link(x?.url), deduit: !!x?.deduit });

/** Fiche normalisée d'après la réponse du modèle (JSON, éventuellement entouré de texte ou de ```) ; null si illisible. */
export function parseFiche(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let d;
  try { d = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  if (!d || typeof d !== 'object') return null;
  return normalizeFiche(d);
}

/** Rubriques de liste d'une fiche, et le champ qui porte le texte de chaque élément. */
export const SECTIONS = { attendu: 'quoi', j_attends: 'quoi', avancement: 'volet', decisions: 'texte', bloquants: 'texte' };
const ITEM = {
  attendu: item, j_attends: item,
  avancement: (x) => ({ volet: str(x?.volet, 120), niveau: str(x?.niveau, 40), responsable: str(x?.responsable, 80), source: str(x?.source, 200), url: link(x?.url), deduit: !!x?.deduit }),
  decisions: (x) => ({ texte: str(x?.texte), date: str(x?.date, 20), source: str(x?.source, 200), url: link(x?.url) }),
  bloquants: (x) => ({ texte: str(x?.texte), source: str(x?.source, 200), url: link(x?.url), deduit: !!x?.deduit }),
};
/** Élément d'une rubrique, normalisé (null s'il est vide). */
export function normalizeItem(section, x) {
  const v = ITEM[section]?.(x);
  return v && v[SECTIONS[section]] ? v : null;
}

/** Fiche normalisée d'après un objet (réponse du modèle ou fiche corrigée). */
export function normalizeFiche(d = {}) {
  const etat = STATES.includes(str(d.etat, 30).toLowerCase()) ? str(d.etat, 30).toLowerCase() : 'inconnu';
  return {
    etat,
    resume: str(d.resume, 700),
    ...Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, arr(d[k]).map((x) => normalizeItem(k, x)).filter(Boolean)])),
    consulte: str(d.consulte, 600),
  };
}

// ---------- Attentes marquées faites par l'utilisateur ----------
// topic.done : [{ kind: 'attendu' | 'j_attends', qui, quoi, at }] (champ facultatif, absent = rien de marqué). Une ligne
// marquée faite disparaît de la vue et du Markdown, y compris quand une actualisation la reformule à peine.
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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
export const isDone = (topic, kind, x) => (topic?.done || []).some((d) => d.kind === kind && sameWho(d.qui, x.qui) && close(d.quoi, x.quoi));
/** Fiche du sujet sans les attentes marquées faites (null sans fiche). */
export function visibleFiche(topic) {
  const f = topic?.fiche?.data;
  if (!f) return null;
  return { ...f, attendu: f.attendu.filter((x) => !isDone(topic, 'attendu', x)), j_attends: f.j_attends.filter((x) => !isDone(topic, 'j_attends', x)) };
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
  block('Blocages', f.bloquants.map((x) => `- ${x.texte}${flag(x)}${src(x)}`));
  if (f.consulte) lines.push(`_Consulté : ${f.consulte}_`);
  return `${lines.join('\n')}\n`;
}

/** Vue d'ensemble : ce qu'on attend de moi et ce que j'attends, tous sujets actifs confondus (le plus ancien d'abord). */
export function overview(topics = []) {
  const rows = (key) => topics.filter((t) => !t.archived && t.fiche?.data).flatMap((t) => visibleFiche(t)[key].map((x) => ({ ...x, kind: key, topic: t.name, topicId: t.id })))
    .sort((a, b) => (a.depuis || '9999').localeCompare(b.depuis || '9999'));
  return { attendu: rows('attendu'), j_attends: rows('j_attends') };
}

