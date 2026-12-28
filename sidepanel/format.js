// Mise en forme d'un passage sélectionné dans une réponse : gras, italique, souligné, couleur. Le Markdown de la réponse reste
// la seule donnée : les lignes touchées sont réécrites d'après leur rendu, puis le tout est rendu de nouveau et comparé à ce qui
// était voulu. Au moindre écart (lien coupé, autre ligne changée…), rien n'est fait. Tableaux et code ne se mettent pas en forme.
import { renderMarkdown, inline, TEXT_COLORS } from '../lib/markdown.js';
import { textOf } from './edittext.js';

const SKIP = '.visual, .table-report, .table-bar, .tb-none, .copy-code, .run-code, textarea'; // comme textOf
const MARKS = { STRONG: 'b', EM: 'i', U: 'u', DEL: 's' };
const BREAKS = new Set('P DIV LI UL OL BLOCKQUOTE H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TR TD TH PRE HR'.split(' '));
const PREFIX = /^(?:\s*>\s?)*\s*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/;
const TRIES = 40;

function template(html) { const t = document.createElement('template'); t.innerHTML = html; return t.content; }
const rendered = (src) => template(renderMarkdown(src, { tasks: true, visuals: true }));

/** Lignes affichées : { start, locked, chars: [{ c, marks: { b, i, u, s, color }, link, atom }] }, positions dans le texte affiché. */
function linesOf(root) {
  const lines = [];
  let pos = 0, line = null;
  const add = (text, marks, link, atom, locked) => {
    if (!line || line.locked !== locked) lines.push(line = { start: pos, locked, chars: [] });
    if (atom) line.chars.push({ c: text, marks, link, atom }); else for (let i = 0; i < text.length; i++) line.chars.push({ c: text[i], marks, link });
    pos += text.length;
  };
  const walk = (node, marks, link, locked) => {
    if (node.nodeType === Node.TEXT_NODE) { if (node.data) add(node.data, marks, link, null, locked); return; }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    if (node.matches?.(SKIP)) return;
    if (node.tagName === 'BR') { line = null; return; }
    if (!locked && node.tagName === 'CODE') { add(node.textContent, marks, link, `\`${node.textContent}\``, false); return; }
    if (!locked && node.matches?.('.md-img')) {
      const img = node.querySelector('.img-show, img');
      const alt = img.getAttribute('data-alt') ?? img.getAttribute('alt');
      add(textOf(node), marks, link, `![${alt}](${img.getAttribute('data-src') ?? img.getAttribute('src')})`, false); return;
    }
    const block = BREAKS.has(node.tagName);
    if (block) line = null;
    const own = MARKS[node.tagName] ? { ...marks, [MARKS[node.tagName]]: true } : node.dataset?.color ? { ...marks, color: node.dataset.color } : marks;
    const inLink = node.tagName === 'A' ? { href: node.getAttribute('href'), text: node.textContent } : link;
    for (const n of node.childNodes) walk(n, own, inLink, locked || /^(TABLE|PRE)$/.test(node.tagName) || !!node.matches?.('.code'));
    if (block) line = null;
  };
  walk(root, {}, null, false);
  return lines;
}

const blank = (ch) => !ch.atom && !ch.c.trim();
const key = (ch) => JSON.stringify([ch.marks.b, ch.marks.i, ch.marks.u, ch.marks.s, ch.marks.color, ch.link?.href, ch.atom]);
/** Ce qui est affiché, mise en forme comprise : deux rendus de même signature sont identiques. */
const signature = (lines) => JSON.stringify(lines.map((l) => {
  const runs = [];
  for (const ch of l.chars) { const k = key(ch); if (runs.at(-1)?.[0] === k) runs.at(-1)[1] += ch.c; else runs.push([k, ch.c]); }
  return [l.start, l.locked, runs];
}));
const skeleton = (root) => [...root.querySelectorAll('p, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote, table, tr, pre, hr, figure, input')].map((n) => n.tagName).join();

/** Markdown d'une ligne. `tags` : marques écrites en balises (<b>, <i>), là où ** et _ ne seraient pas lus. */
function write(chars, tags, done = {}) {
  let out = '';
  for (let p = 0; p < chars.length;) {
    const { marks, link, atom, c } = chars[p];
    let best = null;
    for (const m of ['color', 'u', 's', 'b', 'i']) {
      if (!marks[m] || done[m]) continue;
      let e = p + 1;
      while (e < chars.length && chars[e].marks[m] === marks[m]) e++;
      // Un lien ne se coupe pas : la marque s'arrête avant lui, ou s'écrit dans son libellé.
      const cut = !done.link && e < chars.length && chars[e - 1].link && chars[e - 1].link === chars[e].link ? chars[e].link : null;
      if (cut) while (e > p && chars[e - 1].link === cut) e--;
      if (e > p && (!best || e > best.e)) best = { m, e };
    }
    if (best) {
      const { m, e } = best;
      const text = write(chars.slice(p, e), tags, { ...done, [m]: true });
      const [open, close] = m === 'color' ? [`<span color="${marks.color}">`, '</span>'] : m === 'u' ? ['<u>', '</u>'] : m === 's' ? ['~~', '~~']
        : tags.includes(m) ? [`<${m}>`, `</${m}>`] : m === 'b' ? ['**', '**'] : ['_', '_'];
      out += open + text + close; p = e;
    } else if (link && !done.link) {
      let e = p; while (e < chars.length && chars[e].link === link) e++;
      const label = write(chars.slice(p, e), tags, { ...done, link: true });
      out += label === link.href ? label : `[${label}](${link.href})`; p = e;
    } else { out += atom || c; p++; }
  }
  return out;
}

const touched = (line, start, end) => {
  let at = line.start;
  return line.chars.filter((ch) => { const from = at; at += ch.c.length; return from < end && at > start && !blank(ch); });
};
const urls = (s) => (s.match(/\]\(/g) || []).length;

/** Mise en forme du passage affiché [start, end[ : { b, i, u (tout le passage), color (commune, sinon ''), empty (rien à mettre en forme), locked (tableau ou code compris) }. */
export function marksAt(src, start, end) {
  const lines = linesOf(rendered(src));
  const chars = lines.filter((l) => !l.locked).flatMap((l) => touched(l, start, end));
  const all = (m) => chars.length > 0 && chars.every((ch) => ch.marks[m]);
  const colors = new Set(chars.map((ch) => ch.marks.color || ''));
  return { b: all('b'), i: all('i'), u: all('u'), color: colors.size === 1 ? [...colors][0] : '', empty: !chars.length, locked: lines.some((l) => l.locked && touched(l, start, end).length) };
}

/**
 * Pose (`value` : true ou nom de couleur) ou retire (`value` vide) une marque sur le passage affiché [start, end[.
 * @returns {string | null} nouveau Markdown ; null si c'est impossible sans changer autre chose
 */
export function formatShown(src, start, end, mark, value) {
  const root = rendered(src);
  const lines = linesOf(root);
  const shape = skeleton(root);
  let text = src;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const chosen = line.locked ? [] : touched(line, start, end);
    if (!chosen.length) continue;
    const first = line.chars.indexOf(chosen[0]), last = line.chars.lastIndexOf(chosen.at(-1));
    let chars = line.chars.map((ch, i) => (i >= first && i <= last ? { ...ch, marks: { ...ch.marks, [mark]: value || undefined } } : ch));
    // Une marque ne commence ni ne finit par une espace (« ** mot** » n'est pas lu partout).
    chars = chars.map((ch, i) => {
      if (!blank(ch)) return ch;
      let a = i, b = i;
      while (a >= 0 && blank(chars[a])) a--;
      while (b < chars.length && blank(chars[b])) b++;
      const side = (j, m) => chars[j] && chars[j].marks[m] === ch.marks[m];
      return { ...ch, marks: Object.fromEntries(Object.entries(ch.marks).filter(([m, v]) => v && side(a, m) && side(b, m))) };
    });
    lines[n] = { ...line, chars };
    const next = rewriteLine(text, line, chars, signature(lines), shape);
    if (next === null) return null;
    text = next;
  }
  return text;
}

function rewriteLine(src, line, chars, wanted, shape) {
  const shown = line.chars.map((ch) => ch.c).join('').trim();
  let from = 0, to = chars.length;
  while (from < to && blank(chars[from])) from++;
  while (to > from && blank(chars[to - 1])) to--;
  const source = src.split('\n');
  const places = [];
  source.forEach((l, i) => {
    const prefix = l.match(PREFIX)[0];
    // Paragraphe en retrait, « 1. » dans une phrase : le début de ligne peut aussi être du texte.
    for (const head of new Set([prefix, l.match(/^(?:\s*>\s?)*\s*/)[0]])) {
      const body = l.slice(head.length);
      if (body.trim() && textOf(template(inline(body))).trim() === shown) places.push({ i, head, body });
    }
  });
  for (const tags of ['', 'i', 'b', 'bi']) {
    const md = write(chars.slice(from, to), tags);
    for (const { i, head, body } of places.slice(0, TRIES)) {
      if (urls(md) !== urls(body)) continue; // lien ou visuel que le rendu ne montre pas : il serait perdu
      const next = source.with(i, head + md + body.match(/\s*$/)[0]).join('\n');
      const root = rendered(next);
      if (signature(linesOf(root)) === wanted && skeleton(root) === shape) return next;
    }
  }
  return null;
}

/** Passages en couleur d'une réponse, dans l'ordre : [{ color (nom français), text }], tableaux compris. */
export function coloredPassages(src) {
  if (!/<span color="/.test(src || '')) return [];
  const out = [];
  for (const l of linesOf(rendered(src))) {
    let last = null;
    for (const ch of l.chars) {
      const color = ch.marks.color;
      if (!color) { last = null; continue; }
      if (last?.id !== color) out.push(last = { id: color, color: TEXT_COLORS[color].name, text: '' });
      last.text += ch.c;
    }
  }
  return out.map(({ color, text }) => ({ color, text: text.trim() })).filter((p) => p.text);
}

/** Position d'un point de la page dans le texte affiché de la réponse `body`. */
function offsetIn(body, node, offset) {
  const r = document.createRange(); r.setStart(body, 0); r.setEnd(node, offset);
  const box = document.createElement('div'); box.append(r.cloneContents());
  return textOf(box).length;
}
/** Passage sélectionné dans `body` : { start, end, text }, sans les espaces des bords ; null s'il est vide. */
export function selectedSpan(body) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (!body.contains(r.startContainer) || !body.contains(r.endContainer)) return null;
  const from = offsetIn(body, r.startContainer, r.startOffset);
  const raw = textOf(body).slice(from, offsetIn(body, r.endContainer, r.endOffset));
  const text = raw.trim();
  const start = from + raw.length - raw.trimStart().length;
  return text ? { start, end: start + text.length, text } : null;
}
/** Sélectionne le passage [start, end[ dans une réponse redessinée. */
export function selectSpan(body, start, end) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let pos = 0, open = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement.closest(SKIP)) continue;
    if (!open && start < pos + n.length) { r.setStart(n, start - pos); open = true; }
    if (open && end <= pos + n.length) { r.setEnd(n, end - pos); break; }
    pos += n.length;
  }
  if (!open) return;
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
}
export const shownText = (src) => textOf(rendered(src));
