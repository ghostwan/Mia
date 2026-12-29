// Rendu Markdown minimal et sûr : tout le texte est échappé avant d'être balisé.

import { widgetKind } from './widgets.js';
import { isShellLang } from './terminal.js';
import { highlightCode, stripHighlight } from './highlight.js';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Images du modèle : jamais chargées d'office (l'adresse pourrait emporter des données de la conversation vers
// le site qui l'héberge) ; un bouton « Afficher l'image » les charge au clic, puis elles restent affichées
// pour la session (adresses dans `revealed`).
const revealed = new Set();
const hostOf = (u) => { try { return new URL(u.replace(/&amp;/g, '&')).hostname.replace(/^www\./, ''); } catch { return 'image'; } };
function image(alt, url) {
  const label = alt || hostOf(url);
  const link = `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  if (revealed.has(url)) return `<span class="md-img"><img class="md-img-view" src="${url}" alt="${label}" referrerpolicy="no-referrer"> ${link}</span>`;
  return `<span class="md-img"><button type="button" class="img-show" data-src="${url}" data-alt="${label}">Afficher l'image</button> ${link}</span>`;
}

/**
 * Bouton « Afficher l'image » : à brancher une fois par page qui affiche du Markdown (délégation sur root).
 * L'image est chargée sans référent ; une adresse qui ne répond pas laisse un lien et un message.
 */
export function enableImagePreviews(root = document) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest?.('.img-show');
    if (!b) return;
    e.preventDefault();
    const img = Object.assign(document.createElement('img'), { className: 'md-img-view', src: b.dataset.src, alt: b.dataset.alt || '', referrerPolicy: 'no-referrer' });
    img.addEventListener('load', () => revealed.add(b.dataset.src.replace(/&/g, '&amp;')));
    img.addEventListener('error', () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'md-img-error', textContent: 'Image indisponible' })));
    b.replaceWith(img);
  });
}

const VISUAL_MARK = /!\[([^\]\n]*)\]\(mia-visuel:([a-z0-9]+)\)/g;
const VISUAL_LINE = /^\s*!\[([^\]\n]*)\]\(mia-visuel:([a-z0-9]+)\)\s*$/;
/** Place d'un visuel (lib/visuals.js), vide : sidepanel/visuals.js le remplit. */
const figure = (kind, data) => `<figure class="visual" data-kind="${kind}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}></figure>`;

// « todo/../sidepanel/… » : Chrome ramène le chemin à une autre page de Mia que celle permise, dont l'adresse peut lancer une
// demande ou changer un réglage. Un lien de Mia ne contient jamais ces détours : montré en texte.
const sneaky = (url) => url.startsWith('chrome-extension:') && /\.\.|\\|%2e|%5c/i.test(url.split(/[?#]/)[0]);

// Mise en forme que le Markdown n'a pas, posée par l'utilisateur dans une réponse (sidepanel/format.js) : <u>, <span color="red">
// (nom de couleur de cette liste seulement ; l'écriture de Notion), et <b> / <i> là où ** et _ ne sont pas lus (milieu d'un mot).
export const TEXT_COLORS = {
  red: { name: 'rouge', hex: '#c92a2a' }, orange: { name: 'orange', hex: '#b35900' }, green: { name: 'vert', hex: '#2b7a3b' },
  blue: { name: 'bleu', hex: '#1c64c8' }, purple: { name: 'violet', hex: '#7b3fc4' }, gray: { name: 'gris', hex: '#6b7280' },
};
const COLOR_RE = new RegExp(`&lt;span color=&quot;(${Object.keys(TEXT_COLORS).join('|')})&quot;&gt;((?:(?!&lt;/?span).)+)&lt;/span&gt;`, 'g');
const TAGS = [['b', 'strong'], ['i', 'em'], ['u', 'u']].map(([t, tag]) => [new RegExp(`&lt;${t}&gt;((?:(?!&lt;/?${t}&gt;).)+)&lt;/${t}&gt;`, 'g'), `<${tag}>$1</${tag}>`]);
const styled = (s) => TAGS.reduce((t, [re, to]) => t.replace(re, to), s)
  .replace(COLOR_RE, (_, c, text) => `<span data-color="${c}" style="color:var(--c-${c},${TEXT_COLORS[c].hex})">${text}</span>`);
/** Le texte sans ces balises (lecture à voix haute, titre, copie en texte brut) ; le code n'est pas touché. */
export const stripStyles = (text) => String(text || '').split(/(```[\s\S]*?```|`[^`\n]*`)/)
  .map((part, i) => (i % 2 ? part : part.replace(/<\/?[ubi]>|<span color="[a-z]+">|<\/span>/g, ''))).join('');

export function inline(src) {
  const codes = [];
  // Images et balises de lien déjà construites : mises de côté jusqu'à la fin, pour que rien ne soit balisé à l'intérieur (une
  // adresse dans le texte d'une image ouvrirait sinon un attribut, « _ » dans une adresse la couperait).
  const kept = [];
  const keep = (html) => `\u0001${kept.push(html) - 1}\u0001`;
  const link = (url) => keep(`<a href="${url}" target="_blank" rel="noopener noreferrer">`);
  let s = src.replace(/[\u0000\u0001]/g, '').replace(/`([^`\n]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  s = s.replace(VISUAL_MARK, '<em>$1</em>'); // visuel dans une phrase, ou là où ils ne s'affichent pas : son titre
  s = s.replace(/!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, alt, url) => keep(image(alt.replace(/\u0000(\d+)\u0000/g, (m, i) => esc(codes[+i])), url)));
  // Pages de Mia : l'enregistreur seulement pour afficher une réunion (ses autres paramètres, « people »…, changent des réglages),
  // le chat seulement pour ouvrir une conversation (les autres lancent une demande).
  s = s.replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|chrome-extension:\/\/[a-p]{32}\/(?:(?:viewer|todo|dashboard|meetings|topics|usage)\/[^\s)]+|record\/recorder\.html(?:\?meeting=[\w.~%-]+)?|sidepanel\/sidepanel\.html\?conv=[\w-]+))\)/g,
    (_, label, url) => (sneaky(url) ? label : `${link(url)}${label}</a>`));
  s = s.replace(/(^|[\s(]|&gt;)(https?:\/\/(?:(?!&lt;)[^\s<)])+(?!&lt;)[^\s<).,;:!?])/g,
    (_, pre, url) => `${pre}${link(url)}${keep(url)}</a>`);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  return styled(s).replace(/\u0001(\d+)\u0001/g, (_, i) => kept[+i]).replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}

const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-') && l.includes('|');
// « \| » : barre verticale dans une cellule. Le contenu brut la garde échappée, cellText la rend.
const cells = (l) => l.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
export const cellText = (raw) => String(raw || '').replace(/\\\|/g, '|');

// Statut d'une cellule qui ne contient que lui : à faire, OK, KO. « [ ] » et « [x] » sont lus aussi.
const STATUS = { '☐': 'todo', '[ ]': 'todo', '☑': 'ok', '[x]': 'ok', '[X]': 'ok', '☒': 'ko' };
const STATUS_NAMES = { todo: ['À faire', ''], ok: ['OK', '<path d="m8 12.5 2.8 2.8L16 9.5"/>'], ko: ['KO', '<path d="m9 9 6 6M15 9l-6 6"/>'] };
export const cellStatus = (raw) => (Object.hasOwn(STATUS, raw || '') ? STATUS[raw] : null);
export const nextStatus = (raw) => ({ todo: '☑', ok: '☒', ko: '☐' })[cellStatus(raw)];
/** Contenu d'une cellule ; `active` : son statut devient un bouton (sidepanel/cells.js). */
export function cellHtml(raw, active = false) {
  const st = active && cellStatus(raw);
  if (!st) return inline(cellText(raw));
  const [name, mark] = STATUS_NAMES[st];
  return `<button type="button" class="cell-status ${st}" aria-label="Statut : ${name}" title="${name} (cliquer pour changer)"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/>${mark}</svg>${st === 'todo' ? '' : `<span>${name}</span>`}</button>`;
}
const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

// Case à cocher d'une liste, éventuellement dans une citation : « - [ ] », « 1. [x] », « > * [ ] ».
const TASK_RE = /^((?:\s*>\s?)*\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(?=\]\s)/;

// « shell » : bloc de commandes, sur lequel le chat pose le bouton « Lancer » quand le terminal est activé.
const codeBlock = (lang, body) => `<div class="code${isShellLang(lang) ? ' shell' : ''}"><div class="code-head"><span>${esc(lang.trim()) || 'code'}</span><button class="copy-code" type="button">Copier</button></div><pre><code>${highlightCode(body.replace(/\n$/, ''), lang)}</code></pre></div>`;

/**
 * Bloc de code clôturé en retrait (sous une puce de liste, le plus souvent) ouvert à la ligne `i` : son HTML et la
 * ligne de sa clôture (la dernière, s'il n'est pas encore fermé). Le retrait de l'ouverture est retiré du contenu.
 * Les blocs en début de ligne sont traités par renderMarkdown (seuls à porter graphiques, dessins et widgets).
 */
const INDENTED_FENCE = /^([ \t]+)```([^`\n]*)$/;
function indentedFence(lines, i) {
  const m = lines[i].match(INDENTED_FENCE);
  if (!m) return null;
  const body = [];
  let end = i + 1;
  while (end < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[end])) body.push(lines[end++]);
  const cut = (l) => (l.startsWith(m[1]) ? l.slice(m[1].length) : l.trimStart());
  return { html: codeBlock(m[2], body.map(cut).join('\n')), end: Math.min(end, lines.length - 1) };
}

// `line0` : numéro de la première ligne de `text` dans le texte d'origine, pour retrouver la ligne d'une case
// (cases actives seulement ; sinon undefined).
function blocks(text, line0, visuals) {
  const lines = text.split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { flush(); continue; }

    const code = indentedFence(lines, i);
    if (code) { flush(); out.push(code.html); i = code.end; continue; }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flush(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); continue; }

    const mark = visuals && line.match(VISUAL_LINE);
    if (mark) { flush(); out.push(figure('ref', { title: mark[1], id: mark[2] })); continue; }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }

    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flush();
      const head = cells(line);
      const rows = [];
      i += 2;
      const first = i;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      i--;
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th>${inline(cellText(c))}</th>`).join('')}</tr></thead><tbody>${
        rows.map((r, n) => `<tr>${head.map((_, k) => (line0 === undefined ? `<td>${cellHtml(r[k])}</td>`
          : `<td data-line="${line0 + first + n}" data-col="${k}" data-raw="${esc(r[k] || '')}">${cellHtml(r[k], true)}</td>`)).join('')}</tr>`).join('')
      }</tbody></table></div>`);
      continue;
    }

    if (/^\s*>/.test(line)) {
      flush();
      const quote = [];
      const first = i;
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      i--;
      out.push(`<blockquote>${blocks(quote.join('\n'), line0 === undefined ? undefined : line0 + first, visuals)}</blockquote>`);
      continue;
    }

    if (LIST_RE.test(line)) {
      flush();
      const stack = []; // { indent, tag }
      let html = '';
      while (i < lines.length) {
        const m = lines[i].match(LIST_RE);
        // Bloc de code sous la puce : affiché dans l'élément, jamais lu comme du texte ou des puces.
        const code = stack.length ? indentedFence(lines, i) : null;
        if (code) { html += code.html; i = code.end + 1; continue; }
        if (!m) {
          // Ligne de continuation indentée : rattachée à l'élément courant.
          if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && stack.length) { html += `${html.endsWith('</div>') ? '' : '<br>'}${inline(lines[i].trim())}`; i++; continue; }
          break;
        }
        const indent = m[1].length;
        const tag = /\d/.test(m[2]) ? 'ol' : 'ul';
        while (stack.length && indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().tag}>`;
        if (!stack.length || indent > stack[stack.length - 1].indent) {
          stack.push({ indent, tag });
          html += `<${tag}>`;
        } else {
          html += '</li>';
        }
        const task = m[3].match(/^\[([ xX])\]\s+(.*)$/);
        if (task && line0 !== undefined) html += `<li class="task" data-item="${line0 + i}"><input type="checkbox" data-line="${line0 + i}"${task[1] === ' ' ? '' : ' checked'}> <span class="task-text">${inline(task[2])}</span>`;
        else html += task
          ? `<li class="task"><input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'}> ${inline(task[2])}`
          : `<li${line0 === undefined ? '' : ` data-item="${line0 + i}"`}>${inline(m[3])}`;
        i++;
      }
      while (stack.length) html += `</li></${stack.pop().tag}>`;
      i--;
      out.push(html);
      continue;
    }

    para.push(line);
  }
  flush();
  return out.join('');
}

/**
 * Coche ou décoche la case de la ligne `line` (`data-line` de la case) dans le Markdown d'origine.
 * @returns {{ text: string, label: string } | null} nouveau texte et libellé de la case ; null si la ligne n'en a pas
 */
export function setTask(src, line, done) {
  const lines = String(src).split('\n');
  if (!TASK_RE.test(lines[line] || '')) return null;
  const label = lines[line].replace(TASK_RE, '').slice(1).trim();
  lines[line] = lines[line].replace(TASK_RE, `$1${done ? 'x' : ' '}`);
  return { text: lines.join('\n'), label };
}

const QUOTE_RE = /^(?:\s*>\s?)*\s*/;
const bare = (l) => String(l ?? '').replace(QUOTE_RE, '');
/** Tableau dont fait partie la ligne `line` : { start (ligne d'en-tête), end (exclue), head } ; null sinon. */
export function tableAt(src, line) {
  const lines = String(src).split('\n');
  let start = line;
  while (start >= 0 && bare(lines[start]).includes('|') && !isTableSep(bare(lines[start + 1]))) start--;
  if (start < 0 || !bare(lines[start]).includes('|') || !isTableSep(bare(lines[start + 1]))) return null;
  let end = start + 2;
  while (end < lines.length && bare(lines[end]).includes('|')) end++;
  return line < end ? { start, end, head: cells(bare(lines[start])).map(cellText) } : null;
}
/** Cellules (contenu brut) de la ligne `line` d'un tableau. */
export const tableRow = (src, line) => cells(bare(String(src).split('\n')[line]));

/**
 * Écrit `value` (texte saisi) dans une cellule du tableau, dans le Markdown d'origine.
 * @returns {{ text: string, value: string, before: string } | null} nouveau texte, contenus bruts après et avant
 */
export function setCell(src, line, col, value) {
  const table = tableAt(src, line);
  if (!table || line < table.start + 2 || !(col >= 0 && col < table.head.length)) return null;
  const lines = String(src).split('\n');
  const row = table.head.map((_, k) => tableRow(src, line)[k] || '');
  const before = row[col];
  // Une barre oblique finale échapperait la bordure : une espace insécable les sépare.
  const raw = String(value).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|').replace(/\\$/, '\\\u00a0');
  if (raw === before) return { text: String(src), value: raw, before };
  row[col] = raw;
  lines[line] = `${lines[line].match(QUOTE_RE)[0]}| ${row.join(' | ')} |`;
  return { text: lines.join('\n'), value: raw, before };
}

/** Retire la ligne `line` d'un tableau (jamais l'en-tête) : { text, raw (ligne d'origine, pour insertRow), label, start (en-tête) } ; null si ce n'en est pas une. */
export function removeRow(src, line) {
  const table = tableAt(src, line);
  if (!table || line < table.start + 2) return null;
  const lines = String(src).split('\n');
  const [raw] = lines.splice(line, 1);
  return { text: lines.join('\n'), raw, label: tableRow(src, line).join(' | '), start: table.start };
}
/** Remet en place une ligne retirée par removeRow ; null si le tableau n'est plus là. */
export function insertRow(src, line, raw) {
  const table = tableAt(src, line - 1);
  if (!table || line < table.start + 2) return null;
  return String(src).split('\n').toSpliced(line, 0, raw).join('\n');
}

/** Les lignes à partir de `line` sans les « > » de sa citation, jusqu'à la fin de celle-ci (ou du texte lu par blocks). */
function unquoted(lines, line) {
  const depth = (lines[line].match(/^(?:\s*>\s?)*/)[0].match(/>/g) || []).length;
  const out = [];
  for (let i = line; i < lines.length; i++) {
    let l = lines[i];
    for (let d = 0; d < depth; d++) { if (!/^\s*>/.test(l)) return out; l = l.replace(/^\s*>\s?/, ''); }
    if (l.startsWith('```')) return out;
    out.push(l);
  }
  return out;
}
/** Lignes de l'élément de liste qui ouvre `ls` : sous-points, blocs de code et suite indentée compris, comme blocks les affiche. */
function itemLength(ls) {
  const indent = ls[0].match(LIST_RE)[1].length;
  let i = 1;
  while (i < ls.length) {
    const code = indentedFence(ls, i);
    if (code) { i = code.end + 1; continue; }
    const m = ls[i].match(LIST_RE);
    if (m ? m[1].length <= indent : !/^\s{2,}\S/.test(ls[i])) break;
    i++;
  }
  return i;
}
/** Numéros qui suivent dans une liste numérotée, à partir de la ligne `at` : `from`, `from + 1`… décalés de `by`. Vrai si l'un a changé. */
function renumber(lines, at, indent, from, by) {
  if (at >= lines.length) return false;
  const ls = unquoted(lines, at);
  let changed = false;
  for (let i = 0; i < ls.length; from++) {
    const m = ls[i].match(LIST_RE);
    if (!m || m[1].length !== indent || parseInt(m[2], 10) !== from) break;
    lines[at + i] = lines[at + i].replace(/^((?:\s*>\s?)*\s*)\d+/, `$1${from + by}`);
    changed = true;
    i += itemLength(ls.slice(i));
  }
  return changed;
}
/**
 * Retire l'élément de liste de la ligne `line`, avec ses sous-points ; les numéros suivants se resserrent.
 * @returns {{ text: string, count: number, label: string, cut: object } | null} nouveau texte, lignes retirées, libellé, et de quoi le remettre (insertItem)
 */
export function removeItem(src, line) {
  const lines = String(src).split('\n');
  const ls = lines[line] === undefined ? [] : unquoted(lines, line);
  const m = ls[0]?.match(LIST_RE);
  if (!m) return null;
  const count = itemLength(ls);
  const raw = lines.splice(line, count);
  const n = parseInt(m[2], 10);
  const renumbered = n >= 0 && renumber(lines, line, m[1].length, n + 1, -1);
  const label = m[3].replace(/^\[[ xX]\]\s+/, '').trim() + (count > 1 ? ' (et ce qui est dessous)' : '');
  return { text: lines.join('\n'), count, label, cut: { raw, indent: m[1].length, n: renumbered ? n : null, prev: lines[line - 1], next: lines[line] } };
}
/**
 * Remet un élément retiré par removeItem, entre ses anciennes voisines même si elles ont changé de ligne depuis.
 * @returns {{ text: string, line: number } | null} null si sa place n'est plus reconnaissable
 */
export function insertItem(src, line, cut) {
  const lines = String(src).split('\n');
  const fits = (at) => at <= lines.length && lines[at - 1] === cut.prev && lines[at] === cut.next;
  let at = fits(line) ? line : -1;
  if (at < 0) {
    const places = Array.from({ length: lines.length + 1 }, (_, i) => i).filter(fits);
    if (places.length === 1) [at] = places;
    else if (line <= lines.length && ((cut.prev?.trim() && lines[line - 1] === cut.prev) || (cut.next?.trim() && lines[line] === cut.next))) at = line;
  }
  if (at < 0) return null;
  if (cut.n !== null) renumber(lines, at, cut.indent, cut.n, 1);
  lines.splice(at, 0, ...cut.raw);
  return { text: lines.join('\n'), line: at };
}

/** `visuals` : graphiques, dessins et repères de visuels deviennent des `<figure class="visual">` à remplir (sidepanel/visuals.js).
 *  `tasks` : cases à cocher et cellules de tableau actives (`data-line` = leur ligne dans `src`, voir setTask) ; sinon elles sont figées. */
export function renderMarkdown(src, { tasks = false, visuals = false } = {}) {
  const lineAt = (pos) => (tasks ? src.slice(0, pos).split('\n').length - 1 : undefined);
  const out = [];
  let widgets = 0;
  const re = /^```([^\n]*)\n([\s\S]*?)(?:^```[ \t]*$|(?![\s\S]))/gm;
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    out.push(blocks(src.slice(last, m.index), lineAt(last), visuals));
    const lang = esc(m[1].trim());
    const widget = visuals ? widgetKind(m[1]) : '';
    const kind = visuals && (/^graphique$/i.test(lang) ? 'chart' : /^svg$/i.test(lang) && /^\s*(?:<\?xml|<!--|<svg|$)/i.test(m[2]) ? 'drawing' : widget);
    // Widget (lib/widgets.js) : `n` = son rang parmi les widgets de la réponse, pour y récrire ce que l'utilisateur change.
    if (kind) out.push(figure(kind, { src: widget ? m[2].replace(/\n$/, '') : m[2].trim(), ...(widget ? { n: String(widgets++) } : {}), ...(/^```[ \t]*$/m.test(m[0].slice(m[1].length + 4)) ? {} : { open: '1' }) }));
    else out.push(codeBlock(m[1], m[2]));
    last = re.lastIndex;
    if (m[0].length === 0) re.lastIndex++;
  }
  out.push(blocks(src.slice(last), lineAt(last), visuals));
  return out.join('');
}

const CELL = 'border:1px solid #d0d7de;padding:4px 8px;text-align:left;vertical-align:top';

/**
 * HTML à mettre dans le presse-papiers : même rendu que le chat, sans les classes ni les boutons du panneau,
 * avec des styles en ligne pour que Teams, Outlook ou Word gardent les bordures des tableaux et le code.
 */
export function clipboardHtml(src) {
  return clipboardStyles(stripHighlight(renderMarkdown(src))
    .replace(/<div class="code"><div class="code-head">[\s\S]*?<\/div><pre><code>([\s\S]*?)<\/code><\/pre><\/div>/g,
      '<pre><code>$1</code></pre>')
    .replace(/<div class="table-wrap">(<table>[\s\S]*?<\/table>)<\/div>/g, '$1')
    .replace(/<li class="task"><input type="checkbox" disabled( checked)?> /g, (_, on) => `<li>${on ? '☑' : '☐'} `)
    .replace(/<button type="button" class="img-show"[^>]*>[^<]*<\/button> /g, '')
    .replace(/ target="_blank" rel="noopener noreferrer"/g, ''));
}

/** Styles en ligne du code et des tableaux, sur un HTML sans attribut (aussi pour la copie d'une sélection, lib/clipboard.js). */
export function clipboardStyles(html) {
  return html
    .replace(/ data-color="\w+" style="color:var\([^,]+,(#\w+)\)"/g, ' style="color:$1"')
    .replace(/<pre>/g, '<pre style="font-family:Consolas,Menlo,monospace;background:#f6f8fa;padding:8px;border-radius:6px;white-space:pre-wrap">')
    .replace(/<table>/g, '<table style="border-collapse:collapse">')
    .replace(/<th>/g, `<th style="${CELL};background:#f6f8fa">`)
    .replace(/<td>/g, `<td style="${CELL}">`);
}
