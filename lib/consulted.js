// Ce que Mia a lu dans Teams, Outlook ou un site ouvert en arrière-plan, gardé avec la réponse (`msg.consulted`) et montré
// replié dans le chat (« Consulté dans Teams »). Les outils (lib/tools.js) l'annoncent par `ctx.consulted`, fourni par le chat seul.
// Une source : { site, url, parts: [{ title, text, url? }] } ; toutes les pages web partagent la source WEB_SITE.
export const WEB_SITE = 'web';
const PARTS_MAX = 20;   // extraits par source
const TEXT_MAX = 3000;  // caractères par extrait
const TOTAL_MAX = 40000; // caractères par réponse : la conversation reste légère à enregistrer

const web = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
const clean = (text) => String(text ?? '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Liste complétée par une lecture (nouvelle liste) ; un même extrait relu remplace le précédent. */
export function addConsulted(list, { site, url, parts }) {
  const sources = (list || []).map((s) => ({ ...s, parts: [...s.parts] }));
  let source = sources.find((s) => s.site === site);
  const fresh = !source;
  source ||= { site, url: web(url), parts: [] };
  let left = TOTAL_MAX - sources.reduce((n, s) => n + s.parts.reduce((m, p) => m + p.text.length, 0), 0);
  for (const p of parts || []) {
    const full = clean(p.text);
    if (!full) continue;
    const title = clean(p.title).replace(/\s+/g, ' ').slice(0, 160);
    const link = web(p.url);
    const at = source.parts.findIndex((x) => x.title === title && (x.url || '') === link);
    if (at < 0 && source.parts.length >= PARTS_MAX) break;
    if (at >= 0) left += source.parts[at].text.length;
    const max = Math.min(TEXT_MAX, left);
    if (max < 200 && full.length > max) { if (at >= 0) left -= source.parts[at].text.length; break; }
    const text = full.length > max ? `${full.slice(0, max - 2)}\n…` : full;
    left -= text.length;
    const part = { title, text, ...(link ? { url: link } : {}) };
    if (at < 0) source.parts.push(part); else source.parts[at] = part;
  }
  if (fresh && source.parts.length) sources.push(source);
  return sources;
}

/** Libellé de la ligne repliée : « Consulté dans Teams », et ce qu'elle contient (« Léa Martin », « 3 extraits »). */
export function consultedLabel({ site, parts }) {
  const n = parts.length;
  return { title: site === WEB_SITE ? 'Consulté sur le web' : `Consulté dans ${site}`,
    detail: n === 1 ? parts[0].title : `${n} ${site === WEB_SITE ? 'pages' : 'extraits'}` };
}
