// Page de la to-do list : tâches ouvertes par urgence, faites cette semaine, archives par semaine.
import { SOURCES, getTodos, addTodos, updateTodo, todoConv, weekStart, isArchived, bucketOf, treatPrompt, startTodo, stopTodo, similar, pinTodo, isPinned, PRIORITIES, priorityOf, priorityRank, setTodoNote, cleanNote } from '../lib/todos.js';
import { icon } from '../sidepanel/icons.js';
import { getSettings, serviceOn, getConversations } from '../lib/storage.js';
import { askPanel } from '../lib/panel.js';
import { convFirst, openContext, todoContext, contextConv } from '../lib/convcontext.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const weekFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
let filter = null;
// Saisie du champ « Ajouter une tâche » : filtre la liste (tous les mots, sans accents ni casse).
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const query = () => fold($('add-title').value).split(/\s+/).filter(Boolean);
const matches = (t, q = query()) => { const hay = fold([t.title, t.details, t.sourceLabel, t.requester, t.note].join(' ')); return q.every((w) => hay.includes(w)); };
/** Tâche déjà présente (ouverte ou faite cette semaine) pour cet intitulé, ou null. */
const duplicate = (todos, title) => todos.find((t) => fold(t.title).trim() === fold(title).trim() || similar(t.title, title)) || null;
let windowId;
chrome.windows.getCurrent().then((w) => { windowId = w.id; });

/** La conversation de la tâche, dans son onglet ; l'ouvrir, c'est la commencer. */
async function openTalk(todo) {
  if (!todo.done && !todo.doing) await startTodo(todo.id);
  await openContext(todoContext(todo));
}

// Note de clôture : ce qu'on a obtenu ou appris en traitant la tâche. noteEdit = saisie en cours (gardée d'un rendu à
// l'autre), noteInfo = ce que Mia en a retenu, affiché sous la note.
let noteEdit = null;
let noteInfo = null;

async function saveNote(todo, text) {
  noteEdit = null;
  const note = cleanNote(text);
  if (note === (todo.note || '')) return render();
  noteInfo = null;
  await setTodoNote(todo.id, note);
  // Mémoire active : Mia tire de la note les faits durables (service worker), et dit lesquels.
  if (!note || todo.private || !settings?.memoryEnabled) return render();
  noteInfo = { id: todo.id, text: 'Note gardée. Mia en retient l’essentiel…', busy: true };
  render();
  const r = await chrome.runtime.sendMessage({ type: 'mia:todo-note', id: todo.id }).catch((e) => ({ error: e.message }));
  noteInfo = { id: todo.id, text: r?.error ? `Note gardée sur la tâche. Mémoire non mise à jour : ${r.error}`
    : r?.added?.length ? `Mémorisé : ${r.added.join(' · ')}`
      : r?.full ? 'Note gardée sur la tâche. Mémoire pleine : rien de plus n’est retenu.' : 'Note gardée sur la tâche ; rien de durable à mémoriser.' };
  render();
}

function noteEditor(todo) {
  const field = el('textarea', { className: 'note-field', rows: 2, maxLength: 2000, value: noteEdit.text, ariaLabel: `Note sur la tâche : ${todo.title}`,
    placeholder: 'Qu’avez-vous obtenu ou appris ? Mia s’en servira quand le sujet reviendra.' });
  field.addEventListener('input', () => { noteEdit.text = field.value; });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveNote(todo, field.value); }
    if (e.key === 'Escape') { noteEdit = null; render(); }
  });
  const save = el('button', { type: 'button', className: 'note-save', textContent: 'Enregistrer', title: 'Entrée enregistre, Maj + Entrée passe à la ligne, Échap renonce' });
  save.addEventListener('click', () => saveNote(todo, field.value));
  const cancel = el('button', { type: 'button', className: 'note-cancel', textContent: 'Annuler' });
  cancel.addEventListener('click', () => { noteEdit = null; render(); });
  return el('div', { className: 'note-edit' }, field, el('div', { className: 'note-btns' }, cancel, save));
}

function row(todo) {
  const box = el('input', { type: 'checkbox', checked: !!todo.done, title: todo.done ? 'Rouvrir' : 'Marquer comme fait' });
  box.addEventListener('change', () => {
    // Cochée : la note de clôture s'ouvre sur la tâche, facultative (Échap ou un clic ailleurs la referme).
    noteEdit = box.checked ? { id: todo.id, text: todo.note || '', fresh: true } : null;
    updateTodo(todo.id, { done: box.checked });
  });

  const meta = el('div', { className: 'meta' },
    el('span', { className: `badge ${todo.source}`, textContent: SOURCES[todo.source] || todo.source }));
  // Priorité (tâches ouvertes) : un bouton par niveau, pour l'atteindre en un clic (la tâche change de place aussitôt).
  if (!todo.done) {
    const prio = priorityOf(todo);
    const set = el('span', { className: 'prio-set', role: 'group', ariaLabel: 'Priorité' }, ...Object.entries(PRIORITIES).map(([id, label]) => {
      const b = el('button', { type: 'button', className: `prio ${id}${id === prio ? ' on' : ''}`, textContent: label, title: `Priorité ${label.toLowerCase()}`, ariaPressed: String(id === prio) });
      if (id !== prio) b.addEventListener('click', () => updateTodo(todo.id, { priority: id }));
      return b;
    }));
    meta.prepend(set);
  }
  // Date de création (champ createdAt, absent de très anciennes tâches : rien n'est affiché).
  if (todo.createdAt) meta.append(el('span', { className: 'created', textContent: `créée ${dayFmt.format(todo.createdAt)}`, title: new Date(todo.createdAt).toLocaleString('fr-FR') }));
  if (todo.sourceLabel) meta.append(el('span', { textContent: todo.sourceLabel }));
  if (todo.requester) meta.append(el('span', { textContent: `demandé par ${todo.requester}` }));
  if (todo.due) {
    const late = !todo.done && bucketOf(todo) === 'late';
    meta.append(el('span', { className: `due${late ? ' late' : ''}`, textContent: `échéance ${dayFmt.format(new Date(`${todo.due}T00:00:00`))}` }));
  }
  if (todo.done && todo.doneAt) meta.append(el('span', { textContent: `fait ${dayFmt.format(todo.doneAt)}` }));
  if (todo.url) {
    const link = el('a', { href: todo.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Voir la source ↗' });
    // Ouvrir la source, c'est commencer la tâche : elle passe « En cours » (le lien s'ouvre normalement).
    if (!todo.done && !todo.doing) link.addEventListener('click', () => startTodo(todo.id));
    meta.append(link);
  }
  // Conversation Mia d'où vient la tâche : rouverte dans le panneau, comme depuis l'historique.
  const conv = todoConv(todo, convs);
  if (conv) {
    const open = el('a', { href: '#', className: 'conv-link', textContent: 'Ouvrir la conversation', title: `Rouvre dans Mia la conversation « ${conv.title || 'sans titre'} »` });
    open.addEventListener('click', (e) => {
      e.preventDefault();
      if (!todo.done && !todo.doing) startTodo(todo.id);
      askPanel(windowId, { convId: conv.id });
    });
    meta.append(open);
  }
  // Corriger la tâche dans le chat : elle y est citée, on écrit la correction, Mia la reporte (todo_update).
  const fix = el('button', { className: 'fix', title: 'Corriger… : la tâche est citée dans le chat de Mia, écrivez la correction', ariaLabel: 'Corriger…' }, icon('pen'));
  fix.addEventListener('click', () => askPanel(windowId, { mode: 'global', fresh: true, quotes: [{ text: todo.title, todoId: todo.id }] }));
  const talk = convFirst(settings, 'todos');
  const talked = talk && contextConv(todoContext(todo), convs);
  if (!todo.done) {
    const acts = el('span', { className: 'todo-acts' });
    const doing = el('button', { className: `doing${todo.doing ? ' on' : ''}`, title: todo.doing ? 'Ne plus marquer cette tâche comme en cours' : 'Marquer cette tâche comme en cours : elle remonte en haut de la liste' },
      icon(todo.doing ? 'stop' : 'play'), el('span', { textContent: todo.doing ? 'Arrêter' : 'En cours' }));
    doing.addEventListener('click', () => (todo.doing ? stopTodo(todo.id) : startTodo(todo.id)));
    const treat = el('button', { className: 'treat', title: 'Ouvre Mia avec cette tâche : elle lit la source et prépare la suite (toute écriture vous est soumise)' },
      icon('sparkles'), el('span', { textContent: talked ? 'Reprendre' : 'Traiter' }), el('span', { className: 'full', textContent: ' avec Mia' }));
    treat.addEventListener('click', () => {
      if (talk) return openTalk(todo);
      if (!todo.doing) startTodo(todo.id);
      askPanel(windowId, { mode: 'global', text: treatPrompt(todo), autoSend: true, fresh: true });
    });
    // Épingler : en haut de la liste, sans passer « en cours ».
    const pin = el('button', { className: `pin${todo.pinned ? ' on' : ''}`, title: todo.pinned ? 'Désépingler' : 'Épingler en haut de la liste (sans la passer en cours)' }, icon('pushpin'));
    pin.addEventListener('click', () => pinTodo(todo.id, !todo.pinned));
    acts.append(pin, fix, doing, treat);
    meta.append(acts);
  }

  // Tout en conversation (expérimental) : cliquer sur la tâche ouvre sa conversation.
  const title = talk ? el('button', { type: 'button', className: 'title talk', textContent: todo.title, title: talked ? 'Reprendre la conversation de cette tâche' : 'Ouvrir une conversation avec Mia sur cette tâche' })
    : el('div', { className: 'title', textContent: todo.title });
  if (talk) title.addEventListener('click', () => openTalk(todo));
  const main = el('div', { className: 'main' }, title);
  if (todo.details) main.append(el('div', { className: 'details', textContent: todo.details }));
  main.append(meta);
  if (todo.done) {
    const edit = () => { noteEdit = { id: todo.id, text: todo.note || '' }; noteInfo = null; render(); };
    if (noteEdit?.id === todo.id) main.append(noteEditor(todo));
    else if (todo.note) {
      const shown = el('button', { type: 'button', className: 'note-text', title: 'Modifier la note' }, icon('note'), el('span', { textContent: todo.note }));
      shown.addEventListener('click', edit);
      main.append(shown);
    } else {
      const add = el('button', { type: 'button', className: 'note-add', title: 'Noter ce que vous avez obtenu ou appris : Mia s’en servira quand le sujet reviendra' }, icon('note'), el('span', { textContent: 'Ajouter une note' }));
      add.addEventListener('click', edit);
      meta.append(add);
    }
    if (noteInfo?.id === todo.id && noteEdit?.id !== todo.id) main.append(el('div', { className: `note-info${noteInfo.busy ? ' busy' : ''}`, textContent: noteInfo.text, role: 'status' }));
  }

  const del = el('button', { className: 'del', title: 'Supprimer (ne sera pas rajoutée par une prochaine collecte)' });
  del.append(icon('x'));
  del.addEventListener('click', () => updateTodo(todo.id, { deleted: true }));
  return el('div', { className: `todo${todo.done ? ' done' : ''}${todo.doing && !todo.done ? ' doing' : ''}` }, box, main, del);
}

function section(title, todos, cls = '') {
  return todos.length ? [el('h2', { className: cls, textContent: `${title} · ${todos.length}` }), ...todos.map(row)] : [];
}

// Conversations Mia, pour le lien « Ouvrir la conversation » des tâches nées dans le chat.
let convs = [];
let settings = null;
async function render() {
  const all = (await getTodos()).filter((t) => !t.deleted);
  [convs, settings] = await Promise.all([getConversations().catch(() => []), getSettings().catch(() => null)]);
  const live = all.filter((t) => !isArchived(t));
  const open = live.filter((t) => !t.done);

  // Filtres par provenance, limités aux sources présentes.
  const present = [...new Set(live.map((t) => t.source))];
  if (filter && !present.includes(filter)) filter = null;
  $('filters').replaceChildren(...(present.length > 1 ? [null, ...present].map((src) => {
    const b = el('button', { className: filter === src ? 'on' : '', textContent: src ? SOURCES[src] || src : 'Tout' });
    b.addEventListener('click', () => { filter = src; render(); });
    return b;
  }) : []));

  const q = query();
  const shown = (list) => list.filter((t) => (!filter || t.source === filter) && matches(t, q));
  // Dans une section : priorité (haute d'abord), puis échéance, puis la plus récente.
  const byDue = (a, b) => priorityRank(a) - priorityRank(b) || (a.due || '9999').localeCompare(b.due || '9999') || b.createdAt - a.createdAt;
  const bucket = (name) => shown(open).filter((t) => !t.doing && !isPinned(t) && bucketOf(t) === name).sort(byDue);
  const pinned = shown(open).filter(isPinned).sort((a, b) => priorityRank(a) - priorityRank(b) || b.pinned - a.pinned);
  const doing = shown(open).filter((t) => t.doing).sort((a, b) => priorityRank(a) - priorityRank(b) || b.doing - a.doing);
  const doneThisWeek = shown(live.filter((t) => t.done)).sort((a, b) => b.doneAt - a.doneAt);

  $('count').textContent = `${open.length} à faire`;
  const found = shown(live).length;
  $('add-hint').textContent = !q.length ? '' : found ? `${found} tâche${found > 1 ? 's' : ''} correspondante${found > 1 ? 's' : ''}` : 'Aucune tâche correspondante : Entrée pour l’ajouter';
  $('add-hint').className = 'add-hint';
  const nodes = [
    ...section('Épinglées', pinned, 'pinned'),
    ...section('En cours', doing, 'doing'),
    ...section('En retard', bucket('late'), 'late'),
    ...section('Cette semaine', bucket('week')),
    ...section('Plus tard', bucket('later')),
    ...section('Sans échéance', bucket('none')),
    ...section('Fait cette semaine', doneThisWeek),
  ];
  $('list').replaceChildren(...(nodes.length ? nodes : [el('p', { className: 'empty', textContent: q.length ? 'Aucune tâche ne correspond.' : 'Rien à faire pour le moment. Cliquez sur « Actualiser avec Mia » pour collecter vos tâches.' })]));

  // Archives : une rubrique par semaine écoulée.
  const weeks = new Map();
  for (const t of all.filter((x) => isArchived(x) && matches(x, q)).sort((a, b) => b.doneAt - a.doneAt)) {
    const w = weekStart(t.doneAt);
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w).push(t);
  }
  $('archives').hidden = !weeks.size;
  $('archives').querySelector('summary').textContent = `Archives · ${[...weeks.values()].reduce((n, l) => n + l.length, 0)} tâche(s) faite(s)`;
  $('archive-list').replaceChildren(...[...weeks].flatMap(([w, list]) => [
    el('h3', { textContent: `Semaine du ${weekFmt.format(w)} · ${list.length}` }), ...list.map(row),
  ]));
  // Saisie d'une note : le champ reprend le focus après chaque rendu ; vide, il se referme dès qu'on clique ailleurs.
  const field = document.querySelector('.note-field');
  if (field) {
    field.focus(); field.setSelectionRange(field.value.length, field.value.length);
    field.addEventListener('blur', () => { if (noteEdit && !field.value.trim() && document.hasFocus()) { noteEdit = null; render(); } });
  } else noteEdit = null;
}

$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('add-title').value.trim();
  if (!title) return;
  // Ajoutée seulement si elle n'existe pas déjà : sinon, on montre celle qui existe.
  const same = duplicate((await getTodos()).filter((t) => !t.deleted && !isArchived(t)), title);
  const warn = (text) => { $('add-hint').textContent = text; $('add-hint').className = 'add-hint exists'; };
  if (same) { warn(`Existe déjà${same.done ? ' (faite)' : ''} : « ${same.title} ». Non ajoutée.`); return; }
  const { added, skipped } = await addTodos([{ title, due: $('add-due').value }], { source: 'manuel' });
  if (!added.length) { warn(`Non ajoutée : tâche ${skipped[0]?.reason || 'déjà présente'}.`); return; }
  $('add-title').value = ''; $('add-due').value = '';
  render();
});
$('add-title').addEventListener('input', () => render());
$('add-title').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('add-title').value) { $('add-title').value = ''; render(); } });

$('refresh').addEventListener('click', () => askPanel(windowId, { mode: 'global', text: '/todo', autoSend: true }));

chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes.todos || changes.settings || (changes.conversations && convFirst(settings, 'todos')))) render(); });
// Le passage à une nouvelle semaine archive les tâches faites : on rafraîchit au retour sur l'onglet.
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
render();
