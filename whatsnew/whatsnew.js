// « Quoi de neuf » : les points forts de chaque version (whatsnew/highlights.js), présentés en grand, une section
// par version, avec de quoi activer sur place la fonction qu'ils présentent. Ouverte une fois par le service worker
// après le passage à une nouvelle version (?from=version précédente : ce qui est arrivé depuis), ou à la main
// depuis la page des nouveautés (toutes les versions).
import { highlightsFor, baseVersion, cmpVersion } from './highlights.js';
import { icon } from '../sidepanel/icons.js';
import { getSettings, saveSettings } from '../lib/storage.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null)); return n; };
const div = (className, ...children) => el('div', { className }, ...children);
const span = (className, textContent = '') => el('span', { className, textContent });
const styled = (node, style) => { node.style.cssText = style; return node; };

/** Vignettes : maquettes simplifiées de l'interface, sans image à maintenir. */
const ART = {
  tokens: () => div('mock', el('strong', { textContent: 'Tokens par jour' }), div('columns', ...[[30, 14, 10], [44, 20, 0], [26, 10, 16], [58, 24, 12], [36, 12, 8], [22, 16, 0], [48, 18, 14]]
    .map((c, i) => styled(div('column', ...c.map((h) => styled(el('i'), `height:${h}px`))), `animation-delay:${0.1 + i * 0.07}s`))), span('pill', 'Pour réduire : compacter')),
  tabicons: () => div('tabs', ...[['#e8710a', 'rocket', 'Projet Lune'], ['#d6336c', 'heart', 'Cadeaux de Noël'], ['#1c1b22', 'book', 'Notes de lecture']]
    .map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`))),
  defmodel: () => div('mock', div('field', el('b', { textContent: 'Par défaut' }), span('val', 'Sonnet')),
    div('field', el('b', { textContent: 'Routines' }), span('val', 'Par défaut')), div('field', el('b', { textContent: 'Cette conversation' }), span('pick', 'Opus'))),
  reload: () => div('tabs', styled(div('spin', icon('refresh')), ''), ...[['#0f9d76', 'chat', 'Conversation'], ['#6d3df5', 'todo', 'To-do'], ['#257de0', 'chart', 'Tableau de bord']]
    .map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.5 + i * 0.15}s`))),
  launch: () => div('launch', ...[['todo', 'To-do', '#6d3df5'], ['chart', 'Tableau', '#257de0'], ['pages', 'Suivi', '#d6336c']]
    .map(([ic, label, c], i) => styled(div('lbtn', styled(div('ticon', icon(ic)), `--c:${c}`), span('', label)), `animation-delay:${0.1 + i * 0.12}s`))),
  rename: () => div('mock', span('ask', 'Appelle cette conversation Projet Lune'),
    div('tabchip renamed', styled(div('ticon', icon('mia')), '--c:var(--tint)'), span('', 'Projet Lune'))),
  draft: () => div('mock', div('draft', ...[['Login', 'ok', 'nickel'], ['Géofencing', 'ko', 'marche pas en arrière-plan'], ['Timeline', 'todo', '']]
    .flatMap(([name, st, note], i) => [span('', name), styled(span(`st ${st}`, { ok: 'OK', ko: 'KO', todo: '' }[st]), `animation-delay:${0.2 + i * 0.2}s`), span('note', note)])), span('btn', 'Reporter…')),
  visuals: () => div('mock', el('strong', { textContent: 'Tickets par version' }), div('columns', ...[70, 52, 34, 22].map((h) => styled(div(''), `width:26px;height:${h}px;border-radius:4px 4px 0 0;background:var(--tint)`))),
    styled(span('', '« Sous réserve d’un préavis de 30 jours »'), 'display:block;padding-left:8px;border-left:3px solid var(--tint)')),
  talk: () => div('talk', div('from', ...[['#257de0', 'link', 'Spec paiement'], ['#e8710a', 'todo', 'Relire le contrat'], ['#0f9d76', 'calendar', 'Point projet']]
    .map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`))),
  span('arrow'), div('mock', span('said', 'J’ai lu la spec : deux points restent à trancher.'), span('ask', 'Lesquels ?'), div('line'), styled(div('line'), 'width:62%'))),
  phone: () => div('mock', div('tabchip', styled(div('ticon', icon('server')), '--c:var(--tint)'), span('', 'Mia à distance')),
    span('ask', 'Prépare ma réunion de 14 h'), span('pill', 'Mia a répondu')),
  meeting: () => div('mock', div('tabchip', styled(div('ticon', icon('mic')), '--c:var(--tint)'), span('', 'Point projet, en cours')),
    span('ask', 'Mia, cherche la date de la recette'), span('', 'Le 14 janvier, d’après la spec.')),
  discuss: () => div('mock', el('strong', { textContent: 'Discussion avec Alice' }), div('draft', ...[['Budget', 'ok', 'validé'], ['Date de livraison', 'todo', 'à demander']]
    .flatMap(([name, st, note]) => [span('', name), span(`st ${st}`, st === 'ok' ? 'OK' : ''), span('note', note)]))),
  rooms: () => div('mock', el('strong', { textContent: 'Daily, 09:30' }), div('draft', ...[['Mar. 12', 'ok', 'Salle Ada'], ['Jeu. 14', 'ok', 'Salle Ada'], ['Mar. 19', 'todo', 'recherche…']]
    .flatMap(([day, st, note]) => [span('', day), span(`st ${st}`, st === 'ok' ? 'OK' : ''), span('note', note)]))),
  pins: () => div('mock', div('tabchip', styled(div('ticon', icon('pushpin')), '--c:var(--tint)'), span('', 'Tests de l’application'), span('pill', '4 sur 13')),
    div('line'), styled(div('line'), 'width:80%'), styled(div('line'), 'width:55%')),
  widgets: () => div('mock', el('strong', { textContent: 'Pour quelle période ?' }), span('pill', 'Cette semaine'), span('pill', 'Ce mois-ci'), span('pill', 'Depuis janvier')),
  access: () => div('mock', el('strong', { textContent: 'Accéder à boutique.fr ?' }), styled(div('line'), 'width:80%'), styled(div('line'), 'width:55%'), span('btn', 'Autoriser')),
  request: () => div('mock', div('line'), styled(div('line'), 'width:72%'), span('pill', '2,4 k tokens'),
    div('bars', ...[['Consignes', 38], ['Page jointe', 92], ['Historique', 55], ['Outils', 70], ['Lu en cache', 46]]
      .flatMap(([label, w], i) => [span('', label), styled(span('bar'), `width:${w}%;animation-delay:${0.3 + i * 0.12}s`)]))),
  skill: () => div('mock', div('code', ...[['---', ''], ['name: ', 'revue-pr'], ['description: ', 'relire une PR'], ['---', ''], ['# ', 'Consignes'], ['1. ', 'Lire le diff…']]
    .flatMap(([k, v], i) => [span('n', String(i + 1)), el('span', {}, span('k', k), v)]))),
  colors: () => div('tabs', ...[['#e8710a', 'Sprint 42'], ['#0f9d76', 'Revue d’archi'], ['#6d3df5', 'Vacances']]
    .map(([c, label], i) => styled(div('tabchip', span('dot'), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`))),
  env: () => div('mock', el('strong', { textContent: 'Ce skill a besoin de :' }), div('field', el('b', { textContent: 'JIRA_TOKEN' }), span('', '••••••••')),
    div('field', el('b', { textContent: 'JIRA_URL' }), span('', '••••••')), span('btn', 'Lancer')),
  sidebar: () => div('mock browser', div('page', styled(div('line'), 'width:60%'), div('line'), styled(div('line'), 'width:85%'), div('line'), styled(div('line'), 'width:40%')),
    div('side', div('bub me'), div('bub'), styled(div('bub'), 'width:80%'), div('bub me'))),
  catalog: () => div('cat', ...[['#0f9d76', 'zap', 'Revue de PR', 'Skill', ''], ['#6d3df5', 'pages', 'Suivi d’équipe', 'App', 'MAJ'], ['#1a73e8', 'table', 'Comparatif', 'Page', '']]
    .map(([c, ic, name, kind, up], i) => styled(div('item', styled(div('sq', icon(ic)), `--c:${c}`), el('b', { textContent: name }), span('', kind),
      up ? span('tag up', 'MAJ') : span('tag', 'Installer')), `animation-delay:${0.1 + i * 0.12}s`))),
  models: () => div('chips', ...['Gemini', 'OpenRouter', 'Groq', 'Mistral', 'Ollama']
    .map((n, i) => styled(el('span', { className: 'chip' }, n, el('em', { textContent: i === 4 ? 'local' : 'gratuit' })), `animation-delay:${0.08 * i}s`))),
  app: () => div('mock win', div('bar3', el('i'), el('i'), el('i')),
    div('diff', el('div', { textContent: '  <h1>Suivi d’équipe</h1>' }), el('div', { className: 'del', textContent: '- <button>Ajouter</button>' }),
      el('div', { className: 'add', textContent: '+ <button>Ajouter une tâche</button>' }), el('div', { textContent: '  <ul id="taches"></ul>' }))),
  speakers: () => div('people', ...[['#0f9d76', 'AL', 'Alice', false], ['#e8710a', 'BM', 'Bruno', true], ['#6d3df5', 'CS', 'Chloé', false]]
    .map(([c, ini, name, talk]) => div(`who${talk ? ' talk' : ''}`, styled(div('av', ini), `--c:${c}`), talk ? div('waves', el('i'), el('i'), el('i'), el('i')) : span('', name)))),
  translate: () => div('mock tr', span('src', 'The rollout is gated behind a feature flag.'), span('arrow', ''), span('dst', 'Le déploiement est conditionné à un feature flag.')),
  fullshot: () => div('long', styled(div('line'), 'width:55%'), div('block'), div('line'), styled(div('line'), 'width:80%'), div('block'), div('line'), styled(div('line'), 'width:65%'), div('block'), span('scan')),
};

/** Réglage à un chemin (« experimental.requestView ») : lecture, et patch pour saveSettings. */
const read = (s, path) => path.split('.').reduce((o, k) => o?.[k], s);
const patchFor = (path, value) => path.split('.').reduceRight((v, k) => ({ [k]: v }), value);
const openSettings = (where) => chrome.tabs.create({ url: chrome.runtime.getURL(`options/options.html#${where}`) });

function card(item, settings) {
  const art = div('art', ART[item.art]?.() || icon(item.icon, 'i big'), item.setting?.experimental ? span('badge', 'Expérimental') : null);
  art.querySelector('.tr .arrow, .talk .arrow')?.append(icon('next'));
  const row = div('row');
  if (item.setting) {
    const box = el('input', { type: 'checkbox', checked: !!read(settings, item.setting.path) });
    const label = span('', '');
    const show = () => { label.textContent = box.checked ? 'Activé' : 'Activer'; };
    box.addEventListener('change', async () => {
      show();
      try { await saveSettings(patchFor(item.setting.path, box.checked)); } catch (e) { box.checked = !box.checked; label.textContent = `Échec : ${e.message}`; }
    });
    show();
    row.append(el('label', { className: 'toggle' }, box, label));
  }
  if (item.settings) row.append(el('button', { type: 'button', className: 'link', textContent: 'Voir dans les réglages', onclick: () => openSettings(item.settings) }, icon('next')));
  const c = el('article', { className: `card ${item.size || ''}`.trim() }, art,
    div('body', el('h3', {}, icon(item.icon), el('span', { textContent: item.title })),
      el('p', { textContent: item.text }), row.childNodes.length ? row : null));
  c.style.setProperty('--tint', item.tint || 'var(--accent)');
  return c;
}

/** CHANGELOG.md découpé en versions : [{ title, version, date, bullets }]. */
async function changelog() {
  try {
    const md = await (await fetch(chrome.runtime.getURL('CHANGELOG.md'))).text();
    return md.split(/^## /m).slice(1).map((block) => {
      const [title, ...rest] = block.split('\n');
      const [name, date = ''] = title.trim().split(' — ');
      return { title: name, version: (name.match(/\d+\.\d+\.\d+/g) || []).at(-1) || '', date, bullets: rest.filter((l) => /^- /.test(l)).length };
    });
  } catch { return []; }
}

const short = (v) => { const [a, b, c] = baseVersion(v).split('.'); return c === '0' ? `${a}.${b}` : `${a}.${b}.${c}`; };
/** Nombre qui défile jusqu'à sa valeur. */
function countUp(node, to) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { node.textContent = to; return; }
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / 1100); node.textContent = Math.round(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

const params = new URLSearchParams(location.search);
const from = params.get('from') || '';
const current = chrome.runtime.getManifest().version;
const groups = highlightsFor(current, from);
const [settings, log] = await Promise.all([getSettings(), changelog()]);

// Entrée du changelog de chaque groupe : « Prochaine version » pour ce qui n'est pas publié.
const entryOf = (g) => (g.upcoming ? log.find((r) => /^Prochaine version/.test(r.title))
  : log.find((r) => r.version && cmpVersion(r.version, g.version) === 0) || log.find((r) => /^Prochaine version/.test(r.title)));
// Depuis quelle version : la précédente (mise à jour), sinon la version publiée juste avant le plus ancien groupe.
const oldest = groups.at(-1);
const since = from || (oldest && log.find((r) => r.version && cmpVersion(r.version, oldest.version) < 0)?.version) || '';

$('title').textContent = groups[0]?.upcoming ? 'Quoi de neuf dans Mia' : `Mia ${short(current)}`;
$('eyebrow').textContent = from ? `Mise à jour installée · depuis la ${short(from)}` : since ? `Tout ce qui est arrivé depuis la ${short(since)}` : 'Quoi de neuf';
$('tagline').textContent = groups[0]?.tagline || 'Pas de point fort à présenter pour cette version : le détail est dans toutes les nouveautés.';

const total = groups.reduce((n, g) => n + (entryOf(g)?.bullets || 0), 0);
const toTry = groups.flatMap((g) => g.items).filter((it) => it.setting).length;
const stats = [[total, total > 1 ? 'nouveautés' : 'nouveauté'], [groups.length, groups.length > 1 ? 'versions' : 'version'], [toTry, 'à activer ici']].filter(([n]) => n > 0);
$('stats').replaceChildren(...stats.map(([n, label], i) => { const b = el('b', { textContent: '0' }); countUp(b, n); return styled(div('stat', b, span('', label)), `animation-delay:${0.15 + i * 0.1}s`); }));

const label = (g) => (g.upcoming ? 'Prochaine version' : `Mia ${short(g.version)}`);
const sections = groups.map((g, i) => {
  const entry = entryOf(g);
  const items = [...g.items].sort((a, b) => (b.size === 'hero') - (a.size === 'hero'));
  return el('section', { className: 'release', id: `v${i}` },
    div('rhead', el('h2', { textContent: label(g) }), entry?.date ? span('when', entry.date) : null,
      entry?.bullets ? el('a', { className: 'count', href: '../changelog/changelog.html', textContent: `${entry.bullets} nouveautés en détail` }) : null,
      groups.length > 1 && i > 0 && g.tagline ? el('p', { textContent: g.tagline }) : null),
    div('grid', ...items.map((it) => card(it, settings))));
});
$('sections').replaceChildren(...sections);

// Chaque carte entre une fois, quand elle arrive à l'écran (en cascade dans une même rangée).
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.body.classList.add('reveal');
  const seen = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => { e.target.style.transitionDelay = `${i * 0.08}s`; e.target.classList.add('in'); seen.unobserve(e.target); });
  }, { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.card, .rhead').forEach((n) => seen.observe(n));
}

// Plusieurs versions : navigation collée en haut, la version visible mise en avant.
if (groups.length > 1) {
  const nav = $('versions');
  const links = groups.map((g, i) => el('a', { href: `#v${i}`, textContent: label(g) }));
  nav.replaceChildren(...links); nav.hidden = false;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) links.forEach((a) => a.classList.toggle('on', a.hash === `#${e.target.id}`));
  }, { rootMargin: '-45% 0px -50% 0px' });
  sections.forEach((s) => io.observe(s));
  // Revenu en haut de page : la première version.
  addEventListener('scroll', () => { if (scrollY < 40) links.forEach((l, k) => l.classList.toggle('on', k === 0)); }, { passive: true });
  links[0].classList.add('on');
}

const optOut = $('whats-new');
optOut.checked = settings.whatsNew !== false;
optOut.addEventListener('change', () => saveSettings({ whatsNew: optOut.checked }));
$('done').addEventListener('click', async () => {
  const tab = await chrome.tabs.getCurrent().catch(() => null);
  if (tab?.id != null) chrome.tabs.remove(tab.id); else window.close();
});
