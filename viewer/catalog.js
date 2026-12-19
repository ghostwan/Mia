// Catalogue : skills, pages et apps partagés dans les catalogues de l'utilisateur (dépôts git d'équipe, de métier
// ou entre amis, lib/catalog.js). Filtres par type, catalogue, métier et tag ; installer, mettre à jour, résoudre.
import { icon } from '../sidepanel/icons.js';
import { getSettings, saveSettings } from '../lib/storage.js';
import { fold } from '../lib/favorites.js';
import { catalogsOf, shareOn, syncCatalogs, catalogView, adoptMerged, importItem, updateSource, fits, miaVersion } from '../lib/catalog.js';
import { parseFile, fromFiles, versionLabel, STATE_LABELS } from '../lib/catalogdata.js';
import { openInstallDialog, openUpdateDialog, openConflictDialog, openShareDialog, openDetailDialog } from './share.js';

const $ = (id) => document.getElementById(id);
const h = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
};
const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const TYPE_ICON = { skill: 'zap', page: 'pages', app: 'server' };
const TYPE_TABS = [['', 'Tout'], ['skill', 'Skills'], ['page', 'Pages'], ['app', 'Apps']];
const settingsUrl = chrome.runtime.getURL('options/options.html#memory');

let settings = await getSettings();
let view = { catalogs: [], entries: [], installed: [] };
const params = new URLSearchParams(location.search);
const ui = { type: params.get('type') || '', catalog: '', role: settings.share?.role || '', tag: params.get('tag') || '' };

$('search-icon').replaceWith(icon('search'));
$('import').append(icon('download'), 'Importer');
$('refresh').append(icon('refresh'), 'Actualiser');
$('settings-link').href = settingsUrl;
$('intro-link').href = settingsUrl;
$('types').replaceChildren(...TYPE_TABS.map(([t, label]) => {
  const b = h('button', { type: 'button', textContent: label });
  b.setAttribute('role', 'tab');
  b.dataset.type = t;
  b.addEventListener('click', () => { ui.type = t; paint(); });
  return b;
}));

function status(text, err = false) {
  $('status').hidden = !text;
  $('status').textContent = text || '';
  $('status').classList.toggle('err', err);
}

/** Action d'un élément selon son état : installer, mettre à jour, résoudre, ou déjà installé. */
function actions(entry) {
  const inst = entry.installed;
  const acts = h('div', { className: 'acts' });
  const btn = (text, iconName, fn, primary = false) => {
    const b = h('button', { type: 'button', className: primary ? 'primary' : '' }, icon(iconName), text);
    b.addEventListener('click', fn);
    return b;
  };
  if (!inst) {
    if (!fits(entry)) acts.append(h('span', { className: 'done', textContent: `Nécessite Mia ${entry.requires}`, title: `Vous avez la ${miaVersion()}` }));
    else acts.append(btn('Installer', 'download', () => openInstallDialog(settings, entry, { onDone: reload }), true));
    return acts;
  }
  if (inst.state === 'update') acts.append(btn('Mettre à jour', 'refresh', () => openUpdateDialog(settings, inst, { onDone: reload }), true));
  else if (inst.state === 'conflict') acts.append(btn('Résoudre', 'merge', () => openConflictDialog(settings, inst, { onDone: reload }), true));
  else if (inst.state === 'modified') acts.append(btn('Proposer ma version', 'share', () => openShareDialog(settings, inst.local, { catalog: entry.catalog, onDone: reload })));
  else if (inst.state === 'pinned') acts.append(btn('Désépingler', 'pushpin', async () => { await updateSource(settings, inst.local, { pinned: false }); reload(); }));
  if (!['update', 'conflict'].includes(inst.state)) acts.prepend(h('span', { className: 'done' }, icon('check'), STATE_LABELS[inst.state] || 'Installé'));
  return acts;
}

function card(entry, { row = false } = {}) {
  const inst = entry.installed;
  const ver = inst && ['update', 'conflict'].includes(inst.state)
    ? `${versionLabel(inst.local.source)} → ${versionLabel(entry)}` : versionLabel(entry);
  const meta = [ver, entry.author, entry.date ? fmt.format(new Date(entry.date)) : '', view.catalogs.length > 1 ? entry.catalogName : '', entry.forkedFrom ? `dérivé de ${entry.forkedFrom}` : ''].filter(Boolean).join(' · ');
  const el = h('article', { className: `item${row ? ' row-upd' : ''}` },
    icon(TYPE_ICON[entry.type]),
    h('div', { className: 'body' },
      h('div', { className: 'name' }, h('span', { textContent: entry.type === 'skill' ? `/${entry.id} · ${entry.name}` : entry.name, title: entry.name })),
      h('div', { className: 'desc', textContent: entry.description || entry.recipe || '' }),
      h('div', { className: 'meta', textContent: meta, title: meta }),
      entry.roles?.length || entry.tags?.length ? h('div', { className: 'roles' }, ...(entry.roles || []).map((r) => h('span', { textContent: r, title: 'Métier' })),
        ...(entry.tags || []).map((t) => {
          const b = h('button', { type: 'button', className: `tag${fold(t) === fold(ui.tag) ? ' on' : ''}`, textContent: t, title: fold(t) === fold(ui.tag) ? 'Retirer ce filtre' : 'Voir les éléments avec ce tag' });
          b.addEventListener('click', () => { ui.tag = fold(t) === fold(ui.tag) ? '' : t; paint(); });
          return b;
        })) : null),
    actions(entry));
  el.dataset.key = `${entry.catalog}:${entry.type}:${entry.id}`;
  // Clic sur la carte (hors boutons) : la fiche de l'élément (descriptif, captures, contenu, historique).
  const open = () => openDetailDialog(settings, entry, { onDone: reload, actions: (e, close) => {
    const acts = actions(e);
    acts.addEventListener('click', (ev) => { if (ev.target.closest('button')) close(); }, true); // la fiche se ferme, l'action prend le relais
    return acts;
  } });
  el.tabIndex = 0;
  el.title = 'Voir le détail';
  el.addEventListener('click', (ev) => { if (!ev.target.closest('button, a')) open(); });
  el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target === el) open(); });
  return el;
}

function paint() {
  for (const b of $('types').children) b.setAttribute('aria-selected', String(b.dataset.type === ui.type));
  const cats = view.catalogs;
  $('intro').hidden = cats.length > 0;
  $('catalog-filter').hidden = cats.length < 2;
  $('catalog-filter').replaceChildren(h('option', { value: '', textContent: 'Tous les catalogues' }), ...cats.map((c) => h('option', { value: c.cat.id, textContent: c.cat.name })));
  $('catalog-filter').value = ui.catalog;
  const roles = [...new Set([...cats.flatMap((c) => c.manifest?.roles || []), ...view.entries.flatMap((e) => e.roles || []), ...(ui.role ? [ui.role] : [])])].sort((a, b) => a.localeCompare(b));
  $('role-filter').hidden = !roles.length;
  $('role-filter').replaceChildren(h('option', { value: '', textContent: 'Tous les métiers' }), ...roles.map((r) => h('option', { value: r, textContent: r })));
  $('role-filter').value = ui.role;
  // Tags : ceux proposés par les catalogues (mia-catalog.json), puis ceux des éléments ; même tag à la casse près fusionné.
  const tags = [...new Map([...cats.flatMap((c) => c.manifest?.tags || []), ...view.entries.flatMap((e) => e.tags || []), ...(ui.tag ? [ui.tag] : [])]
    .map((t) => [fold(t), t])).values()].sort((a, b) => a.localeCompare(b));
  $('tag-filter').hidden = !tags.length;
  $('tag-filter').replaceChildren(h('option', { value: '', textContent: 'Tous les tags' }), ...tags.map((t) => h('option', { value: t, textContent: t })));
  $('tag-filter').value = tags.find((t) => fold(t) === fold(ui.tag)) || '';
  const words = fold($('filter').value).split(/\s+/).filter(Boolean);
  const shown = view.entries.filter((e) => (!ui.type || e.type === ui.type) && (!ui.catalog || e.catalog === ui.catalog)
    // Métier : les éléments sans métier déclaré conviennent à tous.
    && (!ui.role || !e.roles?.length || e.roles.some((r) => fold(r) === fold(ui.role)))
    && (!ui.tag || (e.tags || []).some((t) => fold(t) === fold(ui.tag)))
    && words.every((w) => fold(`${e.id} ${e.name} ${e.description} ${e.recipe || ''} ${(e.roles || []).join(' ')} ${(e.tags || []).join(' ')} ${e.author}`).includes(w)));
  const updates = view.entries.filter((e) => ['update', 'conflict'].includes(e.installed?.state));
  $('updates-sec').hidden = !updates.length;
  $('updates').replaceChildren(...updates.map((e) => card(e, { row: true })));
  $('items').replaceChildren(...shown.map((e) => card(e)));
  $('none').hidden = !cats.length || shown.length > 0 || !view.entries.length;
  const n = view.entries.length;
  $('count').textContent = n ? `${n} élément${n > 1 ? 's' : ''}` : '';
  const errors = cats.filter((c) => c.error).map((c) => `${c.cat.name} : ${c.error}`);
  if (errors.length) status(errors.join(' — '), true);
  else if (cats.length && !n) status(cats.every((c) => c.empty) ? 'Catalogue encore vide : partagez le premier élément depuis « Mes pages » ou les réglages des skills.' : 'Lecture des catalogues…');
}

async function reload() {
  settings = await getSettings();
  view = await catalogView(settings);
  paint();
}

/** Relit les catalogues (périmés, ou tous), puis suit les partages dont la pull request a été fusionnée. */
async function refresh(force = false) {
  if (!catalogsOf(settings).length) { await reload(); return; }
  status('Mise à jour des catalogues…');
  const errors = await syncCatalogs(settings, { force });
  await reload();
  if (await adoptMerged(settings, view)) await reload();
  if (!Object.keys(errors).length && !view.catalogs.some((c) => c.error)) status('');
}

$('filter').addEventListener('input', paint);
$('catalog-filter').addEventListener('change', (e) => { ui.catalog = e.target.value; paint(); });
$('tag-filter').addEventListener('change', (e) => { ui.tag = e.target.value; paint(); });
$('role-filter').addEventListener('change', async (e) => {
  ui.role = e.target.value;
  paint();
  settings = await saveSettings({ share: { role: ui.role } }); // le métier choisi devient le filtre par défaut
});
$('refresh').addEventListener('click', () => refresh(true));
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const item = parseFile(await file.text());
    const { data } = fromFiles(item.type, item.id, item.files);
    const what = { skill: `le skill « ${data.name} » (/${item.id})`, page: `la page « ${data.title} »`, app: `l'app « ${data.name} »` }[item.type];
    const run = item.type === 'app' ? `\n\n${data.static ? 'Servie par Mia, sans commande.' : `Elle lancera : ${data.start.join(' ')}`}\nUne app exécute du code écrit par quelqu'un d'autre : importez seulement celles d'une personne de confiance.` : '';
    if (!confirm(`Importer ${what} ?${run}`)) return;
    const r = await importItem(settings, item);
    status(`✓ Importé : ${r.type === 'skill' ? `/${r.id}` : r.name}.`);
  } catch (err) { status(`✗ ${err.message}`, true); }
});

if (!shareOn(settings)) {
  status('Le partage est désactivé (Réglages → Mémoire & skills → Partage).', true);
} else {
  await reload();
  refresh();
}
