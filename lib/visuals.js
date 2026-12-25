// Visuels des réponses, sans DOM. Deux familles :
// - écrits par le modèle dans son texte : bloc ```graphique (JSON, dessiné ici) et bloc ```svg (dessin) ;
// - posés par un outil (lib/visualtools.js) : extrait vérifié, capture, image générée. Le texte porte un repère
//   « ![titre](mia-visuel:id) » seul sur sa ligne ; le contenu est dans `msg.visuals[id]` (champ facultatif, absent des
//   réponses d'avant), gardé et synchronisé avec la conversation.
// L'affichage est dans sidepanel/visuals.js.

import { plainWidgets } from './widgets.js';

const NB = '\u00a0';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ---------- Repères ----------
const MARK = /!\[([^\]\n]*)\]\(mia-visuel:([a-z0-9]+)\)/g;
export const newVisualId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
export const visualMark = (v) => `![${line(v.title).replace(/[[\]]/g, '').slice(0, 120) || 'Visuel'}](mia-visuel:${v.id})`;

/** Texte définitif d'une réponse : chaque repère seul sur sa ligne, et les visuels que le modèle a oublié de placer à la fin. */
export function placeVisuals(text, visuals) {
  if (!visuals || !Object.keys(visuals).length) return text;
  const used = new Set();
  const out = String(text || '').split('\n').map((l) => {
    for (const m of l.matchAll(MARK)) used.add(m[2]);
    return l.includes('|') ? l : l.replace(MARK, (m, _, id, at) => `${l.slice(0, at).trim() ? '\n\n' : ''}${m}${l.slice(at + m.length).trim() ? '\n\n' : ''}`);
  }).join('\n');
  const left = Object.values(visuals).filter((v) => !used.has(v.id)).map(visualMark);
  return [out.trim(), ...left].filter(Boolean).join('\n\n');
}

const FENCE = /^```(graphique|svg)[ \t]*\n([\s\S]*?)(?:^```[ \t]*$|(?![\s\S]))/gim;
/**
 * Même réponse sans visuel, pour ce qui ne sait pas les afficher (presse-papiers, Confluence, autre conversation) : un
 * graphique devient un tableau, un extrait une citation avec sa source. `speech` : à lire à voix haute, titres seulement.
 */
export function plainVisuals(text, visuals = {}, { speech = false } = {}) {
  return plainWidgets(text, { speech })
    .replace(FENCE, (m, kind, body) => {
      if (kind.toLowerCase() === 'svg') return /<svg[\s>]/i.test(body) ? `*[Dessin${svgTitle(body) ? ` : ${svgTitle(body)}` : ''}]*` : m;
      try { const c = parseChart(body); return speech ? c.title : chartMarkdown(c); } catch { return speech ? '' : m; }
    })
    .replace(MARK, (_, title, id) => {
      const v = visuals?.[id];
      if (speech) return v?.kind === 'excerpt' ? v.text : title;
      const link = v?.url ? `[${line(v.title) || v.url}](${v.url})` : line(v?.title || title);
      if (v?.kind === 'excerpt') return `${v.text.split('\n').map((l) => `> ${l}`).join('\n')}\n>\n> — ${link}`;
      return `*[${v?.kind === 'capture' ? 'Capture' : 'Image'} : ${line(v?.title || title)}]*${v?.url ? ` ${link}` : ''}`;
    });
}
export const svgTitle = (svg) => line(/<title[^>]*>([^<]*)<\/title>/i.exec(svg)?.[1]);

// ---------- Retrouver un passage mot pour mot ----------
const SAME = { '’': "'", '‘': "'", ʼ: "'", '“': '"', '”': '"', '«': '"', '»': '"', '–': '-', '—': '-', '‑': '-', '−': '-' };
const SKIPPED = /[\s\u200b-\u200d\u2060\ufeff\u00ad]/;
/** Texte réduit à ce qui compte (ni espaces, ni casse, ni variantes de guillemets et de tirets), et la place de chaque caractère. */
function keyed(text) {
  let key = '';
  const at = [];
  for (let i = 0; i < text.length; i++) {
    if (SKIPPED.test(text[i])) continue;
    const c = (SAME[text[i]] || text[i]).toLowerCase();
    key += c;
    for (let k = 0; k < c.length; k++) at.push(i);
  }
  return { key, at };
}
export const keyLength = (text) => keyed(String(text || '')).key.length;

/**
 * Le passage tel qu'il est écrit dans `source`, ou null s'il n'y est pas. « […] » dans la citation : morceaux cherchés
 * l'un après l'autre. C'est le texte de la source qui est rendu, jamais celui du modèle.
 */
export function findPassage(source, quote) {
  const src = keyed(String(source || ''));
  const find = (parts) => {
    let from = 0;
    const out = [];
    for (const part of parts) {
      const { key } = keyed(part);
      if (key.length < 3) return null;
      const i = src.key.indexOf(key, from);
      if (i < 0) return null;
      from = i + key.length;
      out.push(source.slice(src.at[i], src.at[from - 1] + 1));
    }
    return out.length ? out.join(' […] ') : null;
  };
  const q = String(quote || '').trim();
  const split = (re) => q.split(re).filter((p) => p.trim());
  const found = find([q]) || find(split(/[[(]\s*(?:…|\.{3})\s*[\])]/)) || find(split(/…|\.{3}/));
  return found && found.replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
}

/** Adresse qui ouvre la page sur le passage (fragment de texte de Chrome ; ignoré ailleurs). */
export function passageUrl(url, text) {
  const words = (s) => s.trim().split(/\s+/);
  const lines = String(text).split(/\n| \[…\] /).filter((l) => l.trim());
  if (!lines.length || !/^https?:/.test(url || '')) return url || '';
  const enc = (w) => encodeURIComponent(w.join(' ')).replace(/-/g, '%2D');
  const first = words(lines[0]), last = words(lines.at(-1));
  const short = lines.length === 1 && first.length <= 12;
  const target = short ? enc(first) : `${enc(first.slice(0, 5))},${enc(last.slice(-5))}`;
  return `${url}${url.includes('#') ? '' : '#'}:~:text=${target}`;
}

/** Documents joints et pages lues, tels qu'ils ont été donnés au modèle dans la conversation (blocs de renderContextBlocks). */
export function docsOf(messages = []) {
  const out = [];
  for (const m of messages) {
    if (m.role !== 'user' || !m.api) continue;
    const text = Array.isArray(m.api) ? m.api.map((p) => p.text || '').join('\n') : String(m.api);
    for (const [, tag, attrs, body] of text.matchAll(/<(fichier|onglet)((?: [\w-]+="[^"]*")*)>\n([\s\S]*?)\n<\/\1>/g)) {
      const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
      out.push({ kind: tag, title: a.nom || a.titre || '', url: a.url || '', text: body });
    }
  }
  return out;
}

// ---------- Graphiques ----------
const TYPES = {
  barres: 'bar', bar: 'bar', bars: 'bar', colonnes: 'bar', histogramme: 'bar',
  'barres-horizontales': 'hbar', hbar: 'hbar', classement: 'hbar',
  courbe: 'line', courbes: 'line', ligne: 'line', line: 'line', aire: 'area', area: 'area',
  secteurs: 'pie', camembert: 'pie', anneau: 'pie', pie: 'pie', donut: 'pie', doughnut: 'pie',
};
const SERIES_MAX = 8;
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[\s\u00a0\u202f%€$]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Description d'un graphique (JSON du modèle), vérifiée. Lève une erreur lisible si elle est inutilisable. */
export function parseChart(src) {
  let d;
  try { d = JSON.parse(src); } catch { throw new Error('description illisible'); }
  if (!d || typeof d !== 'object') throw new Error('description illisible');
  const type = TYPES[String(d.type || 'barres').toLowerCase().trim()];
  if (!type) throw new Error(`type « ${line(d.type)} » inconnu`);
  const raw = d.series || (d.valeurs || d.values ? [{ valeurs: d.valeurs || d.values }] : []);
  if (!Array.isArray(raw) || !raw.length) throw new Error('aucune donnée');
  const series = raw.map((s, i) => {
    const values = Array.isArray(s) ? s : s?.valeurs || s?.values || s?.data;
    return { name: line(s?.nom ?? s?.name) || (raw.length > 1 ? `Série ${i + 1}` : ''), values: Array.isArray(values) ? values.map(num) : [] };
  });
  const n = Math.max(...series.map((s) => s.values.length));
  const labels = d.categories || d.labels || [];
  const categories = Array.from({ length: n }, (_, i) => line(labels[i] ?? i + 1));
  if (!n || !series.some((s) => s.values.some((v) => v !== null))) throw new Error('aucune donnée');
  for (const s of series) while (s.values.length < n) s.values.push(null);
  const c = { type, stacked: !!(d.empile ?? d.stacked) && type !== 'line', title: line(d.titre ?? d.title), unit: line(d.unite ?? d.unit).slice(0, 24), source: line(d.source), categories, series, hidden: 0 };
  if (type === 'pie') {
    c.series = series.slice(0, 1);
    if (c.series[0].values.some((v) => v < 0)) throw new Error('valeur négative dans des secteurs');
    if (!c.series[0].values.some((v) => v > 0)) throw new Error('aucune donnée');
    // Au-delà de huit parts, les plus petites sont réunies.
    if (n > SERIES_MAX) {
      const all = categories.map((name, i) => [name, c.series[0].values[i] || 0]).sort((a, b) => b[1] - a[1]);
      const rest = all.slice(SERIES_MAX - 1).reduce((t, x) => t + x[1], 0);
      const kept = [...all.slice(0, SERIES_MAX - 1), ['Autres', rest]];
      c.categories = kept.map((x) => x[0]); c.series = [{ name: c.series[0].name, values: kept.map((x) => x[1]) }];
    }
  } else if (series.length > SERIES_MAX) { c.hidden = series.length - SERIES_MAX; c.shown = series.slice(0, SERIES_MAX); }
  return c;
}

const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
/** « 1 250 € », « 12,5 % ». */
export const formatValue = (v, unit = '') => (v === null || v === undefined ? '–' : `${numbers.format(v)}${unit ? NB + unit : ''}`);

/** Le graphique en tableau Markdown (copie, bouton « Voir les données »). */
export function chartMarkdown(c) {
  const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
  const head = ['', ...c.series.map((s) => s.name || c.unit || 'Valeur')];
  return [c.title && `**${c.title.replace(/\*/g, '')}**\n`,
    `| ${head.map(cell).join(' | ')} |`, `|${head.map(() => '---').join('|')}|`,
    ...c.categories.map((name, i) => `| ${[name, ...c.series.map((s) => formatValue(s.values[i], c.unit))].map(cell).join(' | ')} |`),
    c.source && `\nSource : ${c.source}`].filter(Boolean).join('\n');
}

/** Graduations rondes qui couvrent [min, max] (zéro compris pour les barres et les aires). */
export function ticks(min, max, count = 4) {
  if (min === max) { if (max === 0) max = 1; else if (max > 0) min = Math.min(0, min); else max = 0; }
  const raw = (max - min) / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * pow >= raw * 0.999) * pow;
  const from = Math.floor(min / step + 1e-9), to = Math.ceil(max / step - 1e-9);
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}

const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';
const CHAR = 0.56; // largeur moyenne d'un caractère, en em
const wide = (s, size) => String(s).length * size * CHAR;
const cut = (s, max, size) => { const n = Math.floor(max / (size * CHAR)); return s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s; };
const r1 = (n) => Math.round(n * 10) / 10;
const color = (i) => `var(--viz-${i + 1})`;
const label = (x, y, s, { anchor = 'start', size = 11.5, ink = '--viz-muted', weight = 400, full } = {}) =>
  `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="var(${ink})">${esc(s)}${full && full !== s ? `<title>${esc(full)}</title>` : ''}</text>`;

function wrap(s, max, size) {
  const out = [];
  for (const w of s.split(' ')) {
    if (out.length && wide(`${out.at(-1)} ${w}`, size) <= max) out[out.length - 1] += ` ${w}`; else out.push(w);
  }
  return out.map((l) => cut(l, max, size));
}

/** Barre à bout arrondi (4 px) côté valeur, droite sur la ligne de base. */
function bar(x, y, w, h, side) {
  const r = Math.min(4, w, h, side === 'top' || side === 'bottom' ? w / 2 : h / 2);
  const p = { top: `M${r1(x)} ${r1(y + h)}V${r1(y + r)}q0-${r} ${r}-${r}h${r1(w - 2 * r)}q${r} 0 ${r} ${r}V${r1(y + h)}Z`,
    bottom: `M${r1(x)} ${r1(y)}V${r1(y + h - r)}q0 ${r} ${r} ${r}h${r1(w - 2 * r)}q${r} 0 ${r}-${r}V${r1(y)}Z`,
    right: `M${r1(x)} ${r1(y)}H${r1(x + w - r)}q${r} 0 ${r} ${r}v${r1(h - 2 * r)}q0 ${r}-${r} ${r}H${r1(x)}Z`,
    left: `M${r1(x + w)} ${r1(y)}H${r1(x + r)}q-${r} 0-${r} ${r}v${r1(h - 2 * r)}q0 ${r} ${r} ${r}H${r1(x + w)}Z` };
  return p[side] || `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}Z`;
}

/**
 * Le graphique en SVG, à la largeur donnée (texte à taille constante). Couleurs en variables CSS (`--viz-*`). Zones de survol :
 * `.viz-hit[data-i]` = rang de la catégorie, `.viz-at[data-i]` = repère à montrer.
 */
export function drawChart(chart, width) {
  const c = chart.shown ? { ...chart, series: chart.shown } : chart;
  const W = Math.round(Math.max(240, Math.min(width || 0, 900)));
  const out = [];
  let y = 0;
  const pie = c.type === 'pie';
  const unitShort = c.unit.length <= 3 ? c.unit : '';
  if (c.title) for (const l of wrap(c.title, W, 13.5)) { y += 18; out.push(label(0, y - 4, l, { size: 13.5, ink: '--viz-text', weight: 600 })); }
  if (c.unit && !unitShort) { y += 16; out.push(label(0, y - 4, `En ${c.unit}`)); }
  if (c.series.length > 1) {
    let x = 0; y += 20;
    c.series.forEach((s, i) => {
      const name = cut(s.name, W - 16, 11.5);
      const w = 14 + wide(name, 11.5) + 14;
      if (x && x + w - 14 > W) { x = 0; y += 18; }
      out.push(`<rect x="${r1(x)}" y="${y - 13}" width="9" height="9" rx="2.5" fill="${color(i)}"/>`, label(x + 14, y - 5, name, { full: s.name }));
      x += w;
    });
  }
  y += 10;
  let body;
  if (pie) body = drawPie(c, W, y);
  else {
    // Des noms trop longs pour tenir sous leur barre : barres couchées, lisibles en entier.
    const longest = Math.max(...c.categories.map((n) => wide(n, 11.5)));
    const lying = c.type === 'hbar' || (c.type === 'bar' && c.categories.length <= 14 && longest > (W - 44) / c.categories.length - 6);
    body = lying ? drawRows(c, W, y, unitShort) : drawPlot(c, W, y, unitShort);
  }
  out.push(...body.out);
  y = body.y;
  const foot = [c.source && `Source : ${c.source}`, c.hidden && `${c.hidden} autre${c.hidden > 1 ? 's' : ''} série${c.hidden > 1 ? 's' : ''} dans les données`].filter(Boolean).join(' · ');
  if (foot) for (const l of wrap(foot, W, 11)) { y += 16; out.push(label(0, y - 3, l, { size: 11 })); }
  const H = Math.ceil(y + 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}" role="img" aria-label="${esc(c.title || 'Graphique')}">${out.join('')}</svg>`;
}

function drawPie(c, W, top) {
  const values = c.series[0].values.map((v) => v || 0);
  const total = values.reduce((a, b) => a + b, 0);
  const out = [];
  const side = W >= 330;
  const R = Math.min(78, W / 2 - 4), inner = R * 0.58;
  const rowsH = c.categories.length * 22;
  const H = side ? Math.max(2 * R, rowsH) : 2 * R;
  const cx = side ? R : W / 2, cy = top + H / 2;
  let a = -Math.PI / 2;
  values.forEach((v, i) => {
    if (!v) return;
    const sweep = Math.min((v / total) * 2 * Math.PI, 2 * Math.PI - 0.0001);
    const at = (rad, ang) => `${r1(cx + rad * Math.cos(ang))} ${r1(cy + rad * Math.sin(ang))}`;
    const big = sweep > Math.PI ? 1 : 0;
    out.push(`<path class="viz-hit" data-i="${i}" d="M${at(R, a)}A${R} ${R} 0 ${big} 1 ${at(R, a + sweep)}L${at(inner, a + sweep)}A${r1(inner)} ${r1(inner)} 0 ${big} 0 ${at(inner, a)}Z" fill="${color(i)}" stroke="var(--viz-surface)" stroke-width="2"/>`);
    a += sweep;
  });
  const x0 = side ? 2 * R + 18 : 0;
  let y = side ? top + (H - rowsH) / 2 : top + H + 10;
  c.categories.forEach((name, i) => {
    const share = `${numbers.format(Math.round((values[i] / total) * 1000) / 10)}${NB}%`;
    const value = c.unit === '%' || (!c.unit && Math.abs(total - 100) < 0.5) ? share : `${share} · ${formatValue(values[i], c.unit)}`;
    const shown = cut(name, Math.max(40, W - x0 - 14 - wide(value, 11.5) - 10), 11.5);
    out.push(`<rect x="${x0}" y="${r1(y + 5)}" width="9" height="9" rx="2.5" fill="${color(i)}"/>`,
      label(x0 + 14, y + 13.5, shown, { ink: '--viz-text', full: name }), label(W, y + 13.5, value, { anchor: 'end' }));
    y += 22;
  });
  return { out, y: Math.max(y, top + H) };
}

/** Étendue des valeurs ; barres empilées : sommes positives et négatives de chaque catégorie. */
function range(c, zero) {
  const all = c.stacked
    ? c.categories.flatMap((_, i) => [1, -1].map((sign) => c.series.reduce((t, s) => t + Math.max(0, sign * (s.values[i] || 0)), 0) * sign))
    : c.series.flatMap((s) => s.values).filter((v) => v !== null);
  return [Math.min(...all, ...(zero ? [0] : [])), Math.max(...all, ...(zero ? [0] : []))];
}
const axisLabel = (max) => (v) => (max >= 10000 ? compact : numbers).format(v);

/** Barres verticales, courbes et aires. */
function drawPlot(c, W, top, unit) {
  const out = [];
  const bars = c.type === 'bar';
  const [min, max] = range(c, bars || c.type === 'area');
  const steps = ticks(min, max);
  const lo = steps[0], hi = steps.at(-1);
  const text = axisLabel(Math.max(Math.abs(lo), Math.abs(hi)));
  const names = steps.map((v) => `${text(v)}${unit ? NB + unit : ''}`);
  const left = Math.ceil(Math.max(...names.map((s) => wide(s, 11)))) + 8;
  const n = c.categories.length;
  const last = !bars && c.series.length === 1 ? c.series[0].values.findLastIndex((v) => v !== null) : -1;
  const right = last === n - 1 && last >= 0 ? wide(formatValue(c.series[0].values[last], unit), 11.5) + 8 : 6;
  const H = 180, t = top + 10, bottom = t + H;
  const pw = W - left - right;
  const Y = (v) => bottom - ((v - lo) / (hi - lo)) * H;
  steps.forEach((v, i) => out.push(`<line x1="${left}" x2="${W - right}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" stroke="var(${v === 0 ? '--viz-axis' : '--viz-grid'})"/>`, label(left - 6, Y(v) + 4, names[i], { anchor: 'end', size: 11 })));
  const slot = bars ? pw / n : pw / Math.max(1, n - 1);
  const X = (i) => (bars ? left + slot * (i + 0.5) : n === 1 ? left + pw / 2 : left + slot * i);
  // Un nom sur k, pour qu'ils ne se touchent pas.
  const widest = Math.min(90, Math.max(...c.categories.map((s) => wide(s, 11))));
  const every = Math.max(1, Math.ceil((widest + 8) / slot));
  c.categories.forEach((name, i) => {
    if (i % every) return;
    const s = cut(name, Math.max(slot * every - 4, 24), 11);
    const half = wide(s, 11) / 2;
    out.push(label(Math.min(Math.max(X(i), half), W - half), bottom + 17, s, { anchor: 'middle', size: 11, full: name }));
  });
  if (bars) {
    const k = c.stacked ? 1 : c.series.length;
    const w = Math.max(1.5, Math.min(24, (slot * 0.76 - 2 * (k - 1)) / k));
    const values = k === 1 && c.series.length === 1 && n <= 12 && Math.max(...c.series[0].values.map((v) => wide(formatValue(v, unit), 11))) < slot - 2;
    c.categories.forEach((_, i) => {
      const sum = { 1: 0, '-1': 0 };
      c.series.forEach((s, j) => {
        const v = s.values[i];
        if (!v) return;
        const sign = Math.sign(v);
        const from = c.stacked ? sum[sign] : 0;
        sum[sign] += v;
        const end = !c.stacked || !c.series.slice(j + 1).some((o) => Math.sign(o.values[i] || 0) === sign);
        const x = X(i) - (k * w + 2 * (k - 1)) / 2 + (c.stacked ? 0 : j * (w + 2));
        const a = Y(from), b = Y(from + v);
        const gap = from && Math.abs(a - b) > 3 ? 2 : 0;
        const h = Math.max(1, Math.abs(a - b) - gap);
        out.push(`<path d="${bar(x, sign > 0 ? b : a + gap, w, h, end ? (sign > 0 ? 'top' : 'bottom') : '')}" fill="${color(j)}"/>`);
        if (values) out.push(label(X(i), sign > 0 ? b - 5 : b + 13, formatValue(v, unit), { anchor: 'middle', size: 11, ink: '--viz-text' }));
      });
    });
    c.categories.forEach((_, i) => out.push(`<rect class="viz-hit" data-i="${i}" x="${r1(left + slot * i)}" y="${t}" width="${r1(slot)}" height="${H}" fill="transparent"/>`));
    return { out, y: bottom + 24 };
  }
  const base = c.categories.map(() => 0);
  const ends = c.series.map((s) => s.values.map((v, i) => { if (v === null) return null; if (!c.stacked) return v; base[i] += v; return base[i]; }));
  ends.forEach((values, j) => {
    // Une valeur absente coupe la courbe.
    const runs = values.reduce((all, v, i) => { if (v === null) all.push([]); else all.at(-1).push(i); return all; }, [[]]).filter((r) => r.length);
    for (const run of runs) {
      const path = run.map((i, p) => `${p ? 'L' : 'M'}${r1(X(i))} ${r1(Y(values[i]))}`).join('');
      if (c.type === 'area') {
        const under = (i) => (c.stacked ? values[i] - c.series[j].values[i] : 0);
        out.push(`<path d="${path}${[...run].reverse().map((i) => `L${r1(X(i))} ${r1(Y(under(i)))}`).join('')}Z" fill="${color(j)}" fill-opacity="${c.stacked ? 0.35 : 0.12}"/>`);
      }
      out.push(`<path d="${path}" fill="none" stroke="${color(j)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      if (run.length === 1) out.push(`<circle cx="${r1(X(run[0]))}" cy="${r1(Y(values[run[0]]))}" r="4" fill="${color(j)}"/>`);
    }
  });
  if (last >= 0) {
    const v = c.series[0].values[last];
    out.push(`<circle cx="${r1(X(last))}" cy="${r1(Y(v))}" r="4" fill="${color(0)}" stroke="var(--viz-surface)" stroke-width="2"/>`);
    if (last === n - 1) out.push(label(X(last) + 8, Y(v) + 4, formatValue(v, unit), { ink: '--viz-text' }));
  }
  c.categories.forEach((_, i) => out.push(`<g class="viz-at" data-i="${i}" opacity="0"><line x1="${r1(X(i))}" x2="${r1(X(i))}" y1="${t}" y2="${bottom}" stroke="var(--viz-axis)"/>${
    ends.map((vals, j) => (vals[i] === null ? '' : `<circle cx="${r1(X(i))}" cy="${r1(Y(vals[i]))}" r="4" fill="${color(j)}" stroke="var(--viz-surface)" stroke-width="2"/>`)).join('')}</g>`));
  c.categories.forEach((_, i) => {
    const from = i ? X(i) - slot / 2 : left - 4, to = i < n - 1 ? X(i) + slot / 2 : W;
    out.push(`<rect class="viz-hit" data-i="${i}" x="${r1(from)}" y="${t}" width="${r1(Math.max(1, to - from))}" height="${H}" fill="transparent"/>`);
  });
  return { out, y: bottom + 24 };
}

/** Barres couchées : un rang par catégorie, valeur au bout. */
function drawRows(c, W, top, unit) {
  const out = [];
  const k = c.stacked ? 1 : c.series.length;
  const h = k > 1 ? 11 : 16;
  const slot = k * h + (k - 1) * 2 + 12;
  const [min, max] = range(c, true);
  const total = (i, sign) => c.series.reduce((t, s) => t + Math.max(0, sign * (s.values[i] || 0)), 0) * sign;
  const shown = (v) => formatValue(v, unit);
  const room = Math.max(...c.categories.flatMap((_, i) => (c.stacked ? [total(i, 1)] : c.series.map((s) => s.values[i]))).map((v) => wide(shown(v), 11.5))) + 8;
  const names = Math.min(W * 0.42, Math.max(...c.categories.map((n) => wide(n, 11.5)))) + 8; // au plus 42 % de la largeur
  const neg = min < 0 ? room : 0;
  const x0 = names + neg, pw = Math.max(30, W - x0 - room);
  const X = (v) => x0 + ((v - min) / ((max - min) || 1)) * pw;
  const t = top + 2;
  c.categories.forEach((name, i) => {
    const y = t + i * slot + 6;
    // Nom long : deux lignes, coupé au-delà.
    let rows = wrap(name, names - 8, 11.5);
    if (rows.length > 2) rows = [rows[0], cut(rows.slice(1).join(' '), names - 8, 11.5)];
    rows.forEach((s, r) => out.push(label(names - 8, t + (i + 0.5) * slot + 4 + (r - (rows.length - 1) / 2) * 12.5, s, { anchor: 'end', size: 11.5, ink: '--viz-text', full: name })));
    const sum = { 1: 0, '-1': 0 };
    c.series.forEach((s, j) => {
      const v = s.values[i];
      if (v === null) return;
      const sign = v < 0 ? -1 : 1;
      const from = c.stacked ? sum[sign] : 0;
      sum[sign] += v;
      const end = !c.stacked || !c.series.slice(j + 1).some((o) => o.values[i] && Math.sign(o.values[i]) === sign);
      const by = y + (c.stacked ? 0 : j * (h + 2));
      const a = X(from), b = X(from + v);
      const gap = from && Math.abs(a - b) > 3 ? 2 : 0;
      if (v) out.push(`<path d="${bar(sign > 0 ? a + gap : b, by, Math.max(1, Math.abs(a - b) - gap), h, end ? (sign > 0 ? 'right' : 'left') : '')}" fill="${color(j)}"/>`);
      if (!c.stacked) out.push(label(b + 6 * sign, by + h / 2 + 4, shown(v), { anchor: sign > 0 ? 'start' : 'end' }));
    });
    if (c.stacked && min >= 0) out.push(label(X(total(i, 1)) + 6, y + h / 2 + 4, shown(total(i, 1))));
  });
  const bottom = t + c.categories.length * slot;
  out.push(`<line x1="${r1(X(0))}" x2="${r1(X(0))}" y1="${t}" y2="${r1(bottom)}" stroke="var(--viz-axis)"/>`);
  c.categories.forEach((_, i) => out.push(`<rect class="viz-hit" data-i="${i}" x="0" y="${r1(t + i * slot)}" width="${W}" height="${slot}" fill="transparent"/>`));
  return { out, y: bottom + 6 };
}
