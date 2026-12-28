// Tableaux des réponses à remplir dans le chat (brouillon) : un clic sur un statut le fait défiler (à faire, OK, KO), un
// clic sur une cellule l'ouvre à la saisie. Le Markdown de la réponse est la seule donnée : `change(ligne, colonne,
// valeur)` l'écrit et renvoie { value } (nouveau contenu brut de la cellule), ou null si le tableau n'est plus là.
import { cellHtml, cellText, cellStatus, nextStatus } from '../lib/markdown.js';
import { icon } from './icons.js';

let active = null; // saisie ouverte : { td, area, line, col, change, done }

const cellOf = (body, line, col) => body.querySelector(`td[data-line="${line}"][data-col="${col}"]`);
const paint = (td, value) => { td.dataset.raw = value; td.innerHTML = cellHtml(value, true); };

export function enableCells(body, { change }) {
  body.addEventListener('click', (e) => {
    const td = e.target.closest('td[data-col]');
    if (!td || e.target.closest('a, textarea, .img-show, img')) return;
    const line = +td.dataset.line; const col = +td.dataset.col;
    if (cellStatus(td.dataset.raw)) {
      if (!e.target.closest('.cell-status')) return;
      const next = change(line, col, nextStatus(td.dataset.raw));
      if (next) { paint(td, next.value); td.querySelector('.cell-status').focus(); }
      return;
    }
    // Un passage sélectionné (pour le citer ou le copier) n'est pas une demande de saisie.
    if (!window.getSelection()?.isCollapsed) return;
    openCell(td, change);
  });
}

/**
 * Corbeille de la ligne de tableau (à gauche, hors du tableau, qui peut défiler) ou de la puce (au bout de la ligne, loin de la
 * case à cocher) survolée, touchée ou en cours de saisie : `removeRow(ligne)`, `removeItem(ligne)` ; sans `removeItem`, les puces n'en ont pas.
 */
export function enableDelete(body, { removeRow, removeItem }) {
  const b = document.createElement('button');
  Object.assign(b, { type: 'button', className: 'row-del', hidden: true });
  b.append(icon('trash'));
  const targets = removeItem ? 'td[data-line], li[data-item]' : 'td[data-line]';
  let line = -1, remove = null;
  const show = (e) => {
    if (b.contains(e.target)) return;
    if (!b.hidden && e.target.matches?.('ul, ol')) return; // marge entre la puce et sa corbeille
    const at = e.target.closest?.(targets);
    b.hidden = !at;
    if (!at) return;
    line = +(at.dataset.item ?? at.dataset.line);
    const item = at.matches('li');
    remove = item ? removeItem : removeRow;
    b.title = b.ariaLabel = !item ? 'Supprimer cette ligne' : at.querySelector('li') ? 'Supprimer cette puce et ses sous-points' : 'Supprimer cette puce';
    const box = body.getBoundingClientRect();
    if (item) {
      // Toujours dans la même colonne, au bord droit : la place y est réservée par la feuille de style.
      b.style.left = `${box.width - 12}px`;
      b.style.top = `${at.getBoundingClientRect().top - box.top + parseFloat(getComputedStyle(at).lineHeight) / 2}px`;
      return;
    }
    const row = at.parentNode.getBoundingClientRect();
    b.style.left = `${at.closest('.table-wrap').getBoundingClientRect().left - box.left}px`;
    b.style.top = `${row.top - box.top + Math.min(row.height, 34) / 2}px`;
  };
  body.addEventListener('pointerover', show);
  body.addEventListener('focusin', show);
  // Au doigt, le pointeur « sort » dès qu'on le lève : la corbeille reste jusqu'à la prochaine ligne touchée.
  body.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') b.hidden = true; });
  b.addEventListener('click', () => { finishCell(true); b.hidden = true; remove(line); });
  body.append(b);
}

function openCell(td, change, { value, start, end } = {}) {
  finishCell(true);
  const line = +td.dataset.line; const col = +td.dataset.col;
  const area = document.createElement('textarea');
  area.rows = 1;
  area.value = value ?? cellText(td.dataset.raw);
  area.setAttribute('aria-label', td.closest('table').querySelectorAll('th')[col]?.textContent || 'Cellule');
  const grow = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };
  td.classList.add('editing');
  td.replaceChildren(area);
  active = { td, area, line, col, change };
  area.addEventListener('input', grow);
  area.addEventListener('blur', () => { if (active?.area === area) finishCell(true); });
  area.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); finishCell(false); }
    if (e.key === 'Enter') { e.preventDefault(); finishCell(true); }
    if (e.key === 'Tab') {
      const cells = [...td.closest('table').querySelectorAll('td[data-col]')].filter((c) => !cellStatus(c.dataset.raw) && !c.parentNode.hidden); // lignes filtrées : passées
      const to = cells[cells.indexOf(td) + (e.shiftKey ? -1 : 1)];
      e.preventDefault();
      finishCell(true);
      if (to) openCell(to, change);
    }
  });
  area.focus({ preventScroll: value !== undefined });
  area.setSelectionRange(start ?? area.value.length, end ?? area.value.length);
  grow();
}

/** Ferme la saisie ouverte, en gardant ou non ce qui est écrit. */
export function finishCell(save) {
  if (!active) return;
  const { td, area, line, col, change } = active;
  active = null;
  const next = save && change(line, col, area.value);
  td.classList.remove('editing');
  paint(td, next ? next.value : td.dataset.raw);
}

/** Le fil va être redessiné : met de côté la saisie ouverte, à rouvrir par resumeCell (null s'il n'y en a pas). */
export function suspendCell() {
  if (!active) return null;
  const { area, line, col, change, td } = active;
  active = null;
  return { line, col, change, value: area.value, start: area.selectionStart, end: area.selectionEnd, body: td.closest('.body') };
}
/** Rouvre la saisie dans la réponse redessinée ; à défaut (autre conversation affichée), ce qui était écrit est gardé. */
export function resumeCell(saved, body) {
  const td = body && cellOf(body, saved.line, saved.col);
  if (td) openCell(td, saved.change, saved); else saved.change(saved.line, saved.col, saved.value);
}
