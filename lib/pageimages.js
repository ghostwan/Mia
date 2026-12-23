// Images des pages générées (« Mes pages ») : les pages s'affichent dans un cadre qui ne charge rien du réseau
// (une image distante pourrait faire fuiter des données dans son adresse). Mia télécharge donc les images une fois,
// à l'enregistrement et après validation, les réduit et les intègre au HTML en data: URI.
// Pour que le modèle puisse relire et retoucher une page sans manipuler ces données, elles lui sont montrées
// sous la forme « mia-img:N » (N = rang de l'image intégrée dans la page enregistrée), remplacées au retour.

const MAX_IMAGES = 30;
const MAX_SIDE = 1200;          // px, plus grand côté après réduction
const MAX_SOURCE = 15_000_000;  // octets téléchargés au plus par image
const MAX_ONE = 600_000;        // octets d'une image intégrée (après réduction)
const MAX_TOTAL = 6_000_000;    // octets d'images intégrées par page
const TIMEOUT = 15_000;

const IMG_SRC = /(<img\b[^>]*?\ssrc\s*=\s*)(["'])(https?:\/\/[^"'\s]+)\2/gi;
const CSS_URL = /url\(\s*(["']?)(https?:\/\/[^"')\s]+)\1\s*\)/gi;
const DATA_IMG = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi;
const REF = /mia-img:(\d+)/g;

const PLACEHOLDER = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#e9e6f2"/><path d="M130 125l20-24 16 18 12-14 22 20z" fill="#b9b3cc"/><circle cx="140" cy="84" r="9" fill="#b9b3cc"/></svg>')}`;

/** Adresses distantes (https) des images d'une page : balises <img> et url() des styles. */
export function remoteImages(html) {
  const urls = new Set();
  for (const m of String(html || '').matchAll(IMG_SRC)) urls.add(m[3]);
  for (const m of String(html || '').matchAll(CSS_URL)) urls.add(m[2]);
  return [...urls];
}

/** HTML montré au modèle : images intégrées remplacées par « mia-img:N ». */
export function withImageRefs(html) {
  const seen = new Map();
  return String(html || '').replace(DATA_IMG, (uri) => {
    if (!seen.has(uri)) seen.set(uri, seen.size);
    return `mia-img:${seen.get(uri)}`;
  });
}

/** Remet les images intégrées de `previous` à la place des « mia-img:N » de `html`. */
export function restoreImageRefs(html, previous) {
  const list = [...new Set(String(previous || '').match(DATA_IMG) || [])];
  return String(html || '').replace(REF, (ref, n) => list[Number(n)] || PLACEHOLDER);
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const dataUri = async (blob, type = blob.type) => `data:${type};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;

async function shrink(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    for (const [side, quality] of [[MAX_SIDE, 0.82], [900, 0.7], [640, 0.6]]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const out = await canvas.convertToBlob({ type: 'image/webp', quality });
      // Une petite image déjà compressée reste telle quelle si la réduction ne la rend pas plus légère.
      const best = scale === 1 && blob.size <= out.size && blob.size <= MAX_ONE ? blob : out;
      if (best.size <= MAX_ONE) return best;
    }
  } finally { bitmap.close?.(); }
  return null;
}

/** Image réduite pour être gardée dans une conversation (réponse avec capture ou image générée), en data: URI. */
export async function fitImage(blob) {
  const small = await shrink(blob);
  if (!small) throw new Error('image trop lourde');
  return dataUri(small);
}

async function download(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    // Ni cookies ni référent : seule l'adresse de l'image part.
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (Number(res.headers.get('content-length')) > MAX_SOURCE) throw new Error('trop lourde');
    const blob = await res.blob();
    if (blob.size > MAX_SOURCE) throw new Error('trop lourde');
    if (type === 'image/svg+xml' || /\.svg(\?|$)/i.test(url)) {
      if (blob.size > MAX_ONE) throw new Error('trop lourde');
      return dataUri(blob, 'image/svg+xml');
    }
    if (type && !type.startsWith('image/') && type !== 'application/octet-stream') throw new Error('pas une image');
    const small = await shrink(blob);
    if (!small) throw new Error('trop lourde');
    return dataUri(small);
  } finally { clearTimeout(timer); }
}

/**
 * Télécharge et intègre les images distantes d'une page. Une image qui échoue (ou au-delà des plafonds) est
 * remplacée par un cadre gris. Renvoie le HTML et un compte rendu pour le modèle.
 */
export async function inlineImages(html) {
  const urls = remoteImages(html);
  if (!urls.length) return { html, report: '' };
  const done = new Map();
  const failed = [];
  let total = 0;
  await Promise.all(urls.slice(0, MAX_IMAGES).map(async (url) => {
    try { done.set(url, await download(url)); } catch (e) { failed.push(`${url} (${e.name === 'AbortError' ? 'délai dépassé' : e.message})`); }
  }));
  // Plafond de la page : les images sont gardées dans leur ordre d'apparition.
  for (const url of urls) {
    const uri = done.get(url);
    if (!uri) continue;
    if (total + uri.length > MAX_TOTAL) { done.delete(url); failed.push(`${url} (page trop lourde)`); continue; }
    total += uri.length;
  }
  for (const url of urls.slice(MAX_IMAGES)) failed.push(`${url} (plus de ${MAX_IMAGES} images)`);
  const swap = (url) => done.get(url) || PLACEHOLDER;
  const out = String(html)
    .replace(IMG_SRC, (m, before, q, url) => `${before}${q}${swap(url)}${q}`)
    .replace(CSS_URL, (m, q, url) => `url(${q}${swap(url)}${q})`);
  const report = ` Images intégrées : ${done.size}/${urls.length}.${failed.length ? ` Non récupérées (remplacées par un cadre gris) : ${failed.slice(0, 8).join(' ; ')}.` : ''}`;
  return { html: out, report };
}

const hosts = (urls) => [...new Set(urls.map((u) => { try { return new URL(u).host; } catch { return u; } }))];
const EXTERNAL_RE = /<(?:script|link|iframe|video|audio|source)\b[^>]*?\s(?:src|href)\s*=\s*["']?https?:\/\/[^"'\s>]+|\bfetch\(\s*["'`]https?:\/\/[^"'`]+/gi;

/** Rappel du risque du contenu externe (carte de validation, visionneuse). */
export const EXTERNAL_RISK = "Contenu externe : la page chargera des sites tiers à chaque ouverture (images, scripts, données). Ces sites verront votre adresse IP, et une page faite à partir de données privées (Jira, Teams, mails…) pourrait les leur transmettre si son contenu a été manipulé. À réserver aux pages sans donnée sensible.";

/**
 * Carte de validation des outils de page : rappel du risque quand le contenu externe est activé (ou ajouté
 * à une page qui ne l'avait pas), liste des images à télécharger sinon ; rien pour une page sans ressource distante.
 */
export function pageConfirm(args, { external = false, already = false } = {}) {
  const html = String(args?.html || '');
  if (external) {
    if (already) return undefined; // page déjà en contenu externe, choix fait lors de son activation
    const found = [...html.matchAll(EXTERNAL_RE)].map((m) => (m[0].match(/https?:\/\/[^"'`\s>]+/) || [])[0]).filter(Boolean);
    const sites = hosts([...remoteImages(html), ...found]);
    return {
      title: 'Autoriser le contenu externe pour cette page ?',
      action: 'Autoriser et enregistrer',
      note: EXTERNAL_RISK,
      fields: [
        { key: 'title', label: 'Page', show: (a) => a.title || '(titre inchangé)' },
        { key: 'sites', label: 'Sites contactés', long: true, show: () => sites.join('\n') || '(aucun repéré dans le code ; la page pourra en contacter)' },
      ],
    };
  }
  const urls = remoteImages(html);
  if (!urls.length) return undefined;
  return {
    title: `Télécharger ${urls.length > 1 ? `ces ${urls.length} images` : 'cette image'} pour la page ?`,
    action: 'Télécharger et enregistrer',
    note: "Mia télécharge une fois ces adresses pour intégrer les images à la page, qui ne contactera ensuite plus aucun site. Vérifiez qu'elles ne contiennent pas d'informations personnelles.",
    fields: [
      { key: 'title', label: 'Page', show: (a) => a.title || '(titre inchangé)' },
      { key: 'images', label: 'Images', long: true, show: () => urls.join('\n') },
    ],
  };
}
