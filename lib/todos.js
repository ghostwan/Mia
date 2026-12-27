// To-do list persistante : ajout sans doublon, cases conservées, archivage par semaine.
// Une tâche supprimée ou archivée reste en mémoire (masquée) pour ne pas être rajoutée
// par une nouvelle collecte.
import { locked } from './lock.js';

export const SOURCES = {
  jira: 'Jira', teams: 'Teams', reunion: 'Réunion', confluence: 'Confluence',
  mail: 'Mail', agenda: 'Agenda', gtasks: 'Google Tasks', whatsapp: 'WhatsApp', signal: 'Signal', notion: 'Notion', claude: 'Claude',
  chat: 'Chat Mia', page: 'Page web', manuel: 'Manuel', autre: 'Autre',
};

export const todoPageUrl = () => chrome.runtime.getURL('todo/todo.html');

/**
 * Conversation Mia d'une tâche : son champ convId, sinon (tâches créées avant ce champ) la seule conversation dont
 * le titre est le repère de la tâche, pour une tâche « Chat Mia ».
 */
export function todoConv(todo, convs = []) {
  if (todo.convId) return convs.find((c) => c.id === todo.convId && !c.private) || null;
  if (todo.source !== 'chat' || !todo.sourceLabel) return null;
  const same = convs.filter((c) => !c.private && c.title === todo.sourceLabel);
  return same.length === 1 ? same[0] : null;
}

/** Ce que la to-do sait d'une tâche, hors son intitulé : une ligne par fait. */
export const todoFacts = (todo) => [
  todo.details && `Détails : ${todo.details}`,
  (todo.sourceLabel || todo.url) && `Source : ${[SOURCES[todo.source] || todo.source, todo.sourceLabel].filter(Boolean).join(', ')}${todo.url ? ` (${todo.url})` : ''}`,
  todo.convId && `Conversation Mia d'origine : identifiant ${todo.convId} (read_conversation)`,
  todo.requester && `Demandée par : ${todo.requester}`,
  todo.due && `Échéance : ${todo.due}`,
  todo.note && `Note laissée par l'utilisateur en la terminant : ${todo.note}`,
].filter(Boolean);

/** Demande envoyée à Mia par « Traiter avec Mia » sur une carte de la to-do : la tâche, sa source, ce qu'on attend. */
export function treatPrompt(todo) {
  return [`Aide-moi à traiter cette tâche de ma to-do (identifiant ${todo.id}) : « ${todo.title} ».`, ...todoFacts(todo),
    "Lis d'abord la source (lien, ticket, mail ou conversation) pour comprendre ce qu'on attend de moi. Dis-moi ensuite en quelques lignes ce que tu proposes, et prépare ce qui peut l'être (réponse, commentaire, brouillon) ; toute écriture vers un outil passe par ma validation. Une fois la tâche faite, propose de la cocher avec todo_done, en y joignant en note ce que j'en ai obtenu ou appris d'utile pour la suite."].join('\n');
}

/** « En cours » : `doing` = horodatage du début (absent ou null : pas en cours), posé à l'ouverture de la source,
 * par « Traiter avec Mia » ou à la main ; retiré quand la tâche est faite. */
export const startTodo = (id) => updateTodo(id, { doing: Date.now() });
export const stopTodo = (id) => updateTodo(id, { doing: null });
/** Épinglée : `pinned` = horodatage (absent ou null : non épinglée) ; la tâche remonte en haut de la liste sans être
 * « en cours ». Retiré quand la tâche est faite. */
export const pinTodo = (id, on = true) => updateTodo(id, { pinned: on ? Date.now() : null });
/** Tâche ouverte épinglée et pas en cours (« En cours » prime). */
export const isPinned = (t) => !t.done && !t.doing && !!t.pinned;

/** Priorité : 'high' | 'low' ; absente (ou toute autre valeur) = normale, valeur par défaut des anciennes tâches. */
export const PRIORITIES = { high: 'Haute', normal: 'Normale', low: 'Basse' };
export const priorityOf = (t) => (t?.priority === 'high' || t?.priority === 'low' ? t.priority : 'normal');
/** Rang de tri : haute d'abord, basse en dernier. */
export const priorityRank = (t) => ({ high: 0, normal: 1, low: 2 })[priorityOf(t)];
const cleanPriority = (p) => (p === 'high' || p === 'low' ? p : 'normal');

export async function getTodos() {
  return (await chrome.storage.local.get('todos')).todos || [];
}
const saveTodos = (todos) => chrome.storage.local.set({ todos: todos.slice(0, 3000) });

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'd', 'l', 'a', 'au', 'aux', 'et', 'pour', 'sur', 'the', 'to', 'of', 'en']);
const words = (s) => new Set(norm(s).split(' ').filter((w) => w && !STOP.has(w)));

/** Deux intitulés désignent-ils la même tâche ? (mots en commun, hors mots vides) */
export function similar(a, b) {
  const x = words(a); const y = words(b);
  if (!x.size || !y.size) return false;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size) >= 0.8 && common / Math.max(x.size, y.size) >= 0.6;
}

// Liens acceptés : le web, et les pages de Mia elle-même (réunion enregistrée).
const cleanUrl = (u) => (/^https?:\/\//i.test(u || '') || String(u || '').startsWith(chrome.runtime.getURL('')) ? String(u).trim() : '');
const cleanDate = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? String(d).slice(0, 10) : '');

function findExisting(todos, item, id) {
  return todos.find((t) => t.id === id
    || (norm(t.title) === norm(item.title))
    // Même origine et intitulé proche : la même tâche reformulée par une nouvelle collecte.
    || ((t.source === item.source || (item.url && t.url === item.url)) && similar(t.title, item.title)));
}

/**
 * Ajoute des tâches en ignorant celles déjà connues (ouvertes, faites, archivées ou supprimées).
 * @returns {Promise<{added: object[], skipped: object[]}>}
 */
export const addTodos = locked(async (items, defaults = {}) => {
  const todos = await getTodos();
  const added = []; const skipped = [];
  for (const raw of items || []) {
    const title = String(raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!title) continue;
    const source = SOURCES[raw.source] ? raw.source : defaults.source || 'autre';
    const key = norm(raw.key).replace(/ /g, '-');
    // Un identifiant dérivé de la clé de la source rend l'ajout identique sur tous les appareils.
    const id = key ? `k:${key}` : crypto.randomUUID();
    const item = {
      id, title, source,
      sourceLabel: String(raw.source_label || defaults.sourceLabel || '').slice(0, 160),
      url: cleanUrl(raw.url) || cleanUrl(defaults.url),
      requester: String(raw.requester || '').slice(0, 80),
      due: cleanDate(raw.due),
      details: String(raw.details || '').slice(0, 600),
      ...(cleanPriority(raw.priority) !== 'normal' ? { priority: cleanPriority(raw.priority) } : {}),
      ...(defaults.private ? { private: true } : {}), // issue d'un 1 to 1 : jamais synchronisée
      // Conversation Mia d'où vient une tâche « Chat Mia » (champ facultatif, absent des tâches plus anciennes) : la
      // to-do la rouvre. Pas pour une tâche tirée d'un ticket, d'un mail ou d'une réunion : sa source est ailleurs.
      ...(defaults.convId && source === 'chat' ? { convId: String(defaults.convId) } : {}),
      done: false, createdAt: Date.now(), updatedAt: Date.now(),
    };
    const existing = findExisting(todos, item, id);
    if (existing) { skipped.push({ title, reason: existing.deleted ? 'supprimée' : existing.done ? 'déjà faite' : 'déjà présente' }); continue; }
    todos.unshift(item);
    added.push(item);
  }
  if (added.length) await saveTodos(todos);
  return { added, skipped };
});

export const updateTodo = locked(async (id, patch) => {
  const todos = await getTodos();
  const todo = todos.find((t) => t.id === id);
  if (!todo) return null;
  // Toujours plus récente que la version connue : l'horloge de l'ordinateur qui l'a écrite peut avancer sur celle-ci.
  Object.assign(todo, patch, { updatedAt: Math.max(Date.now(), (todo.updatedAt || 0) + 1) });
  if ('done' in patch) todo.doneAt = patch.done ? Date.now() : null;
  // Faite : elle n'est plus en cours.
  if (patch.done) { todo.doing = null; todo.pinned = null; }
  await saveTodos(todos);
  return todo;
});

/**
 * Note de clôture : ce que l'utilisateur a obtenu ou appris en traitant la tâche (champ `note` facultatif, absent des
 * tâches plus anciennes ; `noteAt` = date de la note). Elle suit la tâche dans la synchronisation ; Mia la retrouve
 * quand une demande s'y rapporte (relatedTodos, outil todo_notes). Texte vide : la note est retirée.
 */
export const NOTE_MAX = 2000;
export const cleanNote = (text) => String(text || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTE_MAX);
export const setTodoNote = (id, text) => { const note = cleanNote(text); return updateTodo(id, { note, noteAt: note ? Date.now() : null }); };

/** Mots qui comptent pour rapprocher une demande d'une note : au moins 3 lettres ou chiffres, hors mots vides. */
const NOTE_STOP = new Set(['les', 'des', 'une', 'aux', 'pour', 'sur', 'the', 'and', 'avec', 'dans', 'que', 'qui', 'est', 'pas', 'par', 'plus', 'mes', 'mon', 'ses', 'son', 'ces', 'cette', 'quoi', 'quel', 'quelle', 'comment', 'fait', 'faire', 'tache', 'taches', 'note', 'notes', 'moi', 'toi', 'nous', 'vous', 'ils', 'elle', 'ete', 'sont', 'ont', 'peux', 'peut', 'dis', 'donne']);
const keyWords = (s) => new Set(norm(s).split(' ').filter((w) => w.length >= 3 && !NOTE_STOP.has(w)));

/**
 * Tâches qui se rapportent à un texte (demande de l'utilisateur, recherche), les plus proches d'abord : mots en commun
 * avec l'intitulé, les détails, la note, le repère de la source et le demandeur. `min` mots communs exigés (2 pour une
 * demande libre : un seul mot commun rapproche trop de choses). `noted` : seulement les tâches qui portent une note ;
 * alors, sans texte, les notes les plus récentes.
 */
export function relatedTodos(todos, text, { max = 5, min = 2, person = false, noted = false } = {}) {
  const pool = (todos || []).filter((t) => !t.deleted && (!t.private || person) && (!noted || t.note));
  const recent = (a, b) => (b.noteAt || b.doneAt || b.updatedAt || 0) - (a.noteAt || a.doneAt || a.updatedAt || 0);
  const q = keyWords(text);
  if (!q.size) return noted && !String(text || '').trim() ? pool.sort(recent).slice(0, max) : [];
  return pool.map((t) => {
    const hay = keyWords([t.title, t.details, t.note, t.sourceLabel, t.requester].join(' '));
    let score = 0;
    for (const w of q) if (hay.has(w)) score++;
    return { t, score };
  }).filter((x) => x.score >= Math.min(min, q.size)).sort((a, b) => b.score - a.score || !!b.t.note - !!a.t.note || recent(a.t, b.t)).slice(0, max).map((x) => x.t);
}
export const relatedNotes = (todos, text, opts = {}) => relatedTodos(todos, text, { max: 3, ...opts, noted: true });

/** Une tâche telle que Mia la lit quand le sujet revient : état daté, intitulé, source, note de clôture s'il y en a une. */
export function todoLine(t) {
  const day = (ts) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short' }).format(ts);
  const state = t.done ? `faite${t.doneAt ? ` le ${day(t.doneAt)}` : ''}` : `${t.doing ? 'en cours' : 'à faire'}${t.due ? `, échéance ${t.due}` : ''}`;
  return `- ${state} · « ${t.title} »${t.url ? ` (${t.url})` : ''}${t.note ? ` — note de l'utilisateur : ${t.note.replace(/\s*\n\s*/g, ' / ')}` : ''}`;
}

/** Corrige les champs descriptifs d'une tâche (titre, lien, échéance…) ; seuls les champs fournis changent. */
export async function editTodo(id, raw = {}) {
  const patch = {};
  if (raw.title != null && String(raw.title).trim()) patch.title = String(raw.title).replace(/\s+/g, ' ').trim().slice(0, 300);
  // Une adresse invalide est ignorée ; seule une chaîne vide retire le lien.
  if (raw.url != null && (cleanUrl(raw.url) || !String(raw.url).trim())) patch.url = cleanUrl(raw.url);
  if (raw.source_label != null) patch.sourceLabel = String(raw.source_label).slice(0, 160);
  if (raw.requester != null) patch.requester = String(raw.requester).slice(0, 80);
  if (raw.due != null) patch.due = cleanDate(raw.due);
  if (raw.details != null) patch.details = String(raw.details).slice(0, 600);
  if (raw.priority != null) patch.priority = cleanPriority(raw.priority);
  if (!Object.keys(patch).length) return null;
  return updateTodo(id, patch);
}

/**
 * Vide la to-do : chaque tâche est marquée supprimée (pas effacée), pour que la synchronisation ne la fasse pas
 * revenir et qu'une collecte /todo ne la propose plus. @returns {Promise<number>} nombre de tâches vidées
 */
export const clearTodos = locked(async () => {
  const todos = await getTodos();
  const now = Date.now();
  let n = 0;
  const next = todos.map((t) => (t.deleted ? t : (n++, { ...t, deleted: true, cleared: now, updatedAt: now })));
  if (n) await chrome.storage.local.set({ todos: next });
  return n;
});

/**
 * Tâches du dernier vidage (encore supprimées). Les vidages faits avant le champ `cleared` se reconnaissent à leur
 * date de suppression commune : plusieurs tâches supprimées au même instant (une suppression à la main n'en touche
 * qu'une).
 */
export function lastCleared(todos) {
  const gone = (todos || []).filter((t) => t.deleted);
  const tagged = Math.max(0, ...gone.map((t) => t.cleared || 0));
  if (tagged) return gone.filter((t) => t.cleared === tagged);
  const count = new Map();
  for (const t of gone) count.set(t.updatedAt, (count.get(t.updatedAt) || 0) + 1);
  const at = Math.max(0, ...[...count].filter(([, c]) => c > 1).map(([ts]) => ts || 0));
  return at ? gone.filter((t) => t.updatedAt === at) : [];
}

/** Annule le dernier vidage : ses tâches redeviennent visibles (date à jour, pour que la synchronisation suive). */
export const restoreCleared = locked(async () => {
  const todos = await getTodos();
  const ids = new Set(lastCleared(todos).map((t) => t.id));
  const now = Date.now();
  const next = todos.map((t) => {
    if (!ids.has(t.id)) return t;
    const { cleared, ...rest } = t;
    return { ...rest, deleted: false, updatedAt: now };
  });
  if (ids.size) await chrome.storage.local.set({ todos: next });
  return ids.size;
});

/**
 * Rend la to-do list en Markdown lisible : `todo.md` du dépôt de synchronisation GitHub (GitHub Mobile, clients Copilot).
 * Sans heure dans l'en-tête : le fichier ne change que si la liste (ou la semaine) change.
 */
export function renderTodosMarkdown(todos, now = Date.now()) {
  const open = (todos || []).filter((t) => !t.deleted && !isArchived(t, now));
  const line = (t) => {
    const title = /^https?:/.test(t.url || '') ? `[${t.title}](${t.url})` : t.title;
    const meta = [SOURCES[t.source] || t.source, t.sourceLabel, t.requester && `demandé par ${t.requester}`, t.due && `échéance ${t.due}`].filter(Boolean).join(' · ');
    const prio = !t.done && priorityOf(t) === 'high' ? '**[haute]** ' : !t.done && priorityOf(t) === 'low' ? '[basse] ' : '';
    const note = t.done && t.note ? `\n  - Note : ${t.note.replace(/\s*\n\s*/g, ' / ')}` : '';
    return `- [${t.done ? 'x' : ' '}] ${prio}${title}${meta ? ` — _${meta}_` : ''}${note}`;
  };
  const todo = (b) => open.filter((t) => !t.done && !t.doing && !t.pinned && bucketOf(t, now) === b);
  const groups = [
    ['Épinglées', open.filter(isPinned).sort((a, b) => b.pinned - a.pinned)],
    ['En cours', open.filter((t) => !t.done && t.doing).sort((a, b) => b.doing - a.doing)],
    ['En retard', todo('late')],
    ['Cette semaine', todo('week')],
    ['Plus tard', todo('later')],
    ['Sans échéance', todo('none')],
    ['Fait cette semaine', open.filter((t) => t.done)],
  ].filter(([, list]) => list.length);
  const body = groups.map(([name, list]) => `## ${name} (${list.length})\n\n${list.map(line).join('\n')}`).join('\n\n');
  const count = open.filter((t) => !t.done).length;
  return `# To-do\n\n_${count} tâche(s) à faire. Copie lisible de la to-do de Mia, réécrite à chaque synchronisation : les modifications se font dans Mia._\n\n${body || '_Aucune tâche._'}\n`;
}

// ---------- Semaines ----------

/** Lundi 00:00 (heure locale) de la semaine contenant la date. */
export function weekStart(ts = Date.now()) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** Une tâche faite passe aux archives dès que la semaine où elle a été cochée est terminée. */
export const isArchived = (todo, now = Date.now()) => !!todo.done && (todo.doneAt || 0) < weekStart(now);

/**
 * Rappel du nouvel onglet : tâches ouvertes en retard, dues aujourd'hui ou demain, ou de priorité haute ; les plus
 * pressantes d'abord (retard, aujourd'hui, haute proche, haute, demain). Une tâche basse n'y figure que si elle est due.
 * @returns {{todo: object, why: string, level: 'late'|'today'|'high'|'soon'}[]}
 */
export function reminders(todos = [], now = Date.now()) {
  const day = (n) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const [today, tomorrow, soon] = [iso(day(0)), iso(day(1)), iso(day(2))];
  const fmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  const out = [];
  for (const t of todos) {
    if (t.deleted || t.done) continue;
    const high = priorityOf(t) === 'high';
    const due = t.due || '';
    let rank; let why; let level;
    if (due && due < today) { rank = 0; level = 'late'; why = `en retard · ${fmt.format(new Date(`${due}T00:00:00`))}`; }
    else if (due === today) { rank = 1; level = 'today'; why = "aujourd'hui"; }
    else if (high && due && due <= soon) { rank = 2; level = 'high'; why = `priorité haute · ${due === tomorrow ? 'demain' : fmt.format(new Date(`${due}T00:00:00`))}`; }
    else if (high) { rank = 3; level = 'high'; why = due ? `priorité haute · ${fmt.format(new Date(`${due}T00:00:00`))}` : 'priorité haute'; }
    else if (due === tomorrow) { rank = 4; level = 'soon'; why = 'demain'; }
    else continue;
    if (high && rank < 2) why += ' · priorité haute';
    out.push({ todo: t, why, level, rank });
  }
  return out.sort((a, b) => a.rank - b.rank || priorityRank(a.todo) - priorityRank(b.todo) || (a.todo.due || '9999').localeCompare(b.todo.due || '9999') || b.todo.createdAt - a.todo.createdAt)
    .map(({ rank, ...r }) => r);
}

export function bucketOf(todo, now = Date.now()) {
  if (!todo.due) return 'none';
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const due = new Date(`${todo.due}T00:00:00`).getTime();
  if (due < today.getTime()) return 'late';
  return due < weekStart(now) + 7 * 86400000 ? 'week' : 'later';
}
