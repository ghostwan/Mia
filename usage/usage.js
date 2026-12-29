// Consommation en tokens : historique par jour, mois ou trimestre, ce qui consomme et comment réduire (lib/tokenlog.js).
// Une colonne du graphique se choisit d'un clic : tout ce qui est dessous porte alors sur cette période.
import { getSettings } from '../lib/storage.js';
import { allConversations } from '../lib/oldchats.js';
import { icon } from '../sidepanel/icons.js';
import { readUsage, periods, flatten, total, tokensOf, groupBy, savings, firstDay, isAgent, UNITS, FAMILIES, PARTS, useLabel, engineLabel } from '../lib/tokenlog.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
const color = (node, value) => { node.style.background = value; return node; };
const key = (family) => color(el('i'), `var(--f-${family})`);

const nb = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
/** « 850 », « 12,3 k », « 1,2 M ». */
const short = (n) => {
  const v = Math.round(n || 0);
  if (v < 1000) return nb.format(v);
  const [x, unit] = v < 999500 ? [v / 1000, 'k'] : [v / 1e6, 'M'];
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: x < 100 ? 1 : 0 }).format(x)} ${unit}`;
};
/** Ce que compte `n` : des demandes (agent local), des appels au modèle (API), ou les deux. */
function unitOf(rows) {
  const agent = rows.some((r) => isAgent(r.engine));
  if (agent && rows.some((r) => !isAgent(r.engine))) return { title: 'Demandes et appels', one: 'demande ou appel', many: 'demandes et appels' };
  return agent ? { title: 'Demandes', one: 'demande', many: 'demandes' } : { title: 'Appels au modèle', one: 'appel', many: 'appels' };
}
const longDay = (iso) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00`));
const pct = (r) => (r > 0 && r < 0.01 ? '< 1 %' : `${Math.round(r * 100)} %`);
const openSettings = (where) => chrome.tabs.create({ url: chrome.runtime.getURL(`options/options.html#${where}`) });
const openConv = (id) => chrome.tabs.create({ url: chrome.runtime.getURL(`sidepanel/sidepanel.html?conv=${encodeURIComponent(id)}`) });

const state = { unit: UNITS[location.hash.slice(1)] ? location.hash.slice(1) : 'day', picked: null, scope: 'all' };
let data = { own: [], others: [] };
let settings = {};
let titles = new Map();

/** Graduation ronde au-dessus du maximum : [pas, nombre de pas]. */
function scale(max) {
  const raw = Math.max(max, 1) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].find((m) => m * p >= raw) * p);
  return [step, Math.max(1, Math.ceil(max / step))];
}

function showTip(target, period, cells, sum) {
  const tip = $('tip');
  tip.replaceChildren(el('strong', { textContent: period.long }),
    ...(sum ? cells.filter(([, v]) => v).map(([f, v]) => el('div', {}, key(f), el('b', { textContent: short(v) }), el('span', { textContent: FAMILIES[f] }))) : [el('span', { className: 'muted', textContent: 'Rien de compté' })]),
    ...(sum ? [el('div', {}, el('i'), el('b', { textContent: short(sum) }), el('span', { textContent: 'au total' }))] : []));
  tip.hidden = false;
  const r = target.getBoundingClientRect();
  const w = tip.offsetWidth;
  const left = r.right + 8 + w < innerWidth ? r.right + 8 : r.left - 8 - w;
  tip.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`;
  tip.style.top = `${Math.max(8, r.top + 10)}px`;
}
const hideTip = () => { $('tip').hidden = true; };

function drawChart(list, rows) {
  const families = Object.keys(FAMILIES);
  const cells = list.map((p) => {
    const mine = rows.filter((r) => r.bucket === p.key);
    return families.map((f) => [f, tokensOf(total(mine.filter((r) => r.family === f)))]);
  });
  const sums = cells.map((c) => c.reduce((n, [, v]) => n + v, 0));
  const [step, steps] = scale(Math.max(...sums));
  const top = step * steps;
  const used = families.filter((f, i) => cells.some((c) => c[i][1]));
  $('legend').replaceChildren(...used.map((f) => el('span', {}, key(f), FAMILIES[f])));

  const at = (i) => `${(i / steps) * 100}%`;
  const y = el('div', { className: 'y', ariaHidden: 'true' });
  const plot = el('div', { className: `plot${state.picked ? ' picked' : ''}` });
  for (let i = 0; i <= steps; i++) {
    y.append(Object.assign(el('span', { textContent: short(i * step) }), { style: `bottom:${at(i)}` }));
    if (i) plot.append(Object.assign(el('div', { className: 'grid' }), { style: `bottom:${at(i)}` }));
  }
  const height = 190;
  list.forEach((p, i) => {
    const seen = cells[i].filter(([, v]) => v);
    const gaps = 2 * Math.max(0, seen.length - 1);
    const full = (sums[i] / top) * height;
    const stack = el('span', { className: 'stack' }, ...seen.map(([f, v]) => {
      const seg = key(f);
      seg.style.height = `${Math.max(1, (v / sums[i]) * Math.max(0, full - gaps))}px`;
      return seg;
    }));
    const b = el('button', { type: 'button', ariaLabel: `${p.long} : ${short(sums[i])} tokens` }, stack);
    b.dataset.key = p.key;
    b.setAttribute('aria-pressed', String(state.picked === p.key));
    b.addEventListener('click', () => { state.picked = state.picked === p.key ? null : p.key; hideTip(); render(); $('chart').querySelector(`[data-key="${p.key}"]`)?.focus({ focusVisible: false, preventScroll: true }); });
    for (const ev of ['pointerenter', 'focus']) b.addEventListener(ev, () => showTip(b, p, cells[i], sums[i]));
    for (const ev of ['pointerleave', 'blur']) b.addEventListener(ev, hideTip);
    plot.append(b);
  });
  // Dates : une sur n pour qu'elles tiennent, la dernière période toujours nommée.
  const every = Math.ceil(list.length / (innerWidth < 560 ? 4 : state.unit === 'day' ? 6 : 12));
  const x = el('div', { className: 'x', ariaHidden: 'true' }, ...list.map((p, i) => el('span', { textContent: (list.length - 1 - i) % every ? '' : p.short })));
  $('chart').replaceChildren(y, plot, x);

  const head = el('tr', {}, ...[UNITS[state.unit].label, ...used.map((f) => FAMILIES[f]), 'Total'].map((t) => el('th', { textContent: t, scope: 'col' })));
  const lines = list.map((p, i) => [p, i]).filter(([, i]) => sums[i]).reverse()
    .map(([p, i]) => el('tr', {}, el('td', { textContent: p.short }), ...used.map((f) => el('td', { textContent: short(cells[i][families.indexOf(f)][1]) })), el('td', { textContent: short(sums[i]) })));
  $('table').replaceChildren(el('table', {}, el('thead', {}, head), el('tbody', {}, ...lines)));
}

/** Liste à barres : [{ name, value, share, detail, fill, open }]. */
function bars(id, list) {
  const max = Math.max(...list.map((x) => x.value), 1);
  $(id).replaceChildren(...(list.length ? list.map((x) => {
    const name = x.open ? el('a', { className: 'name', href: '#', textContent: x.name, title: x.name }) : el('span', { className: 'name', textContent: x.name, title: x.name });
    if (x.open) name.addEventListener('click', (e) => { e.preventDefault(); x.open(); });
    const fill = el('i'); fill.style.width = `${(x.value / max) * 100}%`; if (x.fill) color(fill, x.fill);
    return el('li', { title: x.detail || '' }, name, el('span', { className: 'val' }, el('b', { textContent: short(x.value) }), ` · ${pct(x.share)}`), el('span', { className: 'track' }, fill));
  }) : [el('li', { className: 'muted', textContent: 'Rien de compté sur cette période.' })]));
}

const TIPS = {
  tools: (t) => ['Outils de Mia', `Leur description part à chaque appel : ${pct(t.share)} de la consommation. Coupez les services que vous n’utilisez pas.`, 'Services'],
  agent: (t) => ['Consignes et connecteurs de l’agent local', `Environ ${pct(t.share)} de la consommation, relu à chaque appel. Coupez pour Mia les connecteurs MCP inutiles.`, 'Connecteurs'],
  ctx: (t) => ['Pages et pièces jointes', `${pct(t.share)} de la consommation : une page jointe est relue à chaque question. Sélectionnez le passage utile, ou retirez la page avant d’envoyer.`],
  res: (t) => ['Résultats d’outils', `${pct(t.share)} de la consommation. Une question précise (un ticket, une période, une personne) ramène moins de texte.`],
  conv: (t) => [`Conversation « ${titleOf(t.conv)} »`, `${short(t.value)} tokens relus en moyenne à chaque appel, ${pct(t.share)} de la consommation. Compactez-la (/compact), ou repartez d’une conversation neuve.`, titles.has(t.conv) && 'Ouvrir'],
  bg: (t) => ['Tâches de fond', `${pct(t.share)} de la consommation sans que vous demandiez rien, surtout : ${useLabel(t.use).toLowerCase()}. Espacez-les ou coupez celles qui ne servent plus.`],
  task: (t) => [useLabel(t.use), `${pct(t.share)} de la consommation avec le modèle du chat. Un modèle plus léger suffit souvent pour cette tâche.`, 'Choisir'],
  premium: (t) => [t.model, `${nb.format(t.value)} requêtes premium par demande : c’est ce que Copilot facture, quelle que soit la longueur. Gardez ce modèle pour les demandes difficiles.`, 'Modèles'],
};
const TIP_ICONS = { tools: 'server', agent: 'plug', ctx: 'pages', res: 'search', conv: 'compact', bg: 'refresh', task: 'bulb', premium: 'zap' };
const titleOf = (id) => titles.get(id) || 'Conversation supprimée ou d’un autre ordinateur';

function drawTips(sel) {
  const tips = savings(sel, settings);
  $('tips-card').hidden = !tips.length;
  $('tips').replaceChildren(...tips.map((t) => {
    const [title, text, action] = TIPS[t.id](t);
    const b = action && el('button', { className: 'small', textContent: action });
    if (b) b.addEventListener('click', () => (t.conv ? openConv(t.conv) : openSettings(t.settings)));
    return el('li', {}, icon(TIP_ICONS[t.id]), el('div', { className: 'what' }, el('strong', { textContent: title }), el('small', { textContent: text })), b || '');
  }));
}

function render() {
  for (const b of $('units').children) b.setAttribute('aria-pressed', String(b.dataset.unit === state.unit));
  $('scope').hidden = !data.others.length;
  $('off').hidden = settings.usage?.history !== false;
  const items = state.scope === 'own' ? data.own : [...data.own, ...data.others];
  const list = periods(state.unit);
  const shown = new Set(list.map((p) => p.key));
  const flat = flatten(items, state.unit);
  const rows = flat.rows.filter((r) => shown.has(r.bucket));
  const convs = flat.convs.filter((r) => shown.has(r.bucket));
  $('empty').hidden = rows.length > 0;
  $('content').hidden = !rows.length;
  if (!rows.length) return;
  if (!shown.has(state.picked)) state.picked = null;
  const n = UNITS[state.unit].count;
  $('chart-title').textContent = { day: 'Tokens par jour', month: 'Tokens par mois', quarter: 'Tokens par trimestre' }[state.unit];
  $('whole').hidden = !state.picked;
  drawChart(list, rows);

  const on = (r) => !state.picked || r.bucket === state.picked;
  const sel = { rows: rows.filter(on), convs: convs.filter(on) };
  const all = total(sel.rows);
  const sum = tokensOf(all) || 1;
  $('period').textContent = state.picked ? list.find((p) => p.key === state.picked).long : { day: `${n} derniers jours`, month: `${n} derniers mois`, quarter: `${n} derniers trimestres` }[state.unit];
  const unit = unitOf(sel.rows);
  const tile = (label, value, title = '') => el('div', { className: 'tile', title }, el('span', { textContent: label }), el('b', { textContent: value }));
  $('tiles').replaceChildren(
    tile('Tokens', short(tokensOf(all)), `Lus : ${short(all.in)} · écrits : ${short(all.out)}`),
    tile(unit.title, nb.format(all.n || 0), 'Avec un agent local (Copilot CLI, Claude Code), une demande compte pour un, même si l’agent appelle plusieurs fois le modèle. Avec une API, chaque appel au modèle est compté.'),
    tile(unit.one === 'demande ou appel' ? 'Tokens en moyenne' : `Tokens par ${unit.one}`, short(tokensOf(all) / (all.n || 1))),
    tile('Écrits par le modèle', short(all.out), all.think ? `Dont ${short(all.think)} de réflexion` : ''),
    ...(all.hit ? [tile('Relus en cache', pct(all.hit / (all.in || 1)), 'Part de ce que le modèle lit déjà vue peu avant : facturée bien moins cher par la plupart des fournisseurs.')] : []),
    ...(all.prem ? [tile('Requêtes premium', nb.format(all.prem), 'D’après le multiplicateur de chaque modèle annoncé par la CLI Copilot.')] : []));
  $('counted').textContent = `Tokens : entrée + sortie, cache compris. Échanges passés par Mia seulement, comptés depuis le ${longDay(firstDay(items))}.`;
  $('estimated').hidden = !all.est;
  $('estimated').textContent = all.est === all.n ? 'Chiffres estimés d’après la taille des textes : le fournisseur ne donne pas sa consommation.'
    : `${pct((all.est || 0) / all.n)} des ${unit.many} sont estimés d’après la taille des textes : le fournisseur n’a pas donné leur consommation.`;
  drawTips(sel);

  const detail = (c, u = unit) => `${nb.format(c.n || 0)} ${c.n > 1 ? u.many : u.one} · lus : ${short(c.in)} · écrits : ${short(c.out)}`;
  const top = (groups, max) => (groups.length <= max ? groups : [...groups.slice(0, max - 1), { key: null, cell: total(groups.slice(max - 1)) }]);
  const familyOfUse = new Map(sel.rows.map((r) => [r.use, r.family]));
  bars('by-use', top(groupBy(sel.rows, (r) => r.use), 8).map((g) => ({ name: g.key === null ? 'Le reste' : useLabel(g.key), value: tokensOf(g.cell), share: tokensOf(g.cell) / sum, detail: detail(g.cell), fill: `var(--f-${familyOfUse.get(g.key) || 'other'})` })));
  const read = Object.keys(PARTS).reduce((a, k) => a + (all[k] || 0), 0) || 1;
  bars('by-part', Object.entries(PARTS).filter(([k]) => all[k]).map(([k, name]) => ({ name, value: all[k], share: all[k] / read })).sort((a, b) => b.value - a.value));
  bars('by-model', top(groupBy(sel.rows, (r) => `${r.engine}|${r.model}`), 6).map((g) => {
    const [engine, model] = (g.key || '').split('|');
    return { name: g.key === null ? 'Les autres' : `${model || 'Modèle par défaut'} — ${engineLabel(engine)}`, value: tokensOf(g.cell), share: tokensOf(g.cell) / sum, detail: detail(g.cell, g.key === null ? unit : unitOf([{ engine }])) + (g.cell.prem ? ` · ${nb.format(g.cell.prem)} requêtes premium` : '') };
  }));
  bars('by-conv', groupBy(sel.convs, (r) => r.conv).slice(0, 6).map((g) => ({ name: titleOf(g.key), value: tokensOf(g.cell), share: tokensOf(g.cell) / sum, detail: detail(g.cell), open: titles.has(g.key) ? () => openConv(g.key) : null })));
}

async function load() {
  const [usage, s, convs] = await Promise.all([readUsage(), getSettings(), allConversations()]);
  data = usage; settings = s;
  titles = new Map(convs.map((c) => [c.id, c.title || 'Sans titre']));
  render();
}

$('units').append(...Object.entries(UNITS).map(([unit, { label }]) => {
  const b = el('button', { type: 'button', textContent: label });
  b.dataset.unit = unit;
  b.addEventListener('click', () => { state.unit = unit; state.picked = null; history.replaceState(null, '', `#${unit}`); render(); });
  return b;
}));
$('scope').addEventListener('change', (e) => { state.scope = e.target.value; render(); });
$('whole').addEventListener('click', () => { state.picked = null; render(); });
$('open-settings').append(icon('settings'));
$('open-settings').addEventListener('click', () => openSettings('perso/usage-history'));
let narrow = innerWidth < 560;
addEventListener('resize', () => { if (narrow !== innerWidth < 560) { narrow = !narrow; render(); } });
// Un échange en cours ailleurs : la page suit, sans rafale.
let timer = 0;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !Object.keys(changes).some((k) => k.startsWith('tokenUsage') || k === 'settings')) return;
  clearTimeout(timer); timer = setTimeout(load, 500);
});
load();
