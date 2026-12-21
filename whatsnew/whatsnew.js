// « Quoi de neuf » : les points forts d'une nouvelle version (whatsnew/highlights.js), présentés en grand, avec de
// quoi activer sur place la fonction qu'ils présentent. Ouverte une fois par le service worker après le passage à
// une nouvelle version (?from=version précédente), ou à la main depuis la page des nouveautés.
import { highlightsFor, baseVersion } from './highlights.js';
import { icon } from '../sidepanel/icons.js';
import { getSettings, saveSettings } from '../lib/storage.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null)); return n; };
const div = (className, ...children) => el('div', { className }, ...children);
const span = (className, textContent = '') => el('span', { className, textContent });

/** Vignettes : maquettes simplifiées de l'interface, sans image à maintenir. */
const ART = {
  request: () => div('mock', div('line', ''), Object.assign(div('line'), { style: 'width:72%' }), span('pill', '2,4 k tokens'),
    div('bars', ...[['Consignes', 38], ['Page jointe', 92], ['Historique', 55], ['Outils', 70]]
      .flatMap(([label, w], i) => [span('', label), Object.assign(span(''), { style: `width:${w}%;animation-delay:${0.3 + i * 0.12}s` })]))),
  skill: () => div('mock', div('code', ...[['---', ''], ['name: ', 'revue-pr'], ['description: ', 'relire une PR'], ['---', ''], ['# ', 'Consignes'], ['1. ', 'Lire le diff…']]
    .flatMap(([k, v], i) => [span('n', String(i + 1)), el('span', {}, span('k', k), v)]))),
  colors: () => div('tabs', ...[['#e8710a', 'Sprint 42'], ['#0f9d76', 'Revue d’archi'], ['#6d3df5', 'Perso']]
    .map(([c, label], i) => Object.assign(div('tabchip', span('dot'), label), { style: `--c:${c};animation-delay:${0.1 + i * 0.1}s` }))),
  env: () => div('mock', el('strong', { textContent: 'Ce skill a besoin de :' }), div('field', el('b', { textContent: 'JIRA_TOKEN' }), span('', '••••••••')),
    div('field', el('b', { textContent: 'JIRA_URL' }), span('', '••••••')), span('btn', 'Lancer')),
};

/** Réglage à un chemin (« experimental.requestView ») : lecture, et patch pour saveSettings. */
const read = (s, path) => path.split('.').reduce((o, k) => o?.[k], s);
const patchFor = (path, value) => path.split('.').reduceRight((v, k) => ({ [k]: v }), value);

const openSettings = (where) => chrome.tabs.create({ url: chrome.runtime.getURL(`options/options.html#${where}`) });

function card(item, settings, i, wide) {
  const art = div('art', ART[item.art]?.() || icon(item.icon, 'i big'));
  const row = div('row');
  if (item.setting) {
    const box = el('input', { type: 'checkbox', checked: !!read(settings, item.setting.path) });
    const label = span('', '');
    const sync = () => { label.textContent = box.checked ? 'Activé' : 'Activer'; };
    box.addEventListener('change', async () => {
      sync();
      try { await saveSettings(patchFor(item.setting.path, box.checked)); } catch (e) { box.checked = !box.checked; sync(); label.textContent = `Échec : ${e.message}`; }
    });
    sync();
    row.append(el('label', { className: 'toggle' }, box, label));
  }
  if (item.settings) row.append(el('button', { type: 'button', className: 'link', textContent: 'Voir dans les réglages', onclick: () => openSettings(item.settings) }, icon('next')));
  const c = el('article', { className: `card${wide ? ' wide' : ''}` }, art,
    div('body', el('h2', {}, icon(item.icon), item.title, item.setting?.experimental ? span('badge', 'Expérimental') : null),
      el('p', { textContent: item.text }), row.childNodes.length ? row : null));
  c.style.setProperty('--tint', item.tint || 'var(--accent)');
  c.style.animationDelay = `${0.08 * i}s`;
  return c;
}

const params = new URLSearchParams(location.search);
const current = chrome.runtime.getManifest().version;
const groups = highlightsFor(current, params.get('from') || '');
const [major, minor] = baseVersion(current).split('.');
document.getElementById('title').textContent = groups[0]?.upcoming ? 'Bientôt dans Mia' : `Mia ${major}.${minor}`;
if (params.get('from')) document.getElementById('eyebrow').textContent = 'Mise à jour installée';
document.getElementById('tagline').textContent = groups[0]?.tagline || 'Pas de point fort à présenter pour cette version : le détail est dans toutes les nouveautés.';

const settings = await getSettings();
const items = groups.flatMap((g) => g.items);
// Une fonction à activer ouvre la page en grand ; les autres suivent en grille.
const first = items.findIndex((it) => it.setting);
document.getElementById('cards').replaceChildren(...items.map((it, i) => card(it, settings, i, i === first)).sort((a, b) => b.classList.contains('wide') - a.classList.contains('wide')));

const optOut = document.getElementById('whats-new');
optOut.checked = settings.whatsNew !== false;
optOut.addEventListener('change', () => saveSettings({ whatsNew: optOut.checked }));
document.getElementById('done').addEventListener('click', async () => {
  const tab = await chrome.tabs.getCurrent().catch(() => null);
  if (tab?.id != null) chrome.tabs.remove(tab.id); else window.close();
});
