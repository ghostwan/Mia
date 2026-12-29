// Mes sujets (expérimental), pro ou perso : une ligne par sujet, son étape et une alerte au plus (on m'attend, ou il est bloqué). Un clic
// ouvre la conversation du sujet, où tout le détail se demande. Les sujets sont tenus à jour par lib/topics.js.
import { getSettings } from '../lib/storage.js';
import { openContext, topicContext } from '../lib/convcontext.js';
import { isPerso, getTopics, upsertTopic, removeTopic, refreshTopic, headline, sortTopics, markDone } from '../lib/topics.js';
import { icon } from '../sidepanel/icons.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
const DAY = 86400000;
/** Âge court : « 8 j », « hier », « auj. » ; '' si la date est absente ou illisible. */
export function age(date, now = Date.now()) {
  const t = typeof date === 'number' ? date : Date.parse(date);
  if (!t) return '';
  const d = Math.floor((now - t) / DAY);
  return d <= 0 ? 'auj.' : d === 1 ? 'hier' : `${d} j`;
}
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dated = (text, date) => [text, age(date) && el('small', { textContent: ` · ${age(date)}` })].filter(Boolean);

// Onglet affiché, propre à cet ordinateur : un nouveau sujet prend celui où l'on est.
const CADRES = [['pro', 'Pro'], ['perso', 'Perso']];
let cadre = localStorage.getItem('mia-topics-cadre') === 'perso' ? 'perso' : 'pro';
const cadreOf = (t) => (isPerso(t) ? 'perso' : 'pro');
function paintCadres(topics) {
  $('cadres').replaceChildren(...CADRES.map(([key, label]) => {
    const alerts = topics.filter((t) => !t.archived && cadreOf(t) === key && headline(t).alert).length;
    const b = el('button', { type: 'button', role: 'tab', ariaSelected: String(key === cadre), title: alerts ? `${alerts} à regarder` : '' }, label, alerts ? el('small', { textContent: alerts }) : '');
    b.addEventListener('click', () => { cadre = key; localStorage.setItem('mia-topics-cadre', key); render(); });
    return b;
  }));
}

const QUIET = 8; // sujets sans alerte montrés avant « Voir les autres »
const folds = { quiet: false, finished: false };
const running = new Map(); // sujet en cours de recherche → étape affichée
let renaming = null;

/** Message bref en bas de page, avec « Annuler » (6 s). */
let toastTimer = 0;
function toast(text, undo) {
  const b = el('button', { className: 'ghost small', textContent: 'Annuler' });
  const box = el('div', { className: 'toast', role: 'status' }, el('span', { textContent: text }), b);
  b.addEventListener('click', async () => { box.remove(); await undo(); });
  document.querySelector('.toast')?.remove();
  document.body.append(box);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.remove(), 6000);
}

function closeMenu() { document.querySelector('.topic-menu')?.remove(); document.querySelector('.topic-more[aria-expanded=true]')?.setAttribute('aria-expanded', 'false'); }
function openMenu(t, row, btn) {
  closeMenu();
  const { alert } = headline(t);
  const item = (name, label, run, className = '') => {
    const b = el('button', { type: 'button', className, role: 'menuitem' }, icon(name), label);
    b.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); run(); });
    return b;
  };
  const known = alert && (alert.quoi || alert.texte);
  row.append(el('div', { className: 'topic-menu', role: 'menu' },
    known ? item('check', alert.kind === 'attendu' ? 'C’est fait' : 'Plus bloqué', async () => {
      await markDone(t.id, alert.kind, alert, true);
      toast(alert.kind === 'attendu' ? 'Marqué fait' : 'Blocage levé', () => markDone(t.id, alert.kind, alert, false));
    }) : null,
    t.archived ? null : item('refresh', 'Mettre à jour', () => refresh(t)),
    item('pen', 'Renommer', () => { renaming = t.id; render(); }),
    item('folder', isPerso(t) ? 'Ranger dans Pro' : 'Ranger dans Perso', async () => {
      const from = cadreOf(t); await upsertTopic({ id: t.id, cadre: from === 'pro' ? 'perso' : 'pro' });
      toast(`Rangé dans ${from === 'pro' ? 'Perso' : 'Pro'}`, () => upsertTopic({ id: t.id, cadre: from }));
    }),
    item(t.archived ? 'unarchive' : 'archive', t.archived ? 'Suivre à nouveau' : 'Archiver', async () => {
      await upsertTopic({ id: t.id, archived: !t.archived });
      if (!t.archived) toast(`« ${t.name} » archivé`, () => upsertTopic({ id: t.id, archived: false }));
    }),
    item('trash', 'Supprimer', async () => { if (confirm(`Ne plus suivre « ${t.name} » et effacer ce que Mia en a retenu ? Sa conversation reste.`)) await removeTopic(t.id); }, 'danger')));
  btn.setAttribute('aria-expanded', 'true');
  row.querySelector('.topic-menu button').focus();
}
document.addEventListener('click', closeMenu);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

function renameRow(t) {
  const input = el('input', { className: 'topic-rename', value: t.name, maxLength: 120, ariaLabel: 'Nouveau nom du sujet' });
  const done = async (keep) => { if (renaming !== t.id) return; renaming = null; const name = input.value.trim(); if (keep && name && name !== t.name) await upsertTopic({ id: t.id, name }); render(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
  input.addEventListener('blur', () => done(true));
  setTimeout(() => { input.focus(); input.select(); }, 0);
  return el('article', { className: 'topic' }, input);
}

function row(t) {
  if (renaming === t.id) return renameRow(t);
  const { steps, step, over, alert } = headline(t);
  const f = t.fiche?.data;
  const busy = running.get(t.id);
  const label = busy || (step >= 0 ? upper(steps[step]) : f ? 'Étape inconnue' : 'Pas encore cherché');
  const what = alert && [alert.qui, alert.quoi || alert.texte].filter(Boolean).join(' : ');
  const pill = alert
    ? el('span', { className: `topic-alert${alert.deduit ? ' maybe' : ''}`, title: `${what || 'Bloqué'}${alert.source ? `\nSource : ${alert.source}` : ''}${alert.deduit ? '\nÀ confirmer : déduit d’une transcription' : ''}` },
      ...dated(alert.kind === 'attendu' ? `${alert.qui.split(/\s+/)[0] || 'On'} vous attend` : 'Bloqué', alert.depuis))
    : over ? el('span', { className: 'topic-alert' }, ...dated(upper(steps[step]), t.fiche.stepAt))
      : t.fiche?.error && !busy ? el('span', { className: 'topic-alert', title: t.fiche.error, textContent: 'Non mis à jour' }) : '';
  const go = el('button', { type: 'button', className: 'topic-go', title: f?.resume || `Parler de « ${t.name} » avec Mia` },
    el('span', { className: 'topic-name', textContent: t.name }),
    el('span', { className: 'topic-track' },
      el('span', { className: 'topic-bar', role: 'img', ariaLabel: step >= 0 ? `Étape ${step + 1} sur ${steps.length}` : 'Étape inconnue' }, ...steps.map((_, i) => el('i', { className: i <= step ? 'on' : '' }))),
      el('span', { className: 'topic-step', textContent: label, title: label })),
    pill);
  go.addEventListener('click', () => openContext(topicContext(t)));
  const more = el('button', { type: 'button', className: 'topic-more', title: 'Autres actions', ariaLabel: `Autres actions : ${t.name}`, ariaHasPopup: 'menu', ariaExpanded: 'false' }, icon('more'));
  const node = el('article', { className: `topic${alert?.kind === 'bloquants' ? ' stop' : ''}${over ? ' done' : ''}${t.archived ? ' off' : ''}` }, go, more);
  more.addEventListener('click', (e) => { e.stopPropagation(); if (more.getAttribute('aria-expanded') === 'true') closeMenu(); else openMenu(t, node, more); });
  node.dataset.id = t.id;
  return node;
}

function fold(key, label) {
  const b = el('button', { type: 'button', className: 'topics-fold', textContent: label });
  b.setAttribute('aria-expanded', String(folds[key]));
  b.addEventListener('click', () => { folds[key] = !folds[key]; render(); });
  return b;
}

let painting = 0;
async function render() {
  const turn = ++painting;
  const on = !!(await getSettings()).experimental?.topics;
  const all = on ? await getTopics() : [];
  if (turn !== painting) return;
  const topics = all.filter((t) => cadreOf(t) === cadre);
  $('cadres').hidden = !on; paintCadres(all);
  $('f-name').placeholder = cadre === 'perso' ? 'Nom du sujet, ex. Voyage au Portugal' : 'Nom du sujet, ex. Paiement en un clic';
  $('empty').textContent = cadre === 'perso' ? 'Aucun sujet perso. Donnez un nom : Mia cherche où il en est dans vos mails, votre agenda et vos notes, jamais dans vos outils du travail.'
    : 'Aucun sujet suivi. Donnez un nom : Mia cherche où il en est dans vos réunions, Confluence, Teams, vos mails et Jira.';
  $('off').hidden = on;
  $('add').hidden = !on; $('refresh-all').hidden = !topics.some((t) => !t.archived);
  $('empty').hidden = !on || topics.length > 0;
  if (on && !topics.length) $('form').hidden = false;
  const { open, finished } = sortTopics(topics);
  const loud = open.filter((t) => headline(t).alert);
  const quiet = open.filter((t) => !loud.includes(t));
  const rest = quiet.length - QUIET;
  $('topics').replaceChildren(...loud.map(row), ...(folds.quiet || rest < 2 ? quiet : quiet.slice(0, QUIET)).map(row),
    ...(rest >= 2 ? [fold('quiet', folds.quiet ? 'Réduire' : `Voir les ${rest} autres, sans alerte`)] : []),
    ...(finished.length ? [fold('finished', `${folds.finished ? 'Masquer les' : 'Voir les'} sujets terminés (${finished.length})`), ...(folds.finished ? finished.map(row) : [])] : []));
}

/** Met un sujet à jour ; sa ligne montre ce que Mia consulte. */
async function refresh(t) {
  if (running.has(t.id)) return;
  const say = (text) => { running.set(t.id, text); const s = document.querySelector(`.topic[data-id="${t.id}"] .topic-step`); if (s) { s.textContent = text; s.title = text; } };
  say('Recherche…');
  await render();
  try {
    await refreshTopic(t, { onStep: (s) => { if (s.state === 'run') say(`${s.text}…`); } });
  } catch (e) {
    await upsertTopic({ id: t.id, fiche: { ...(t.fiche || {}), at: t.fiche?.at || 0, error: `Mise à jour impossible : ${e.message}` } });
  } finally {
    running.delete(t.id);
    await render();
  }
}

$('add').append(icon('plus')); $('refresh-all').append(icon('refresh'));
$('add').addEventListener('click', () => { $('form').hidden = !$('form').hidden; if (!$('form').hidden) $('f-name').focus(); });
$('f-name').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('f-name').value = ''; $('form').hidden = true; } });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const saved = await upsertTopic({ name: $('f-name').value, cadre });
    $('f-name').value = ''; $('form').hidden = true;
    refresh(saved); // première recherche tout de suite
  } catch (err) { $('progress').textContent = err.message; }
});
$('refresh-all').addEventListener('click', async () => {
  const todo = (await getTopics()).filter((t) => !t.archived && cadreOf(t) === cadre);
  $('refresh-all').disabled = true;
  for (const [i, t] of todo.entries()) {
    $('progress').textContent = `${i + 1} sur ${todo.length} : ${t.name}`;
    await refresh(t);
  }
  $('progress').textContent = ''; $('refresh-all').disabled = false;
});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.topics || c.settings) && !renaming) render(); });
render();
