// Tableaux des réponses triables, filtrables et exportables, sans DOM : ordre des lignes, filtre, CSV. L'affichage est dans
// sidepanel/livetable.js. Rien ici ne change le texte de la réponse : trier ou filtrer n'est qu'une façon de la lire.

export const ROWS_MIN = 4; // en dessous, trier ou filtrer n'apporte rien
const flat = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const EMPTY = /^[\s—–-]*$|^(n\/?a|aucune?|vide)$/i;

const SCALE = { k: 1e3, m: 1e6, md: 1e9 };
/** Nombre écrit à la française ou à l'anglaise, avec son unité (« 1 234,5 € », « 12 % », « 3,2 k€ », « 45 ms ») ; null sinon. */
export function numberOf(text) {
  const m = /^[~≈<>]?\s*([+\-−]?)\s*[$€£]?\s*(\d[\d\s\u00a0\u202f.,]*)\s*(?:(Md|[kKmM])(?![a-zé]))?\s*([^\d\s]{0,6}(?:\/[^\d\s]{1,6})?)$/.exec(String(text ?? '').trim());
  if (!m) return null;
  let digits = m[2].replace(/[\s\u00a0\u202f]/g, '');
  const [dot, comma] = [digits.lastIndexOf('.'), digits.lastIndexOf(',')];
  if (dot >= 0 && comma >= 0) digits = dot > comma ? digits.replace(/,/g, '') : digits.replace(/\./g, '').replace(',', '.');
  else if ((digits.match(/,/g) || []).length > 1) digits = digits.replace(/,/g, '');
  else if ((digits.match(/\./g) || []).length > 1) digits = digits.replace(/\./g, '');
  else digits = digits.replace(',', '.');
  const scale = m[3] === 'm' && !/^[€$£]/.test(m[4]) ? 1 : SCALE[(m[3] || '').toLowerCase()] || 1; // « 5 m » : mètres ou minutes, pas des millions
  const n = Number(digits) * scale;
  return Number.isFinite(n) ? (/[-−]/.test(m[1]) ? -n : n) : null;
}

const MONTHS = ['jan', 'fev', 'mar', 'avr', 'mai', 'juin', 'juil', 'aou', 'sep', 'oct', 'nov', 'dec'];
/** Date d'une cellule (« 2026-01-13 », « 13/01/2026 14:30 », « mar. 13 janv. 2026 ») en millisecondes ; null sinon. Sans année : celle en cours. */
export function dateOf(text, now = new Date()) {
  const t = flat(text).trim();
  const time = /(?:^|[\st,à])(\d{1,2})[:h](\d{2})(?::\d{2})?\s*$/.exec(t);
  const clock = time ? (+time[1] * 60 + +time[2]) * 60000 : 0;
  const day = (time ? t.slice(0, time.index) : t).replace(/[\s,]+$/, '').replace(/\s+a$/, '');
  let y, mo, d;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/.exec(day) || /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(day))) [d, mo, y] = [+m[1], +m[2], m[3] ? +m[3] + (m[3].length === 2 ? 2000 : 0) : now.getFullYear()];
  else if ((m = /^(?:(?:lun|mar|mer|jeu|ven|sam|dim)[a-z]*\.?\s+)?(\d{1,2})(?:er)?\s+([a-z]{3,9})\.?(?:\s+(\d{4}))?$/.exec(day))) {
    mo = MONTHS.findIndex((x) => m[2].startsWith(x)) + 1; [d, y] = [+m[1], m[3] ? +m[3] : now.getFullYear()];
  } else return null;
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  return Date.UTC(y, mo - 1, d) + clock;
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
/** Ordre des lignes (`rows` : textes des cellules) selon la colonne `col` ; `dir` 1 ou -1. Cases vides toujours à la fin, égalités dans l'ordre d'origine. */
export function sortOrder(rows, col, dir = 1) {
  const cells = rows.map((r) => String(r[col] ?? '').trim());
  const filled = cells.filter((c) => !EMPTY.test(c));
  // Une colonne n'est lue comme des dates ou des nombres que si toutes ses cases le sont.
  const read = [dateOf, numberOf].find((f) => filled.length && filled.every((c) => f(c) !== null));
  const keys = cells.map((c) => (EMPTY.test(c) ? null : read ? read(c) : c));
  return rows.map((_, i) => i).sort((a, b) => {
    if (keys[a] === null || keys[b] === null) return (keys[a] === null) - (keys[b] === null) || a - b;
    return dir * (read ? keys[a] - keys[b] : collator.compare(keys[a], keys[b])) || a - b;
  });
}

/** La ligne contient tous les mots cherchés, sans tenir compte de la casse ni des accents. */
export function rowMatches(row, query) {
  const text = flat(row.join(' '));
  return flat(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** CSV lu tel quel par Excel en français : point-virgule, retours Windows, marque UTF-8. */
export function toCsv(head, rows) {
  const cell = (v) => {
    let s = String(v ?? '').trim();
    // Un texte qui commence comme une formule serait calculé à l'ouverture du fichier.
    if (/^[=@\t]/.test(s) || (/^[+\-]/.test(s) && numberOf(s) === null)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}
