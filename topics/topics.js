// Mes sujets (expérimental) : vue d'ensemble de ce qu'on attend de moi et de ce que j'attends, puis une carte par sujet suivi
// (état, avancement par volet, décisions, blocages). Les fiches sont tenues à jour par lib/topics.js.
import { getSettings } from '../lib/storage.js';
import { askPanel } from '../lib/panel.js';
import { getTopics, upsertTopic, removeTopic, refreshTopic, overview, topicToMarkdown, markDone } from '../lib/topics.js';
import { icon } from '../sidepanel/icons.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
let windowId = null;
chrome.windows.getCurrent().then((w) => { windowId = w.id; }).catch(() => {});

const DAY = 86400000;
/** « depuis 12 j » d'après une date AAAA-MM-JJ ; '' si elle est absente ou illisible. */
export function since(date, now = Date.now()) {
  const t = Date.parse(date);
  if (!t) return '';
  const d = Math.floor((now - t) / DAY);
  return d <= 0 ? "depuis aujourd'hui" : d === 1 ? 'depuis hier' : `depuis ${d} j`;
}
/** Âge court d'une date AAAA-MM-JJ : « 8 j », « hier », « auj. » ; '' si illisible. */
export function age(date, now = Date.now()) {
  const t = Date.parse(date);
  if (!t) return '';
  const d = Math.floor((now - t) / DAY);
  return d <= 0 ? 'auj.' : d === 1 ? 'hier' : `${d} j`;
}
const ago = (t) => { if (!t) return 'jamais mise à jour'; const h = Math.round((Date.now() - t) / 3600000); return h < 1 ? 'mise à jour à l’instant' : h < 36 ? `mise à jour il y a ${h} h` : `mise à jour il y a ${Math.round(h / 24)} j`; };

let editing = null; // sujet en cours de modification
let refreshing = new Set();

/** Adresse ouvrable d'une source : réunion enregistrée → page de l'enregistreur ; http(s) tel quel ; '' sinon. */
export function sourceHref(url) {
  const m = /^mia-meeting:([\w-]+)$/.exec(url || '');
  if (m) return chrome.runtime.getURL(`record/recorder.html?meeting=${encodeURIComponent(m[1])}`);
  return /^https?:\/\//.test(url || '') ? url : '';
}
/** Ligne grise sous un élément : sujet · ancienneté, puis une petite icône pour la source (texte au survol ; lien quand on l'a). */
const srcIcon = (x) => {
  if (!x.source) return '';
  const href = sourceHref(x.url);
  const attrs = { className: 'src', title: x.source, 'aria-label': `Source : ${x.source}` };
  return href ? el('a', { ...attrs, href, target: '_blank', rel: 'noopener' }, icon('link')) : el('span', attrs, icon('info'));
};
const meta = (parts, x) => el('span', { className: 'meta' }, parts.filter(Boolean).join(' · '), srcIcon(x));
const flag = (x) => (x.deduit ? el('span', { className: 'flag', textContent: 'à confirmer', title: 'Déduit d’une transcription ou d’une formulation ambiguë : vérifiez la source' }) : '');

/** Ouvre le chat avec la ligne et sa source, saisie pré-remplie (rien n'est envoyé) pour préparer une réponse. */
function reply(x, topic, mine) {
  const href = sourceHref(x.url);
  const text = [`Sujet « ${topic} » — ${mine ? `${x.qui || 'Quelqu’un'} m’attend` : `j’attends de ${x.qui || 'quelqu’un'}`} : ${x.quoi}${x.depuis ? ` (depuis ${x.depuis})` : ''}.`,
    x.source ? `Source : ${x.source}${href ? ` — ${href}` : ''}` : '', '', 'Aide-moi à répondre : '].filter((l, i) => l || i === 2).join('\n');
  return askPanel(windowId, { id: crypto.randomUUID(), mode: 'global', autoSend: false, fresh: true, newConv: { id: crypto.randomUUID(), title: `Réponse : ${topic}` }, text });
}
/** Message bref en bas de page avec « Annuler » (6 s). */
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
/** Marque faite une attente que Mia n'a pas vue se régler : elle disparaît, Mia ne la remet pas à l'actualisation. */
async function markLine(x) {
  await markDone(x.topicId, x.kind, x, true);
  toast(x.kind === 'attendu' ? 'Marqué fait' : 'Marqué reçu', () => markDone(x.topicId, x.kind, x, false));
}

/** Ligne compacte : « qui — quoi » (2 lignes au plus, texte complet au survol) ; à droite l'âge, la source et « répondre ». */
const line = (x, topic, mine = true, showTopic = false) => {
  const btn = el('button', { className: 'ghost small reply', title: 'Préparer une réponse avec Mia', 'aria-label': 'Préparer une réponse' }, icon('sparkles'));
  btn.addEventListener('click', () => reply(x, topic, mine));
  const doneBtn = x.topicId ? el('button', { className: 'ghost small done-btn', title: mine ? 'C’est fait : ne plus l’afficher' : 'C’est reçu ou fait : ne plus l’afficher', ariaLabel: 'Marquer comme fait' }, icon('check')) : '';
  if (doneBtn) doneBtn.addEventListener('click', () => markLine(x));
  const text = `${x.qui || '?'} — ${x.quoi}`;
  return el('li', { className: 'row' },
    el('span', { className: 'what', title: [text, topic].filter(Boolean).join('\n') }, el('strong', { textContent: x.qui || '?' }), ' — ', x.quoi, flag(x),
      showTopic && topic ? el('span', { className: 'topic-tag', textContent: topic }) : ''),
    el('span', { className: 'side' }, el('span', { className: 'age', textContent: age(x.depuis), title: x.depuis ? since(x.depuis) : '' }), srcIcon(x), btn, doneBtn));
};

const SHOWN = 5; // lignes visibles par colonne avant « Tout voir »
const open = { attendu: false, attends: false };
function renderOverview(topics) {
  const { attendu, j_attends: attends } = overview(topics);
  $('overview').hidden = !(attendu.length || attends.length);
  const several = topics.filter((t) => !t.archived && t.fiche?.data).length > 1; // le nom du sujet n'aide que s'il y en a plusieurs
  const fill = (key, ul, rows, mine) => {
    const all = open[key] ? rows : rows.slice(0, SHOWN);
    ul.replaceChildren(...(rows.length ? all.map((x) => line(x, x.topic, mine, several)) : [el('li', { className: 'muted', textContent: 'Rien pour l’instant.' })]));
    if (rows.length > SHOWN) {
      const more = el('button', { className: 'ghost small more-btn', textContent: open[key] ? 'Réduire' : `Tout voir (${rows.length})` });
      more.addEventListener('click', () => { open[key] = !open[key]; renderOverview(topics); });
      ul.append(el('li', {}, more));
    }
    const h = ul.previousElementSibling; if (h) h.dataset.count = rows.length || '';
  };
  fill('attendu', $('ov-attendu'), attendu, true); fill('attends', $('ov-attends'), attends, false);
}

function block(title, rows) {
  return rows.length ? el('div', {}, title ? el('h3', { textContent: title }) : '', el('ul', { className: 'tl' }, ...rows)) : '';
}

function card(t, settings) {
  const f = t.fiche?.data;
  const steps = el('span', { className: 'steps' });
  const busy = refreshing.has(t.id);
  const refreshBtn = el('button', { className: 'ghost small', title: 'Actualiser la fiche', disabled: busy }, icon('refresh'), busy ? 'En cours…' : 'Actualiser');
  const edit = el('button', { className: 'ghost small', title: 'Modifier le sujet' }, icon('pen'));
  const chat = el('button', { className: 'ghost small', title: 'Discuter de ce sujet avec Mia' }, icon('sparkles'));
  const arch = el('button', { className: 'ghost small', title: t.archived ? 'Suivre à nouveau' : 'Archiver (ne plus mettre à jour)' }, icon(t.archived ? 'unarchive' : 'archive'));
  const del = el('button', { className: 'ghost small', title: 'Supprimer le sujet' }, icon('trash'));
  refreshBtn.addEventListener('click', () => refresh(t, steps));
  edit.addEventListener('click', () => openForm(t));
  chat.addEventListener('click', () => askPanel(windowId, { id: crypto.randomUUID(), mode: 'global', autoSend: false, fresh: true, newConv: { id: crypto.randomUUID(), title: `Sujet : ${t.name}` },
    text: `Sujet suivi « ${t.name} » (id ${t.id}). Voici sa fiche :\n\n${topicToMarkdown(t)}\nQuestion ou correction : `, }));
  arch.addEventListener('click', async () => { await upsertTopic({ id: t.id, archived: !t.archived }); render(); });
  del.addEventListener('click', async () => { if (confirm(`Supprimer le sujet « ${t.name} » et sa fiche ?`)) { await removeTopic(t.id); render(); } });

  const body = !f
    ? [el('p', { className: 'muted', textContent: t.fiche?.text ? 'La dernière réponse du modèle était illisible : relancez l’actualisation.' : 'Pas encore de fiche : « Actualiser » la construit (réunions, Confluence, Teams, mails).' })]
    : [
      f.resume ? el('p', { className: 'resume', textContent: f.resume }) : '',
      f.avancement.length || f.bloquants.length || f.decisions.length || f.consulte
        ? el('details', { className: 'more' },
          el('summary', { textContent: ['Détails', f.avancement.length ? `${f.avancement.length} volet${f.avancement.length > 1 ? 's' : ''}` : '', f.bloquants.length ? `${f.bloquants.length} blocage${f.bloquants.length > 1 ? 's' : ''}` : '', f.decisions.length ? `${f.decisions.length} décision${f.decisions.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') }),
          el('div', { className: 'topic-cols' },
            block('Avancement', f.avancement.map((x) => el('li', {}, el('span', { className: 'what' }, x.volet, ' : ', el('span', { className: 'lvl', textContent: x.niveau || '?' }), x.responsable ? ` — ${x.responsable}` : '', flag(x), srcIcon(x))))),
            block('Blocages', f.bloquants.map((x) => el('li', {}, el('span', { className: 'what' }, x.texte, flag(x), srcIcon(x))))),
            block('Décisions', f.decisions.map((x) => el('li', {}, el('span', { className: 'what' }, x.date ? `${x.date} : ` : '', x.texte, srcIcon(x)))))),
          f.consulte ? el('p', { className: 'muted small', textContent: `Consulté : ${f.consulte}` }) : '')
        : '',
    ];
  const article = el('article', { className: `card topic${t.archived ? ' archived' : ''}` },
    el('div', { className: 'topic-head' },
      el('h2', { textContent: t.name }), f ? el('span', { className: `state ${f.etat}`, textContent: f.etat }) : '',
      el('span', { className: 'muted small', textContent: ago(t.fiche?.at) }),
      el('span', { className: 'topic-actions' }, refreshBtn, chat, edit, arch, del)),
    steps, t.fiche?.error ? el('p', { className: 'err', textContent: t.fiche.error }) : '', ...body);
  article.dataset.id = t.id;
  return article;
}

async function render() {
  const settings = await getSettings();
  const on = !!settings.experimental?.topics;
  $('off').hidden = on;
  for (const id of ['add', 'refresh-all']) $(id).hidden = !on;
  const topics = on ? await getTopics() : [];
  $('empty').hidden = !on || topics.length > 0;
  renderOverview(topics);
  $('topics').replaceChildren(...topics.sort((a, b) => Number(!!a.archived) - Number(!!b.archived)).map((t) => card(t, settings)));
}

async function refresh(t, steps) {
  if (refreshing.has(t.id)) return;
  refreshing.add(t.id);
  const btn = document.querySelector(`.topic[data-id="${t.id}"] .topic-actions button`);
  if (btn) { btn.disabled = true; }
  try {
    await refreshTopic(t, { onStep: (s) => { if (steps.isConnected) steps.textContent = `${s.state === 'run' ? '…' : s.state === 'ok' ? '✓' : '✗'} ${s.text}`; } });
  } catch (e) {
    await upsertTopic({ id: t.id, fiche: { ...(t.fiche || {}), at: t.fiche?.at || 0, error: `Actualisation impossible : ${e.message}` } });
  } finally {
    refreshing.delete(t.id);
    render();
  }
}

function openForm(t = null) {
  editing = t;
  $('form-title').textContent = t ? `Modifier « ${t.name} »` : 'Suivre un sujet';
  $('f-name').value = t?.name || ''; $('f-keywords').value = t?.keywords || ''; $('f-people').value = t?.people || '';
  $('form').hidden = false;
  $('f-name').focus();
}
$('add').addEventListener('click', () => openForm());
$('f-cancel').addEventListener('click', () => { $('form').hidden = true; });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const saved = await upsertTopic({ ...(editing ? { id: editing.id } : {}), name: $('f-name').value, keywords: $('f-keywords').value.trim(), people: $('f-people').value.trim() });
    $('form').hidden = true;
    await render();
    if (!editing) refresh(saved, document.querySelector(`.topic[data-id="${saved.id}"] .steps`) || el('span')); // première fiche tout de suite
  } catch (err) { $('progress').textContent = err.message; }
});
$('refresh-all').addEventListener('click', async () => {
  const todo = (await getTopics()).filter((t) => !t.archived);
  $('refresh-all').disabled = true;
  for (const [i, t] of todo.entries()) {
    $('progress').textContent = `Sujet ${i + 1}/${todo.length} : ${t.name}`;
    await refresh(t, document.querySelector(`.topic[data-id="${t.id}"] .steps`) || el('span'));
  }
  $('progress').textContent = ''; $('refresh-all').disabled = false;
});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.topics || c.settings) && !refreshing.size) render(); });
render();
