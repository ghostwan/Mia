// Carte des lieux d'une réponse (widget ```carte de lib/widgets.js), sans DOM : projection, cadrage, tuiles, liens et
// recherche des adresses. Deux fonds : Google Maps (clé `settings.maps.apiKey`, carte intégrée « Maps Embed », un lieu à
// la fois) ; sans clé, tuiles OpenStreetMap dessinées par sidepanel/widgets.js (tous les lieux, déplacement, zoom).
// Ce qui part : la zone affichée au serveur de tuiles, les adresses sans coordonnées à Nominatim, ou le lieu à Google.

export const TILE = 256;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 18;
const LAT_MAX = 85.0511; // au-delà, la projection de Mercator n'a plus de tuile
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Un lieu a-t-il des coordonnées ? */
export const located = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);

/** Latitude, longitude → position en pixels dans la carte du monde au zoom `z` (Mercator, tuiles de 256 px). */
export function project(lat, lon, z) {
  const n = TILE * 2 ** z;
  const s = Math.sin((clamp(lat, -LAT_MAX, LAT_MAX) * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}
export function unproject(x, y, z) {
  const n = TILE * 2 ** z;
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI, lon: (x / n) * 360 - 180 };
}

/** Vue qui montre tous les points dans un cadre de `width` × `height` px : { lat, lon, zoom }. Un seul point : zoom `single`. */
export function fit(points, width, height, { pad = 40, single = 15, max = 17 } = {}) {
  const pts = points.filter(located);
  if (!pts.length) return { lat: 20, lon: 0, zoom: MIN_ZOOM };
  if (pts.length === 1) return { lat: pts[0].lat, lon: pts[0].lon, zoom: single };
  let zoom = max;
  let box;
  for (; zoom >= MIN_ZOOM; zoom--) {
    const xy = pts.map((p) => project(p.lat, p.lon, zoom));
    box = { x0: Math.min(...xy.map((p) => p.x)), x1: Math.max(...xy.map((p) => p.x)), y0: Math.min(...xy.map((p) => p.y)), y1: Math.max(...xy.map((p) => p.y)) };
    if (box.x1 - box.x0 <= width - 2 * pad && box.y1 - box.y0 <= height - 2 * pad) break;
  }
  zoom = Math.max(zoom, MIN_ZOOM);
  return { ...unproject((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, zoom), zoom };
}

/** Coin haut gauche de la vue, en pixels de la carte du monde. */
export function origin(view, width, height) {
  const c = project(view.lat, view.lon, view.zoom);
  return { x: c.x - width / 2, y: c.y - height / 2 };
}
/** Tuiles qui couvrent la vue : { id, z, x, y, left, top } (position dans le cadre ; x replié au-delà de l'antiméridien). */
export function tiles(view, width, height) {
  const o = origin(view, width, height);
  const n = 2 ** view.zoom;
  const out = [];
  for (let ty = Math.max(0, Math.floor(o.y / TILE)); ty <= Math.min(n - 1, Math.floor((o.y + height - 1) / TILE)); ty++) {
    for (let tx = Math.floor(o.x / TILE); tx <= Math.floor((o.x + width - 1) / TILE); tx++) {
      out.push({ id: `${view.zoom}/${tx}/${ty}`, z: view.zoom, x: ((tx % n) + n) % n, y: ty, left: Math.round(tx * TILE - o.x), top: Math.round(ty * TILE - o.y) });
    }
  }
  return out;
}
/** Position d'un lieu dans le cadre. */
export function place(view, width, height, p) {
  const o = origin(view, width, height);
  const xy = project(p.lat, p.lon, view.zoom);
  return { left: Math.round(xy.x - o.x), top: Math.round(xy.y - o.y) };
}
/** Vue déplacée de (dx, dy) pixels ; la latitude reste dans la carte. */
export function pan(view, dx, dy) {
  const c = project(view.lat, view.lon, view.zoom);
  const next = unproject(c.x + dx, c.y + dy, view.zoom);
  return { lat: clamp(next.lat, -LAT_MAX, LAT_MAX), lon: ((((next.lon + 180) % 360) + 360) % 360) - 180, zoom: view.zoom };
}
export const zoomed = (view, by) => ({ ...view, zoom: clamp(view.zoom + by, MIN_ZOOM, MAX_ZOOM) });

export const OSM_TILES = 'https://tile.openstreetmap.org';
export const tileUrl = (t) => `${OSM_TILES}/${t.z}/${t.x}/${t.y}.png`;

/**
 * Ce qu'on cherche pour situer un lieu, par ordre d'essai. Adresse qui commence par un numéro de rue : elle seule (le nom d'un
 * commerce égare la recherche) ; sinon le nom avec l'adresse (« Jardin des plantes, Nantes »), puis l'adresse seule.
 */
export const placeQueries = (p) => (!p.address ? [p.name] : /^\s*\d{1,4}\b/.test(p.address) || !p.name ? [p.address] : [`${p.name}, ${p.address}`, p.address]).filter(Boolean);
const coords = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
/** Ce qu'on donne à Google Maps : nom et adresse (il en trouve la fiche), sinon les coordonnées, sinon le nom. */
const googleQuery = (p) => (p.address ? [p.name, p.address].filter(Boolean).join(', ') : located(p) ? coords(p) : p.name);
/** Page Google Maps du lieu, dans un onglet. */
export const mapsLink = (p) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: googleQuery(p) })}`;
/** Carte intégrée Google (Maps Embed API, mode « place ») : la clé n'est envoyée qu'à Google. */
export const embedUrl = (key, p) => `https://www.google.com/maps/embed/v1/place?${new URLSearchParams({ key, q: googleQuery(p), language: 'fr' })}`;

// ---------- Recherche d'une adresse (Nominatim, OpenStreetMap) ----------
// Une demande par seconde au plus (règle d'usage du service), l'une après l'autre ; résultats gardés sur cet ordinateur
// (cache local `mapPlaces`, propre à l'appareil : jamais synchronisé) pour ne pas redemander à chaque affichage.
export const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const CACHE_KEY = 'mapPlaces';
const CACHE_MAX = 300;
const GAP = 1100;
const known = new Map(); // demande → { lat, lon } | null (introuvable, pour cette session)
let stored = null;
let line = Promise.resolve();
let lastAt = 0;
const norm = (q) => String(q || '').replace(/\s+/g, ' ').trim().toLowerCase();
const area = () => globalThis.chrome?.storage?.local;
async function cache() {
  if (!stored) stored = (async () => { try { return (await area()?.get(CACHE_KEY))?.[CACHE_KEY] || {}; } catch { return {}; } })();
  return stored;
}
async function keep(q, at) {
  const all = await cache();
  all[q] = [at.lat, at.lon];
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete all[k];
  try { await area()?.set({ [CACHE_KEY]: all }); } catch { /* cache seulement */ }
}
/**
 * Coordonnées d'une adresse ou d'un nom de lieu : { lat, lon }, ou null si rien n'est trouvé. Rejette si le service ne
 * répond pas (rien n'est alors retenu : la demande repartira au prochain affichage).
 */
export async function locate(query, { fetcher = (...a) => fetch(...a), gap = GAP } = {}) {
  const q = norm(query);
  if (!q) return null;
  if (known.has(q)) return known.get(q);
  const saved = (await cache())[q];
  if (saved) { const at = { lat: saved[0], lon: saved[1] }; known.set(q, at); return at; }
  const run = line.then(async () => {
    if (known.has(q)) return known.get(q); // demandée deux fois dans la même carte
    const wait = lastAt + gap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
    const res = await fetcher(`${NOMINATIM}?${new URLSearchParams({ format: 'jsonv2', limit: '1', 'accept-language': 'fr', q })}`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`recherche d'adresse indisponible (${res.status})`);
    const [hit] = await res.json();
    const at = hit && Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lon)) ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null;
    known.set(q, at);
    if (at) await keep(q, at);
    return at;
  });
  line = run.catch(() => {});
  return run;
}
/** Pour les tests : oublie ce qui a été trouvé pendant la session. */
export function forgetPlaces() { known.clear(); stored = null; lastAt = 0; }
