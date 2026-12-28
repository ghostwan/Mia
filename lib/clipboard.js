// Copie dans le presse-papiers depuis une page de Mia (panneau, pleine page).
// « rich » : HTML mis en forme pour Teams, Outlook, Word, Notion… (clipboardHtml), avec le Markdown en texte brut
// pour les éditeurs qui ne lisent pas le HTML ; « markdown » : le Markdown seul.
import { clipboardHtml, clipboardStyles, stripStyles, TEXT_COLORS } from './markdown.js';

/** Repli sans focus (réponse du modèle en cours, autre fenêtre au premier plan) : permission clipboardWrite. */
function execCopy(text, html) {
  const onCopy = (e) => {
    e.preventDefault();
    if (html) e.clipboardData.setData('text/html', html);
    e.clipboardData.setData('text/plain', text);
  };
  document.addEventListener('copy', onCopy, { once: true, capture: true }); // avant cleanSelectionCopy, qui s'efface alors
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* ok reste faux */ }
  document.removeEventListener('copy', onCopy, { capture: true });
  return ok;
}

/** @returns {Promise<boolean>} vrai si le texte est dans le presse-papiers */
export async function copyText(text, format = 'rich') {
  if (typeof document === 'undefined') return false;
  const html = format === 'markdown' ? '' : `<meta charset="utf-8"><div>${clipboardHtml(text)}</div>`;
  if (html) text = stripStyles(text); // texte brut : sans balises de couleur ni de souligné
  try {
    if (html && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })]);
    } else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return execCopy(text, html);
  }
}

// ---------- Copie d'une sélection (⌘C / Ctrl+C) ----------
// Chrome recopie les styles calculés de la page : son fond à peine teinté devient un surlignage dans Teams.
// On dépose donc les balises de mise en forme seules, avec les mêmes styles en ligne que le bouton Copier.
const KEEP = new Set('P BR STRONG EM U DEL CODE PRE A H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE HR TABLE THEAD TBODY TR TH TD IMG'.split(' '));
const INLINE = new Set(['STRONG', 'EM', 'U', 'DEL', 'A']);
const TABLE = new Set(['TR', 'THEAD', 'TBODY', 'TABLE']);

function bare(node) {
  if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
  const out = document.createDocumentFragment();
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return out;
  if (node.matches?.('.cell-status')) return document.createTextNode(node.matches('.ok') ? '☑' : node.matches('.ko') ? '☒' : '☐');
  if (node.matches?.('input[type=checkbox]')) return document.createTextNode(node.checked ? '☑' : '☐');
  if (node.matches?.('button, input, textarea, select, svg, style, script, .code-head, .visual-tools, .visual-tip')) return out;
  const children = [...node.childNodes].map(bare);
  const color = TEXT_COLORS[node.dataset?.color]; // couleur choisie par l'utilisateur, pas celle de la page
  if (!KEEP.has(node.tagName) && !color) { out.append(...children); return out; }
  const copy = document.createElement(node.tagName);
  if (color) copy.setAttribute('style', `color:${color.hex}`);
  if (node.tagName === 'A') copy.setAttribute('href', node.getAttribute('href') || '');
  if (node.tagName === 'IMG') { copy.setAttribute('src', node.src); copy.alt = node.alt; }
  copy.append(...children);
  return copy;
}

/** HTML de la partie de `range` comprise dans `root`, sans classe ni couleur de la page. */
function rangeHtml(range, root) {
  const part = document.createRange();
  part.selectNodeContents(root);
  if (part.comparePoint(range.endContainer, range.endOffset) === 0) part.setEnd(range.endContainer, range.endOffset);
  if (part.comparePoint(range.startContainer, range.startOffset) === 0) part.setStart(range.startContainer, range.startOffset);
  let content = bare(part.cloneContents());
  // La copie du contenu perd les balises qui l'entourent : gras, lien, liste ou tableau d'où il vient.
  const top = part.commonAncestorContainer;
  let inTable = false;
  for (let n = top; n && n !== root; n = n.parentNode) {
    const tag = n.tagName;
    inTable = TABLE.has(tag) && (inTable || n === top);
    if (!(INLINE.has(tag) || n.dataset?.color || tag === 'CODE' || tag === 'PRE' || inTable || (n === top && (tag === 'UL' || tag === 'OL')))) continue;
    const wrap = bare(n.cloneNode(false));
    wrap.append(content);
    content = wrap;
  }
  const box = document.createElement('div');
  box.append(content);
  return clipboardStyles(box.innerHTML);
}

/** À brancher une fois par page : la copie d'une sélection dans les zones `selector` garde la mise en forme, sans les couleurs de Mia. */
export function cleanSelectionCopy(selector) {
  document.addEventListener('copy', (e) => {
    if (e.defaultPrevented || e.target.closest?.('input, textarea')) return;
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const roots = [...document.querySelectorAll(selector)].filter((r) => range.intersectsNode(r) && r.checkVisibility());
    const html = roots.map((r) => {
      const h = rangeHtml(range, r);
      return getComputedStyle(r).whiteSpace.startsWith('pre') ? h.replace(/\n/g, '<br>') : h; // message tapé : ses retours à la ligne
    }).filter(Boolean);
    if (!html.length) return;
    e.preventDefault();
    e.clipboardData.setData('text/html', `<meta charset="utf-8">${html.length > 1 ? html.map((h) => `<div>${h}</div>`).join('') : html[0]}`);
    e.clipboardData.setData('text/plain', sel.toString());
  });
}
