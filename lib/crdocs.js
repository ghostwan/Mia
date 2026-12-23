// Comptes rendus gardés dans le dépôt de synchronisation (option « CR internes ») : ceux que Mia rédige pour elle
// (cr_save) et les anciens comptes rendus rapatriés de Confluence. Liste `crDocs` de chrome.storage.local, synchronisée
// dans crs/<id>.json (lib/githubsync.js) avec une copie Markdown lisible (crs/<id>.md, GitHub Mobile, clients Copilot).
// Un CR : { id, title, startedAt, updatedAt, text, source: 'mia' | 'confluence' | 'repo', meetingId?, confluenceId?, url? }.
import { exclusive, withTombstones, stampOf } from './lock.js';
import { fold } from './meetask.js';

export const CR_MAX = 2000;

export async function getCrDocs() {
  return (await chrome.storage.local.get('crDocs')).crDocs || [];
}

/** Ajoute ou remplace un CR (même id) ; les écritures se suivent pour ne pas s'écraser. */
export function putCrDocs(docs) {
  return exclusive(async () => {
    const list = await getCrDocs();
    const byId = new Map(list.map((d) => [d.id, d]));
    for (const d of docs) byId.set(d.id, { ...byId.get(d.id), ...d, updatedAt: Date.now() });
    const next = [...byId.values()].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)).slice(0, CR_MAX);
    await chrome.storage.local.set({ crDocs: next });
    return next;
  });
}

/** Supprime un CR ; une trace (tombstones) l'empêche de revenir du dépôt. @returns vrai s'il existait */
export function removeCrDoc(id) {
  return exclusive(async () => {
    const list = await getCrDocs();
    if (!list.some((d) => d.id === id)) return false;
    await chrome.storage.local.set({ crDocs: list.filter((d) => d.id !== id), tombstones: await withTombstones([{ id, stamp: stampOf(list.find((d) => d.id === id)) }]) });
    return true;
  });
}

export const crIdFor = (meetingId) => `cr-${meetingId}`;

const day = (t) => new Date(t || 0).toISOString().slice(0, 10);

/** Copie lisible d'un CR : en-tête YAML (titre, date, provenance) puis le texte. */
export function crToMarkdown(d) {
  const head = ['---', `title: ${JSON.stringify(d.title || 'Réunion')}`, `date: ${day(d.startedAt)}`, `source: ${d.source || 'mia'}`,
    ...(d.url ? [`url: ${d.url}`] : []), '---', ''];
  return `${head.join('\n')}\n${String(d.text || '').trim()}\n`;
}

const words = (q) => fold(q).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const line = (s) => `${clock(s.t || 0)} ${s.speaker ? `${s.speaker} : ` : ''}${s.text}`.slice(0, 260);
const snippet = (text, ws, n = 2) => String(text || '').split(/\n+/).filter((l) => ws.some((w) => fold(l).includes(w))).slice(0, n).map((l) => `    ${l.trim().slice(0, 220)}`).join('\n');

/**
 * Passages d'une transcription : les prises de parole qui contiennent le plus de mots cherchés, chacune avec
 * `ctx` prises de parole de contexte de part et d'autre (assez pour répondre sans relire la réunion).
 */
export function passages(segments = [], ws = [], { max = 3, ctx = 2 } = {}) {
  const score = segments.map((s) => { const f = fold(s.text); return ws.filter((w) => f.includes(w)).length; });
  const best = score.map((v, i) => [v, i]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const taken = []; // plages [début, fin] déjà couvertes : pas deux passages qui se recouvrent
  for (const [, i] of best) {
    if (taken.length >= max) break;
    if (taken.some(([a, b]) => i >= a - ctx && i <= b + ctx)) continue;
    taken.push([Math.max(0, i - ctx), Math.min(segments.length - 1, i + ctx)]);
  }
  return taken.sort((a, b) => a[0] - b[0]).map(([a, b]) => segments.slice(a, b + 1).map(line).map((l) => `    ${l}`).join('\n'));
}

// ---------- Actions d'une réunion pour la to-do : lecture ciblée plutôt que la transcription entière ----------

// Engagements et demandes : « je m'en occupe », « tu peux… », « d'ici vendredi »… (texte replié, sans accents).
const ACTION_RE = /\b(je m'en occupe|je (vais|peux|regarde|te|vous|lui|leur) |je m'en charge|je (te |vous )?(renvoie|envoie|redis|confirme|relance|reviens)|tu (peux|pourrais|vas|dois)|vous (pouvez|pourriez)|peux-tu|pourrais-tu|est-ce que tu (peux|pourrais)|il faut que tu|charge a toi|action|a faire|todo|d'ici (demain|lundi|mardi|mercredi|jeudi|vendredi|la fin)|avant (demain|lundi|mardi|mercredi|jeudi|vendredi|la fin)|deadline|echeance|rappelle-moi|n'oublie pas|i'll|i will|can you|could you|action item|follow up)/;

/**
 * Passages d'une réunion utiles à la to-do : ce que dit l'utilisateur, ce qui le nomme et les engagements ou demandes,
 * chacun avec une prise de parole de contexte de part et d'autre, plages fusionnées, dans l'ordre de la réunion.
 * @param {string[]} names noms de l'utilisateur (nom complet, prénom) tels qu'ils apparaissent dans la transcription
 * @returns {string[]} passages formatés (« mm:ss Nom : texte »), au plus `maxChars` caractères en tout
 */
export function actionPassages(segments = [], names = [], { ctx = 1, maxChars = 2500 } = {}) {
  const who = names.map(fold).filter((n) => n.length > 1);
  const isMe = (s) => who.some((n) => fold(s.speaker) === n || fold(s.speaker).split(/\s+/)[0] === n);
  const namesMe = (f) => who.some((n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(f));
  const hit = segments.map((s) => { const f = fold(s.text); return isMe(s) && ACTION_RE.test(f) ? 3 : namesMe(f) ? 2 : ACTION_RE.test(f) ? 1 : isMe(s) ? 0.5 : 0; });
  // Les plus parlants d'abord jusqu'au plafond, puis remis dans l'ordre de la réunion.
  const order = hit.map((v, i) => [v, i]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const keep = new Set();
  let size = 0;
  for (const [, i] of order) {
    const add = [];
    for (let j = Math.max(0, i - ctx); j <= Math.min(segments.length - 1, i + ctx); j++) if (!keep.has(j)) add.push(j);
    const cost = add.reduce((n, j) => n + line(segments[j]).length + 1, 0);
    if (size + cost > maxChars) continue;
    add.forEach((j) => keep.add(j));
    size += cost;
  }
  const idx = [...keep].sort((a, b) => a - b);
  const out = [];
  for (const j of idx) {
    if (out.length && idx[idx.indexOf(j) - 1] === j - 1) out[out.length - 1].push(j); else out.push([j]);
  }
  return out.map((run) => run.map((j) => `    ${line(segments[j])}`).join('\n'));
}

/**
 * Recherche par mots dans les CR et dans les transcriptions : tous les mots doivent figurer dans le même document.
 * Pour une transcription, des passages (la prise de parole trouvée et son contexte) plutôt que le texte entier : c'est ce
 * qui garde le coût en tokens bas. Les CR passent avant les transcriptions ; une réunion qui a un CR n'apparaît qu'une fois.
 * `link(id)` : adresse de la transcription, donnée au modèle pour citer la réunion.
 * @returns {string} texte formaté pour le modèle
 */
export function searchCrs({ docs = [], meetings = [], query = '', days = 0, limit = 8, link = null }) {
  const ws = words(query);
  if (!ws.length) return 'Donne au moins un mot à chercher.';
  const since = days ? Date.now() - days * 86400000 : 0;
  const has = (text) => { const f = fold(text); return ws.every((w) => f.includes(w)); };
  const crs = docs.filter((d) => (d.startedAt || 0) >= since && has(`${d.title} ${d.text}`));
  const hasCr = new Set(crs.map((d) => d.meetingId).filter(Boolean));
  const transcripts = meetings.filter((m) => (m.startedAt || 0) >= since && m.segments?.length && !hasCr.has(m.id)
    && has(`${m.title || ''} ${(m.notes || []).map((n) => n.text).join(' ')} ${m.segments.map((s) => s.text).join(' ')}`)).sort((a, b) => b.startedAt - a.startedAt);
  const notes = (m) => (m.notes?.length ? `\n  Précisions de l'utilisateur (priment sur la transcription) : ${m.notes.map((n) => n.text).join(' ; ')}` : '');
  const lines = [
    ...crs.slice(0, limit).map((d) => `CR | id ${d.id} | ${day(d.startedAt)} | ${d.title}${d.source === 'confluence' ? ' (ancien CR Confluence)' : d.source === 'repo' ? ' (ancien CR du dépôt de documents)' : ''}\n${snippet(d.text, ws)}`),
    ...transcripts.slice(0, Math.max(0, limit - crs.length)).map((m) => `Transcription | id ${m.id} | ${day(m.startedAt)} | ${m.title || 'Réunion'}${link ? ` | lien ${link(m.id)}` : ''}\n${passages(m.segments, ws).join('\n    …\n') || snippet(m.segments.map((s) => s.text).join('\n'), ws)}${notes(m)}`),
  ];
  const total = crs.length + transcripts.length;
  if (!lines.length) return 'Aucun compte rendu ni transcription ne contient tous ces mots (essaie un seul mot, ou un synonyme).';
  return `${total} résultat(s)${total > lines.length ? `, ${lines.length} premiers` : ''}. Les passages suffisent le plus souvent : pour en lire plus, recorded_meeting_excerpt (une plage de minutes) plutôt que la transcription entière ; un CR se lit avec cr_read.\n\n${lines.join('\n')}`;
}
