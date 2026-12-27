// Affichage des visuels d'une réponse : remplit les `<figure class="visual">` posées par renderMarkdown (lib/visuals.js).
// Un dessin du modèle n'entre jamais dans la page : il est affiché comme une image (ni script, ni chargement externe).
import { icon } from './icons.js';
import { renderMarkdown } from '../lib/markdown.js';
import { showWidget } from './widgets.js';
import { parseChart, drawChart, chartMarkdown, formatValue, svgTitle } from '../lib/visuals.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
let lastWidth = 340; // largeur du dernier graphique dessiné : le suivant naît à la bonne taille

/** Variables --viz-* remplacées par leurs couleurs : le SVG se suffit hors de la page. */
function standalone(svg) {
  const css = getComputedStyle(document.documentElement);
  return svg.replace(/var\((--viz-[\w-]+)\)/g, (_, name) => css.getPropertyValue(name).trim());
}
const svgUri = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** SVG du modèle, relu par l'analyseur HTML (tolérant) dans un document inerte ; '' s'il n'y a pas de dessin. */
function cleanDrawing(src) {
  const svg = new DOMParser().parseFromString(src, 'text/html').querySelector('svg');
  if (!svg || !svg.children.length) return '';
  const size = (k) => parseFloat(svg.getAttribute(k)) || 0;
  const box = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const [w, h] = box.length === 4 && box[2] > 0 && box[3] > 0 ? box.slice(2) : [size('width') || 600, size('height') || 400];
  if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const k = Math.max(1, 900 / w); // net une fois agrandi ou copié
  svg.setAttribute('width', Math.round(w * k)); svg.setAttribute('height', Math.round(h * k));
  if (!svg.getAttribute('font-family')) svg.setAttribute('font-family', 'system-ui, sans-serif');
  return new XMLSerializer().serializeToString(svg);
}

async function toPng(src, background = '') {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = el('canvas', { width: img.naturalWidth, height: img.naturalHeight });
  const g = canvas.getContext('2d');
  if (background) { g.fillStyle = background; g.fillRect(0, 0, canvas.width, canvas.height); }
  g.drawImage(img, 0, 0);
  return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('image vide'))), 'image/png'));
}

function button(name, title, run) {
  const b = el('button', { type: 'button', title, ariaLabel: title }, icon(name));
  b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const ok = await Promise.resolve(run(b)).then((r) => r, (err) => { console.warn(title, err); return false; });
    if (typeof ok !== 'boolean') return;
    b.replaceChildren(icon(ok ? 'check' : 'x')); b.title = ok ? 'Fait' : 'Impossible';
    setTimeout(() => { b.replaceChildren(icon(name)); b.title = title; }, 1500);
  });
  return b;
}
export const slug = (s) => (s || 'visuel').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).toLowerCase() || 'visuel';
/** Copier et télécharger l'image (`png` : fonction qui la rend). */
const imageButtons = (title, png) => [
  button('copy', "Copier l'image", async () => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); return true; }),
  button('download', "Télécharger l'image", async () => {
    const url = URL.createObjectURL(await png());
    el('a', { href: url, download: `${slug(title)}.png` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }),
];
/** Bouton qui remplace le visuel par ce dont il est fait (données, code), et retour. */
const swap = (view, name, title, make) => {
  let other = null;
  const b = button(name, title, () => {
    if (other) { other.replaceWith(view); other = null; } else { other = make(); view.replaceWith(other); }
    b.classList.toggle('on', !!other); b.setAttribute('aria-pressed', String(!!other));
  });
  return b;
};

function zoom(src, title) {
  const box = el('dialog', { className: 'visual-zoom', ariaLabel: title }, el('img', { src, alt: title }));
  box.addEventListener('click', () => box.close());
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}
function picture(src, title, className = '') {
  const b = el('button', { type: 'button', className: `visual-pic ${className}`, title: 'Agrandir' }, el('img', { src, alt: title, decoding: 'sync' }));
  b.addEventListener('click', () => zoom(src, title));
  return b;
}
const caption = (label, ...buttons) => el('figcaption', {}, el('span', { className: 'visual-label' }, ...[label].flat()), el('span', { className: 'visual-tools' }, ...buttons));
const code = (src) => el('pre', { className: 'visual-code', textContent: src });

function chart(fig, src) {
  const c = parseChart(src);
  let drawn = '';
  const plot = el('div', { className: 'visual-plot' });
  const tip = el('div', { className: 'visual-tip', hidden: true });
  const paint = (width) => {
    lastWidth = width;
    drawn = drawChart(c, width);
    const t = document.createElement('template'); t.innerHTML = drawn; // produit par drawChart, textes échappés
    plot.replaceChildren(t.content, tip);
  };
  paint(lastWidth);
  let width = lastWidth;
  new ResizeObserver(() => { const w = plot.clientWidth; if (w && Math.abs(w - width) > 2) { width = w; paint(w); } }).observe(plot);
  const hide = () => { tip.hidden = true; plot.querySelectorAll('.viz-at.on').forEach((n) => n.classList.remove('on')); };
  plot.addEventListener('pointerleave', hide);
  plot.addEventListener('pointermove', (e) => {
    const hit = e.target.closest('.viz-hit');
    hide();
    if (!hit) return;
    const i = +hit.dataset.i;
    plot.querySelector(`.viz-at[data-i="${i}"]`)?.classList.add('on');
    tip.replaceChildren(el('strong', { textContent: c.categories[i] }), ...(c.shown || c.series).map((s, j) => {
      const dot = el('i'); dot.style.background = `var(--viz-${(c.type === 'pie' ? i : j) + 1})`;
      return el('div', {}, dot, el('span', { textContent: s.name }), el('b', { textContent: formatValue(s.values[i], c.unit) }));
    }));
    tip.hidden = false;
    const r = plot.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    tip.style.left = `${Math.max(0, Math.min(r.width - tip.offsetWidth, x + 14 + tip.offsetWidth > r.width ? x - tip.offsetWidth - 14 : x + 14))}px`;
    tip.style.top = `${Math.max(0, Math.min(r.height - tip.offsetHeight, y - tip.offsetHeight / 2))}px`;
  });
  // Copie : à deux fois la taille, sur le fond de la carte.
  const png = () => toPng(svgUri(standalone(drawn).replace(/ width="(\d+)" height="(\d+)"/, (_, w, h) => ` width="${w * 2}" height="${h * 2}"`)), getComputedStyle(document.documentElement).getPropertyValue('--viz-surface').trim());
  const data = () => { const d = el('div', { className: 'visual-data' }); d.innerHTML = renderMarkdown(chartMarkdown({ ...c, title: '' })); return d; };
  fig.append(plot, caption('Graphique', swap(plot, 'table', 'Voir les données', data), ...imageButtons(c.title || 'graphique', png)));
}

function drawing(fig, src) {
  const svg = cleanDrawing(src);
  if (!svg) throw new Error('dessin illisible');
  const title = svgTitle(src) || 'Dessin';
  const uri = svgUri(svg);
  const view = picture(uri, title, 'paper');
  view.firstChild.addEventListener('error', () => fail(fig, src, 'dessin illisible'));
  fig.append(view, caption(title, swap(view, 'code', 'Voir le code SVG', () => code(src)), ...imageButtons(title, () => toPng(uri, '#fff'))));
}

/** Lien vers la source : ouvre la page elle-même, même quand les liens des réponses ouvrent une conversation. */
function sourceLink(v) {
  const a = el('a', { href: v.link || v.url, target: '_blank', rel: 'noopener noreferrer', title: v.from || v.url, textContent: v.title });
  a.addEventListener('click', (e) => e.stopPropagation());
  return a;
}
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const dayOf = (at) => (at ? new Date(at).toLocaleDateString('fr-FR') : '');

function excerpt(fig, v) {
  const text = el('div', { className: 'visual-quote', textContent: v.text });
  const name = /^https?:/.test(v.url || '') ? sourceLink(v) : el('span', { textContent: v.title, title: v.from || '' });
  const copy = button('copy', "Copier l'extrait", async () => { await navigator.clipboard.writeText(`« ${v.text} »\n${[v.from || v.title, v.url].filter(Boolean).join(' — ')}`); return true; });
  fig.append(el('div', { className: 'visual-source' }, icon('quote'), name), text);
  if (v.text.length > 480 || v.text.split('\n').length > 8) {
    text.classList.add('folded');
    const more = el('button', { type: 'button', className: 'visual-more', textContent: 'Tout afficher' });
    more.addEventListener('click', () => { more.textContent = text.classList.toggle('folded') ? 'Tout afficher' : 'Réduire'; });
    fig.append(more);
  }
  fig.append(caption([icon('check'), [hostOf(v.url) || 'Document joint', `vérifié le ${dayOf(v.at)}`].join(' · ')], copy));
}

function shot(fig, v) {
  const src = /^data:image\/(webp|png|jpeg|gif);base64,/.test(v.src || '') ? v.src : '';
  if (!src) throw new Error('image absente');
  const about = v.kind === 'capture' ? ` · ${[hostOf(v.url), dayOf(v.at)].filter(Boolean).join(', ')}` : '';
  const name = v.kind === 'capture' && /^https?:/.test(v.url || '') ? sourceLink(v) : el('span', { textContent: v.title, title: v.prompt || '' });
  fig.append(picture(src, v.title), caption([name, about], ...imageButtons(v.title, () => toPng(src))));
  if (v.kind === 'image') fig.title = v.from || '';
}

function fail(fig, src, why) {
  fig.className = 'visual failed';
  fig.replaceChildren(el('div', { className: 'visual-note', textContent: `Visuel impossible à afficher : ${why}.` }), ...(src ? [code(src)] : []));
}

/** Remplit les visuels d'une réponse ; `find(id)` : contenu d'un repère ; `writing` : réponse en cours d'écriture. */
export function showVisuals(body, { find, writing = false, widget }) {
  for (const fig of body.querySelectorAll('figure.visual')) {
    const { kind, src = '', id, open, n } = fig.dataset;
    delete fig.dataset.src;
    if (n !== undefined) {
      // Widget (sidepanel/widgets.js) : `widget(n)` donne de quoi agir sur la réponse.
      try { showWidget(fig, src, { writing, ...widget(+n) }); } catch (e) { fail(fig, src, e.message); }
      continue;
    }
    if (open && writing) {
      fig.classList.add('pending');
      fig.append(icon(kind === 'chart' ? 'chart' : 'pen'), kind === 'chart' ? 'Mia prépare le graphique…' : 'Mia dessine…');
      continue;
    }
    try {
      if (kind === 'chart') chart(fig, src);
      else if (kind === 'drawing') drawing(fig, src);
      else {
        const v = find(id);
        if (!v) { fail(fig, '', `« ${fig.dataset.title} » n'est plus dans la conversation`); continue; }
        fig.classList.add(v.kind);
        if (v.kind === 'excerpt') excerpt(fig, v); else shot(fig, v);
      }
    } catch (e) { fail(fig, src, e.message); }
  }
}
