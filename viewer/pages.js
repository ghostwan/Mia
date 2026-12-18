// « Mes pages » : toutes les pages web générées par Mia, en vignettes, au même endroit.
import { getPages, deletePage } from '../lib/storage.js';
import { fold } from '../lib/favorites.js';
import { icon } from '../sidepanel/icons.js';
import { downloadPage, askMia } from './common.js';
import { getSettings } from '../lib/storage.js';
import { appsEnabled, listApps, openApp, stopApp } from '../lib/apps.js';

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
    frames.set(frame.contentWindow, pages.find((p) => p.id === target.dataset.id));
    frame.src = 'sandbox.html';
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
  tools.append(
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

// Applications locales (expérimental) : « Ouvrir » lance le serveur au besoin (hôte natif), puis ouvre le site.
const appsSettingsUrl = chrome.runtime.getURL('options/options.html#perso');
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
    label(a.problem ? `app.json à corriger : ${a.problem}` : a.changed ? 'Modifiée depuis votre autorisation' : 'À autoriser dans les réglages');
    dot.classList.add('warn');
    const go = Object.assign(document.createElement('a'), { href: appsSettingsUrl, target: '_blank', textContent: 'Réglages' });
    acts.append(go);
  } else {
    label(a.running ? `En marche · ${a.url.replace(/^http:\/\//, '')}` : 'Arrêtée · démarre à l’ouverture');
    dot.classList.toggle('on', !!a.running);
    const open = btn('', 'primary', async (b) => { b.textContent = a.running ? 'Ouverture…' : 'Démarrage…'; await openApp(settings, a.id); });
    open.append(icon('external'), 'Ouvrir');
    acts.append(open);
    if (a.running && a.managed) acts.append(btn('Arrêter', '', () => stopApp(settings, a.id)));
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
await render();
last = signature(pages);
