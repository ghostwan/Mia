// Tableaux des réponses terminées : un clic sur un en-tête trie, un champ filtre, un bouton exporte en CSV ce qui est affiché
// (lib/tabletools.js). Le texte de la réponse ne change pas : les lignes gardent leur `data-line`, donc la saisie dans les
// cellules et la suppression d'une ligne marchent aussi sur un tableau trié.
import { icon } from './icons.js';
import { cellStatus } from '../lib/markdown.js';
import { ROWS_MIN, sortOrder, rowMatches, toCsv } from '../lib/tabletools.js';

const STATUS = { todo: 'À faire', ok: 'OK', ko: 'KO' };
const textOf = (td) => STATUS[cellStatus(td.dataset?.raw || '')] || td.textContent.trim();
const views = new WeakMap(); // réponse → { rang du tableau : { col, dir, query, open } } : gardé quand le fil est redessiné
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

function enableTable(wrap, view, name) {
  const heads = [...wrap.querySelectorAll('thead th')];
  const tbody = wrap.querySelector('tbody');
  const rows = [...tbody.rows]; // ordre de la réponse
  const texts = () => rows.map((tr) => [...tr.cells].map(textOf));
  const count = el('span', { className: 'tb-count' });
  const field = el('input', { type: 'search', placeholder: 'Filtrer les lignes…', ariaLabel: 'Filtrer les lignes', value: view.query || '', autocomplete: 'off' });
  const none = el('div', { className: 'tb-none', textContent: 'Aucune ligne ne correspond.', hidden: true });

  const paint = () => {
    const cells = texts();
    const order = view.dir ? sortOrder(cells, view.col, view.dir) : rows.map((_, i) => i);
    let shown = 0;
    for (const i of order) { rows[i].hidden = !!view.query && !rowMatches(cells[i], view.query); shown += !rows[i].hidden; }
    if (order.some((i, at) => tbody.rows[at] !== rows[i])) tbody.append(...order.map((i) => rows[i]));
    count.textContent = view.query ? `${shown} sur ${rows.length}` : `${rows.length} lignes`;
    none.hidden = !!shown;
    heads.forEach((th, c) => {
      const dir = view.col === c ? view.dir : 0;
      th.setAttribute('aria-sort', dir > 0 ? 'ascending' : dir < 0 ? 'descending' : 'none');
      th.title = dir > 0 ? 'Trier dans l’autre sens' : dir < 0 ? 'Revenir à l’ordre de la réponse' : 'Trier';
    });
  };
  const sort = (c) => {
    const dir = view.col === c ? view.dir : 0;
    Object.assign(view, { col: c, dir: dir === 0 ? 1 : dir > 0 ? -1 : 0 });
    paint();
  };
  heads.forEach((th, c) => {
    th.classList.add('sortable'); th.tabIndex = 0;
    th.append(icon('sort', 'i tb-arrow'));
    th.addEventListener('click', (e) => { if (!e.target.closest('a, button') && window.getSelection()?.isCollapsed !== false) sort(c); });
    th.addEventListener('keydown', (e) => { if (e.target === th && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sort(c); } });
  });

  const tool = (glyph, title, run) => { const b = el('button', { type: 'button', title, ariaLabel: title }, icon(glyph)); b.addEventListener('click', () => run(b)); return b; };
  const toggle = tool('search', 'Filtrer les lignes', () => {
    view.open = !view.open;
    if (!view.open) { view.query = field.value = ''; paint(); }
    show();
    if (view.open) field.focus();
  });
  const show = () => { field.hidden = !view.open; toggle.classList.toggle('on', !!view.open); toggle.setAttribute('aria-expanded', String(!!view.open)); };
  field.addEventListener('input', () => { view.query = field.value.trim(); paint(); });
  field.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); toggle.click(); toggle.focus(); } });
  const save = tool('download', 'Exporter en CSV les lignes affichées', () => {
    const csv = toCsv(heads.map((th) => th.textContent.trim()), [...tbody.rows].filter((tr) => !tr.hidden).map((tr) => [...tr.cells].map(textOf)));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    el('a', { href: url, download: `${name()}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    save.replaceChildren(icon('check')); setTimeout(() => save.replaceChildren(icon('download')), 1500);
  });
  // Sous le tableau : sa première ligne reste à sa place quand le champ s'ouvre.
  wrap.append(none);
  wrap.after(el('div', { className: 'table-bar' }, count, field, el('span', { className: 'visual-tools' }, toggle, save)));
  show(); paint();
}

/** `key` : la réponse (sert à retrouver tri et filtre) ; `name()` : nom du fichier exporté, sans extension. */
export function enableLiveTables(body, key, name) {
  const mine = views.get(key) || views.set(key, {}).get(key);
  [...body.querySelectorAll('.table-wrap')].forEach((wrap, n) => {
    if (wrap.closest('.visual') || wrap.querySelectorAll('tbody tr').length < ROWS_MIN) return;
    enableTable(wrap, mine[n] ||= {}, name);
  });
}
