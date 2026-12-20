// « Mes pages » : toutes les pages web générées par Mia, en vignettes, au même endroit.
import { getPages, deletePage } from '../lib/storage.js';
import { showIsolated } from '../lib/firefox.js';
import { fold } from '../lib/favorites.js';
import { icon } from '../sidepanel/icons.js';
import { downloadPage, askMia, askMiaApp, askRecipe } from './common.js';
import { getSettings } from '../lib/storage.js';
import { appsEnabled, listApps, openApp, stopApp } from '../lib/apps.js';
import { shareOn, catalogView, syncCatalogs, catalogsOf } from '../lib/catalog.js';
import { openShareDialog, openUpdateDialog, openConflictDialog, shareChip, republishes, republishTitle } from './share.js';

const $ = (id) => document.getElementById(id);
const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const viewerUrl = (id) => chrome.runtime.getURL(`viewer/viewer.html?id=${id}`);

$('search-icon').replaceWith(icon('search'));
$('new').append(icon('plus'), 'Nouvelle page');
$('new').addEventListener('click', () => askMia(null));

let pages = [];
// Vignettes : chaque cadre isolé (sandbox.html) reçoit le HTML de sa page quand il se signale.
const frames = new Map();
window.addEventListener('message', (e) => {
  const page = frames.get(e.source);
  if (page && e.data?.type === 'mia-ready') e.source.postMessage({ type: 'mia-render', html: page.html, state: page.state || [], external: !!page.external }, '*');
});
// Les vignettes ne sont chargées qu'en approchant de l'écran (jusqu'à 100 pages).
const lazy = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    lazy.unobserve(target);
    const frame = document.createElement('iframe');
    frame.title = 'Aperçu';
    frame.tabIndex = -1;
    target.append(frame);
    const page = pages.find((p) => p.id === target.dataset.id);
    frames.set(frame.contentWindow, page);
    showIsolated(frame, 'sandbox.html', page?.html, page?.external);
  }
}, { rootMargin: '300px' });

function toolButton(name, title, onClick, className = '') {
  const b = Object.assign(document.createElement('button'), { title, className });
  b.setAttribute('aria-label', title);
  b.append(icon(name));
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

function card(page) {
  const open = () => { location.href = viewerUrl(page.id); };
  const el = Object.assign(document.createElement('article'), { className: 'card', tabIndex: 0 });
  el.dataset.id = page.id;
  const thumb = Object.assign(document.createElement('div'), { className: 'thumb' });
  thumb.dataset.id = page.id;
  const info = Object.assign(document.createElement('div'), { className: 'info' });
  info.append(
    Object.assign(document.createElement('div'), { className: 'title', textContent: page.title, title: page.title }),
    Object.assign(document.createElement('div'), { className: 'summary', textContent: page.summary || '' }),
    Object.assign(document.createElement('div'), { className: 'date', textContent: fmt.format(page.updatedAt || page.createdAt) }),
  );
  if (page.external) info.querySelector('.date').append(Object.assign(document.createElement('span'), { className: 'ext', textContent: 'Contenu externe', title: 'Cette page charge des sites tiers à chaque ouverture' }));
  const tools = Object.assign(document.createElement('div'), { className: 'tools' });
  const inst = shared.get(`page:${page.id}`);
  if (inst) info.querySelector('.date').append(shareChip(inst));
  tools.append(
    ...(inst && ['update', 'conflict'].includes(inst.state) ? [toolButton('refresh', inst.state === 'update' ? 'Mettre à jour depuis le catalogue' : 'Modifiée ici et dans le catalogue : résoudre', () => (inst.state === 'update' ? openUpdateDialog : openConflictDialog)(shareSettings, inst, { onDone: refreshShared }))] : []),
    ...(shareSettings && shareOn(shareSettings) ? [toolButton('share', republishes(inst) ? republishTitle(inst) : 'Partager', () => openShareDialog(shareSettings, { type: 'page', id: page.id, name: page.title, data: page, source: page.source || null }, { onDone: refreshShared }), republishes(inst) ? 'republish' : '')] : []),
    ...(page.recipe ? [toolButton('sparkles', 'Refaire avec mes données', () => askRecipe(page))] : []),
    toolButton('pen', 'Retoucher avec Mia', () => askMia(page)),
    toolButton('download', 'Télécharger en .html', () => downloadPage(page)),
    toolButton('trash', 'Supprimer', async () => { if (confirm(`Supprimer « ${page.title} » ?`)) await deletePage(page.id); }, 'danger'),
  );
  el.append(thumb, info, tools);
  el.addEventListener('click', open);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) open(); });
  lazy.observe(thumb);
  return el;
}

function applyFilter() {
  const words = fold($('filter').value).split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const el of $('grid').children) {
    const page = pages.find((p) => p.id === el.dataset.id);
    const hay = fold(`${page.title} ${page.summary || ''}`);
    el.hidden = !words.every((w) => hay.includes(w));
    if (!el.hidden) shown++;
  }
  $('none').hidden = !pages.length || shown > 0;
}

async function render() {
  pages = await getPages();
  frames.clear();
  lazy.disconnect();
  $('grid').replaceChildren(...pages.map(card));
  $('count').textContent = pages.length ? `${pages.length} page${pages.length > 1 ? 's' : ''}` : '';
  $('empty').hidden = pages.length > 0;
  applyFilter();
}

// Partage (lib/catalog.js) : repère des éléments venus d'un catalogue, lien vers le catalogue avec les mises à jour.
let shareSettings = null;
const shared = new Map(); // « type:id » → élément installé (état, entrée du catalogue)
async function refreshShared({ sync = false } = {}) {
  shareSettings = await getSettings();
  const on = shareOn(shareSettings);
  $('catalog').hidden = !on;
  if (!on) { shared.clear(); return; }
  if (sync && catalogsOf(shareSettings).length) await syncCatalogs(shareSettings).catch(() => {});
  const view = await catalogView(shareSettings).catch(() => ({ installed: [] }));
  shared.clear();
  for (const i of view.installed) shared.set(`${i.local.type}:${i.local.id}`, i);
  const n = view.installed.filter((i) => ['update', 'conflict'].includes(i.state)).length;
  $('catalog').replaceChildren(icon('catalog'), 'Catalogue', ...(n ? [Object.assign(document.createElement('span'), { className: 'share-chip maj', textContent: String(n), title: `${n} mise${n > 1 ? 's' : ''} à jour en attente` })] : []));
  await render();
  renderApps();
}

// Applications locales (expérimental) : « Ouvrir » lance le serveur au besoin (hôte natif), puis ouvre le site.
const appsSettingsUrl = chrome.runtime.getURL('options/options.html#services/apps');
async function renderApps() {
  const settings = await getSettings();
  $('apps-sec').hidden = !appsEnabled(settings);
  if (!appsEnabled(settings)) return;
  let found;
  try { found = await listApps(settings); } catch (e) {
    $('apps-msg').hidden = false; $('apps-msg').textContent = `Applications indisponibles : ${e.message}`; $('apps-grid').replaceChildren(); return;
  }
  $('apps-msg').hidden = found.apps.length > 0;
  $('apps-msg').textContent = `Aucune application dans ${found.dir}.`;
  $('apps-grid').replaceChildren(...found.apps.map((a) => appCard(settings, a)));
}
function appCard(settings, a) {
  const dot = Object.assign(document.createElement('span'), { className: 'dot' });
  const state = Object.assign(document.createElement('div'), { className: 'state' });
  const label = (t) => state.replaceChildren(dot, t);
  const box = Object.assign(document.createElement('article'), { className: 'app' });
  box.dataset.id = a.id;
  const info = Object.assign(document.createElement('div'), { className: 'info' });
  info.append(Object.assign(document.createElement('div'), { className: 'title', textContent: a.name, title: a.description || a.name }), state);
  const acts = Object.assign(document.createElement('div'), { className: 'acts' });
  const btn = (text, cls, fn) => {
    const b = Object.assign(document.createElement('button'), { className: cls, textContent: text });
    b.addEventListener('click', async () => {
      for (const x of acts.children) x.disabled = true;
      box.classList.remove('err');
      try { await fn(b); } catch (e) { box.classList.add('err'); label(e.message); for (const x of acts.children) x.disabled = false; return; }
      renderApps();
    });
    return b;
  };
  if (a.problem || !a.approved) {
    // État court (la carte est étroite), le détail au survol ; l'autorisation se donne dans les réglages, qui montrent la commande.
    label(a.problem ? `app.json à corriger : ${a.problem}` : a.changed ? 'À réautoriser' : 'À autoriser');
    state.title = a.problem ? a.problem : a.changed
      ? "L'app a changé depuis votre autorisation : relisez sa commande et autorisez-la de nouveau dans les réglages pour la lancer."
      : "Une app qui a son propre serveur exécute du code sur votre ordinateur : autorisez-la dans les réglages pour la lancer.";
    dot.classList.add('warn');
    const go = Object.assign(document.createElement('a'), { href: appsSettingsUrl, target: '_blank', className: 'button primary', textContent: a.problem ? 'Réglages' : 'Autoriser…' });
    acts.append(go);
  } else {
    label(a.running ? `En marche · ${a.url.replace(/^http:\/\//, '')}` : 'Arrêtée · démarre à l’ouverture');
    dot.classList.toggle('on', !!a.running);
    const open = btn('', 'primary', async (b) => { b.textContent = a.running ? 'Ouverture…' : 'Démarrage…'; await openApp(settings, a.id); });
    open.append(icon('external'), 'Ouvrir');
    acts.append(open);
    if (a.running && a.managed) acts.append(btn('Arrêter', '', () => stopApp(settings, a.id)));
  }
  const inst = shared.get(`app:${a.id}`);
  if (inst) info.querySelector('.title').append(' ', shareChip(inst));
  if (inst && ['update', 'conflict'].includes(inst.state)) {
    const upd = Object.assign(document.createElement('button'), { textContent: inst.state === 'update' ? 'Mettre à jour' : 'Résoudre' });
    upd.addEventListener('click', () => (inst.state === 'update' ? openUpdateDialog : openConflictDialog)(settings, inst, { onDone: refreshShared }));
    acts.append(upd);
  }
  // Retoucher avec Mia, comme une page : la demande est pré-remplie dans le panneau.
  const edit = Object.assign(document.createElement('button'), { title: 'Retoucher avec Mia', className: 'icon-only' });
  edit.setAttribute('aria-label', 'Retoucher avec Mia');
  edit.append(icon('pen'));
  edit.addEventListener('click', () => askMiaApp(a));
  acts.append(edit);
  if (shareOn(settings) && !a.problem) {
    const again = republishes(inst);
    const share = Object.assign(document.createElement('button'), { title: again ? republishTitle(inst) : 'Partager', className: again ? 'republish' : 'icon-only' });
    share.setAttribute('aria-label', again ? 'Republier' : 'Partager');
    share.append(icon('share'), ...(again ? ['Republier'] : []));
    share.addEventListener('click', () => openShareDialog(settings, { type: 'app', id: a.id, name: a.name, data: a, source: a.source || null }, { onDone: refreshShared }));
    acts.append(share);
  }
  box.append(icon('server'), info, acts);
  return box;
}
window.addEventListener('focus', renderApps);
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.settings) renderApps(); });
renderApps();

$('filter').addEventListener('input', applyFilter);
// Une page créée, retouchée ou supprimée (ici, dans le chat ou sur un autre appareil) se reflète aussitôt ;
// le simple état des cases à cocher ne redessine pas la galerie.
let last = '';
const signature = (list) => list.map((p) => `${p.id}:${p.title}:${p.summary || ''}:${p.html.length}:${!!p.external}`).join('|');
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.pages) return;
  const next = signature(changes.pages.newValue || []);
  if (next !== last) { last = next; await render(); }
});
shareSettings = await getSettings(); // bouton « Partager » dès le premier affichage
await render();
last = signature(pages);
refreshShared({ sync: true });
