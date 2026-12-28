// Édition directe du texte d'une réponse : un clic dans un paragraphe, un titre ou un élément de liste y place le curseur, on
// tape. Entrée (ou un clic ailleurs) garde, Échap annule. Le Markdown de la réponse est la seule donnée : chaque mot changé
// y est retrouvé en essayant ses emplacements possibles ; le bon est celui dont le rendu change ce mot-là, et rien d'autre
// (adresses de liens et mise en forme intactes).
import { renderMarkdown } from '../lib/markdown.js';

const TRIES = 40;
const BLOCKS = '.task-text, p, li, h1, h2, h3, h4, h5, h6';
const SKIP = '.visual, .table-report, .table-bar, .tb-none, .copy-code, .run-code, textarea'; // ajouts du panneau, absents du texte de la réponse

let active = null; // édition ouverte : { block, body, text, commit, picked (passage sélectionné puis réécrit : [début, fin]) }

export function textOf(root, until) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let out = '';
  for (let n = walker.nextNode(); n && !(until && (n === until || until.contains(n))); n = walker.nextNode()) if (!n.parentElement?.closest(SKIP)) out += n.data;
  return out;
}
// Texte d'un bloc, avec une marque là où la ligne change sans caractère (<br>, sous-liste) : deux mots n'y sont pas collés.
const BREAK = '\uE000';
function blockText(block) {
  const copy = block.cloneNode(true);
  for (const x of copy.querySelectorAll('br, li')) x.before(BREAK);
  return textOf(copy);
}
export const plain = (text) => text.replaceAll(BREAK, '');
export const readable = (text) => text.replaceAll(BREAK, ' ');

/** Texte affiché d'une réponse. Un <template> est inerte : rien n'y est chargé ni exécuté. */
function shown(src) {
  const t = document.createElement('template');
  t.innerHTML = renderMarkdown(src, { tasks: true, visuals: true });
  return textOf(t.content);
}

/** Remplace dans le Markdown `src` le texte affiché `old`, à la position `start`, par `value` ; null si le reste en serait changé. */
export function replaceShown(src, { start, old, value }) {
  const before = shown(src);
  if (!old || !before.startsWith(old, start)) return null;
  const wanted = before.slice(0, start) + value + before.slice(start + old.length);
  const places = [];
  for (let i = src.indexOf(old); i >= 0; i = src.indexOf(old, i + 1)) places.push(i);
  // La n-ième occurrence affichée est le plus souvent la n-ième du Markdown : on commence par elle.
  let nth = 0;
  for (let i = before.indexOf(old); i >= 0 && i < start; i = before.indexOf(old, i + 1)) nth++;
  const order = places.map((at, i) => [Math.abs(i - nth), at]).sort((a, b) => a[0] - b[0]).slice(0, TRIES);
  for (const raw of new Set([value, value.replace(/\|/g, '\\|')])) {
    for (const [, at] of order) {
      const next = src.slice(0, at) + raw + src.slice(at + old.length);
      if (shown(next) === wanted) return next;
    }
  }
  return null;
}

const tokens = (s) => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) || [];
/** Mots changés entre deux textes de bloc : [{ start, old, value }], positions dans le texte affiché (sans les marques). Un ajout s'appuie sur le mot voisin. */
export function changes(before, after) {
  const a = tokens(before), b = tokens(after);
  let head = 0; while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0; while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail, m = b.length - head - tail;
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[head + i] === b[head + j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const at = (i) => plain(a.slice(0, i).join('')).length;
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[head + i] === b[head + j]) { i++; j++; continue; }
    const from = i, to = j;
    while ((i < n || j < m) && !(i < n && j < m && a[head + i] === b[head + j])) {
      if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) j++; else i++;
    }
    let [s, e] = [head + from, head + i];
    let value = b.slice(head + to, head + j).join('');
    if (s === e && s > 0 && a[s - 1] !== BREAK) { s--; value = a[s] + value; } else if (s === e && e < a.length) { value += a[e]; e++; }
    const last = out.at(-1);
    const start = at(s), old = a.slice(s, e).join('');
    // L'appui est le mot déjà changé juste avant : un seul changement.
    if (last && start < last.start + last.old.length) last.value += value.slice(old.length); else out.push({ start, old, value });
  }
  return out;
}

/** Branche l'édition sur une réponse affichée. `commit({ start, before, after, whole })` : texte du bloc et sa place dans la réponse ;
 *  `whole` : { variant, term }, l'expression sélectionnée puis réécrite. */
export function enableText(body, { commit }) {
  body.addEventListener('click', (e) => {
    if (e.target.closest('a, button, input, textarea, img, summary, td, th, pre, .visual')) return;
    const block = e.target.closest(BLOCKS);
    if (!block || !body.contains(block) || active?.block === block) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || !block.contains(sel.anchorNode) || !block.contains(sel.focusNode)) return;
    openText(block, body, commit);
  });
}

function openText(block, body, commit) {
  const sel = window.getSelection();
  const { anchorNode, anchorOffset, focusNode, focusOffset } = sel;
  finishText(true);
  active = { block, body, text: blockText(block), commit };
  try { block.contentEditable = 'plaintext-only'; } catch { block.contentEditable = 'true'; } // anciens Firefox
  block.classList.add('text-edit');
  if (!block.dataset.editable) {
    block.dataset.editable = '1';
    block.addEventListener('blur', () => { if (active?.block === block) finishText(true); });
    block.addEventListener('mousedown', (e) => { if (e.target.closest('a')) finishText(true); }); // le lien s'ouvre au clic
    block.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$|^format/.test(e.inputType)) { e.preventDefault(); return; } notePicked(); });
    block.addEventListener('paste', (e) => {
      e.preventDefault();
      notePicked();
      document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s*\n\s*/g, ' '));
    });
    block.addEventListener('drop', (e) => e.preventDefault());
    block.addEventListener('keydown', (e) => {
      if (e.isComposing || active?.block !== block) return;
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishText(e.key === 'Enter'); }
    });
  }
  block.focus({ preventScroll: true });
  if (anchorNode?.isConnected && block.contains(anchorNode)) sel.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
}

/** Première frappe sur un passage sélectionné : c'est lui que l'utilisateur corrige, en entier. */
function notePicked() {
  if (!active || textTouched()) return;
  active.picked = null;
  const sel = window.getSelection();
  const { block } = active;
  if (sel.isCollapsed || !block.contains(sel.anchorNode) || !block.contains(sel.focusNode)) return;
  const range = sel.getRangeAt(0);
  const upTo = (node, offset) => {
    const r = document.createRange(); r.setStart(block, 0); r.setEnd(node, offset);
    const box = document.createElement('div'); box.append(r.cloneContents());
    return blockText(box).length;
  };
  active.picked = [upTo(range.startContainer, range.startOffset), upTo(range.endContainer, range.endOffset)];
}
/** L'expression réécrite, si rien d'autre n'a changé dans le bloc ; undefined sinon. */
function wholeOf(before, after, picked) {
  if (!picked) return undefined;
  const head = before.slice(0, picked[0]), tail = before.slice(picked[1]);
  if (after.length < head.length + tail.length || !after.startsWith(head) || !after.endsWith(tail)) return undefined;
  return { variant: readable(before.slice(...picked)), term: readable(after.slice(head.length, after.length - tail.length)) };
}

/** Des frappes pas encore gardées : ⌘Z / Ctrl+Z les annule d'abord, comme dans tout champ de saisie. */
export const textTouched = () => !!active && blockText(active.block) !== active.text;

/** Ferme l'édition ouverte, en gardant ou non ce qui est écrit. */
export function finishText(save) {
  if (!active) return;
  const { block, body, text, commit, picked } = active;
  active = null;
  const after = blockText(block);
  const start = textOf(body, block).length;
  block.removeAttribute('contenteditable');
  block.classList.remove('text-edit');
  if (block.contains(document.activeElement)) document.activeElement.blur();
  if (after !== text) commit({ start, before: text, after: save ? after : text, whole: wholeOf(text, after, picked) });
}

/** Le fil va être redessiné : met de côté l'édition ouverte (le bloc lui-même), à rouvrir par resumeText. */
export function suspendText() {
  if (!active) return null;
  const { block, body } = active;
  const sel = window.getSelection();
  const saved = { ...active, start: textOf(body, block).length, after: blockText(block), at: [...body.querySelectorAll(BLOCKS)].indexOf(block), sel: [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] };
  active = null;
  return saved;
}
/** Rouvre l'édition dans la réponse redessinée ; à défaut (autre conversation affichée), ce qui était écrit est gardé. */
export function resumeText(saved, body) {
  const fresh = body?.querySelectorAll(BLOCKS)[saved.at];
  if (!fresh || blockText(fresh) !== saved.text) {
    if (saved.after !== saved.text) saved.commit({ start: saved.start, before: saved.text, after: saved.after, whole: wholeOf(saved.text, saved.after, saved.picked) });
    return;
  }
  fresh.replaceWith(saved.block);
  active = { block: saved.block, body, text: saved.text, commit: saved.commit, picked: saved.picked };
  saved.block.focus({ preventScroll: true });
  if (saved.sel[0] && saved.block.contains(saved.sel[0])) window.getSelection().setBaseAndExtent(...saved.sel);
}
