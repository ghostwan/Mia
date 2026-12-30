// « En savoir plus » sur une nouveauté (à l'essai, experimental.changeAsk) : un clic sur une ligne de la page des nouveautés
// ouvre une conversation où ce changement est accroché (contexte `change` de lib/convcontext.js). Le modèle ne connaît pas Mia :
// les passages du guide (docs/GUIDE.md, livré avec l'extension) qui en parlent sont joints. Fonctions pures, sans DOM ni réseau.

const COMMON = new Set(('avec dans pour sans sous plus moins tout tous toute toutes cette celui celle ceux elle elles vous votre vos nous leur leurs '
  + 'mais donc comme aussi meme etre sont etait fait faire peut quand apres avant entre depuis vers chez deja encore puis selon une des les '
  + 'mia experimental nouveau nouvelle nouveaux corrige ajoute').split(' '));

/** Mots utiles d'un texte : sans accents, quatre lettres au moins (ou sigle), pluriel retiré. */
export function words(text) {
  const plain = String(text).normalize('NFD').replace(/\p{M}/gu, '');
  return [...new Set((plain.match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => w.length > 3 || /^[A-Z]{2,3}$/.test(w))
    .map((w) => w.toLowerCase()).filter((w) => !COMMON.has(w))
    .map((w) => (w.length > 4 ? w.replace(/[sx]$/, '') : w)))];
}

/** Paragraphes du guide, chacun avec le chemin de ses titres : [{ path, text }]. */
export function guideParts(md) {
  const heads = []; const parts = [];
  for (const block of String(md).split(/\n\s*\n|\n(?=#{1,4} )/)) {
    const [first, ...rest] = block.trim().split('\n');
    const head = /^(#{1,4}) (.+)/.exec(first);
    if (head) { heads.length = Math.min(heads.length, head[1].length - 1); heads[head[1].length - 1] = head[2].trim(); }
    const text = (head ? rest.join('\n') : block).trim();
    if (text) parts.push({ path: heads.slice(1).filter(Boolean).join(' › '), text });
  }
  return parts;
}

/** Passages du guide qui parlent de ce changement, dans l'ordre du guide ('' si aucun). Un mot rare compte plus qu'un mot courant. */
export function guideFor(change, md, max = 9000) {
  const wanted = words(change);
  const parts = guideParts(md).map((p, at) => ({ ...p, at, has: new Set(words(p.text)), head: new Set(words(p.path)) }));
  const weight = new Map(wanted.map((w) => [w, Math.log((parts.length + 1) / (1 + parts.filter((p) => p.has.has(w) || p.head.has(w)).length))]));
  for (const p of parts) p.score = wanted.reduce((s, w) => s + (p.has.has(w) ? weight.get(w) : 0) + (p.head.has(w) ? weight.get(w) / 2 : 0), 0);
  const best = Math.max(0, ...parts.map((p) => p.score));
  if (!best) return '';
  let size = 0;
  const kept = [];
  for (const p of parts.filter((x) => x.score >= best * 0.4).sort((a, b) => b.score - a.score || a.at - b.at)) {
    const length = p.path.length + p.text.length;
    if (kept.length === 8) break;
    if (size + length > max && kept.length) continue;
    kept.push(p); size += length;
  }
  return kept.sort((a, b) => a.at - b.at).map((p) => `## ${p.path}\n\n${p.text.slice(0, max)}`).join('\n\n');
}

const flat = (text) => String(text).replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();

/** Version d'une nouveauté, d'après CHANGELOG.md (« 2.5.0 — 29/12/2026 ») ; '' si la version installée ne la connaît pas. */
export function versionOf(change, changelog) {
  const wanted = flat(change);
  return String(changelog).split(/^## /m).slice(1).find((block) => block.replace(/\n[ \t]+(?=\S)/g, ' ').split('\n').some((l) => flat(l.replace(/^[-*] /, '')) === wanted))?.split('\n')[0].trim() || '';
}

/** Ce que le modèle lit d'une nouveauté : [{ name, text }]. */
export function changeFiles(change, { guide, changelog }) {
  const version = versionOf(change, changelog);
  const extract = guideFor(change, guide);
  return [
    { name: 'Nouveauté de Mia', text: `${change}\nVersion : ${version ? (/^Prochaine version/.test(version) ? 'version de travail installée ici, pas encore publiée' : version) : 'pas dans la version installée (mise à jour à venir)'}` },
    ...(extract ? [{ name: 'Guide de Mia (extraits, choisis par mots communs)', text: extract }] : []),
  ];
}
