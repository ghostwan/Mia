// Carte des lieux : bloc lu, texte hors du chat, projection et cadrage, tuiles, liens, recherche d'adresse (une demande
// à la fois, résultats gardés), clé Google Maps jamais synchronisée.
import assert from 'node:assert/strict';
import { parseMap, placeName, plainWidget, widgetKind } from '../../lib/widgets.js';
import { project, unproject, fit, tiles, place, pan, zoomed, tileUrl, mapsLink, embedUrl, placeQueries, locate, forgetPlaces, located, MAX_ZOOM } from '../../lib/maps.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { DEFAULT_SETTINGS } from '../../lib/storage.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

// ---- Bloc : lieux par adresse ou coordonnées ; ce qui est illisible est écarté.
assert.equal(widgetKind('carte'), 'map');
const m = parseMap(JSON.stringify({ titre: 'Musées à Nantes', lieux: [
  { nom: 'Musée d’arts', adresse: '10 rue Georges-Clemenceau, 44000 Nantes', note: 'fermé le mardi', url: 'https://exemple.com/musee' },
  { nom: 'Île de Nantes', lat: '47,205', lon: -1.555 }, { nom: 'Sans longitude', lat: 47 }, { nom: 'Hors carte', lat: 120, lon: 3 },
  'Château des ducs', { note: 'rien' }, { adresse: '1 place X', url: 'javascript:alert(1)' }] }));
assert.equal(m.title, 'Musées à Nantes');
assert.deepEqual(m.places.map((p) => [p.name, p.address, p.lat, p.lon]), [
  ['Musée d’arts', '10 rue Georges-Clemenceau, 44000 Nantes', null, null], ['Île de Nantes', '', 47.205, -1.555],
  ['Sans longitude', '', null, null], ['Hors carte', '', null, null], ['Château des ducs', '', null, null], ['', '1 place X', null, null]]);
assert.equal(m.places[0].url, 'https://exemple.com/musee'); assert.equal(m.places[5].url, '');
assert.equal(parseMap('{"nom":"Paris","lat":48.8566,"lon":2.3522}').places.length, 1); // un seul lieu, sans liste
assert.equal(parseMap(JSON.stringify({ lieux: Array.from({ length: 40 }, (_, i) => `Lieu ${i}`) })).places.length, 20);
assert.throws(() => parseMap('{"lieux":[]}'), /aucun lieu/);
assert.throws(() => parseMap('{oups'), /illisible/);
assert.equal(placeName({ name: '', address: '', lat: 47.2, lon: -1.5 }), '47.2000, -1.5000');
// Hors du chat : une liste de liens, pas du JSON.
const plain = plainWidget('map', JSON.stringify({ titre: 'Musées', lieux: [{ nom: 'Musée', adresse: '10 rue X, Nantes', note: 'fermé le mardi' }, { nom: 'Île', lat: 47.205, lon: -1.555, url: 'https://exemple.com/ile' }] }));
assert.equal(plain, '**Musées**\n- [Musée](https://www.google.com/maps/search/?api=1&query=Mus%C3%A9e%2C+10+rue+X%2C+Nantes) (10 rue X, Nantes, fermé le mardi)\n- [Île](https://exemple.com/ile)');
assert.match(renderMarkdown('```carte\n{"lieux":["Paris"]}\n```', { visuals: true }), /<figure class="visual" data-kind="map"/);

// ---- Projection : aller et retour, repères connus.
assert.ok(near(project(0, 0, 0).x, 128) && near(project(0, 0, 0).y, 128));
assert.ok(near(project(0, -180, 2).x, 0) && near(project(85.0511, 0, 0).y, 0, 1e-2));
const back = unproject(...Object.values(project(47.2184, -1.5536, 13)), 13);
assert.ok(near(back.lat, 47.2184) && near(back.lon, -1.5536));

// ---- Cadrage : tous les lieux dans le cadre, marge comprise ; un seul lieu : zoom de quartier.
const pts = [{ lat: 47.2184, lon: -1.5536 }, { lat: 48.8566, lon: 2.3522 }, { lat: 43.2965, lon: 5.3698 }, { name: 'sans coordonnées' }];
for (const [w, h] of [[348, 220], [438, 220]]) {
  const v = fit(pts, w, h);
  for (const p of pts.filter(located)) { const at = place(v, w, h, p); assert.ok(at.left >= 40 && at.left <= w - 40 && at.top >= 40 && at.top <= h - 40, `${w} px : ${JSON.stringify(at)}`); }
  assert.ok(pts.filter(located).some((p) => { const at = place(zoomed(v, 1), w, h, p); return at.left < 40 || at.left > w - 40 || at.top < 40 || at.top > h - 40; }), 'zoom le plus serré possible');
}
assert.deepEqual(fit([pts[0]], 348, 220), { lat: 47.2184, lon: -1.5536, zoom: 15 });
assert.equal(fit([pts[0], { ...pts[0] }], 348, 220).zoom, 17); // même point deux fois : pas de zoom sans fin
assert.equal(fit([], 348, 220).zoom, 1);

// ---- Tuiles : elles couvrent tout le cadre, sans trou ; le monde se replie à l'antiméridien.
const view = fit(pts, 348, 220);
const ts = tiles(view, 348, 220);
assert.ok(ts.length >= 2 && ts.every((t) => t.z === view.zoom && t.x >= 0 && t.x < 2 ** view.zoom && t.y >= 0 && t.y < 2 ** view.zoom));
assert.ok(Math.min(...ts.map((t) => t.left)) <= 0 && Math.max(...ts.map((t) => t.left + 256)) >= 348 && Math.min(...ts.map((t) => t.top)) <= 0 && Math.max(...ts.map((t) => t.top + 256)) >= 220);
assert.equal(new Set(ts.map((t) => t.id)).size, ts.length);
assert.equal(tileUrl({ z: 5, x: 15, y: 11 }), 'https://tile.openstreetmap.org/5/15/11.png');
const far = tiles({ lat: 0, lon: 179.9, zoom: 2 }, 348, 220);
assert.ok(far.some((t) => t.x === 3) && far.some((t) => t.x === 0), 'antiméridien : tuiles des deux bords');
// Déplacement et zoom : bornés.
const moved = pan(view, 100, 0); assert.ok(moved.lon > view.lon && near(moved.lat, view.lat));
assert.ok(pan({ lat: 80, lon: 0, zoom: 3 }, 0, -5000).lat <= 85.0511);
assert.ok(near(pan({ lat: 0, lon: 179, zoom: 2 }, 30, 0).lon, -170.453125, 1e-3));
assert.equal(zoomed({ lat: 0, lon: 0, zoom: MAX_ZOOM }, 1).zoom, MAX_ZOOM); assert.equal(zoomed({ lat: 0, lon: 0, zoom: 1 }, -1).zoom, 1);

// ---- Liens : fiche du lieu par nom et adresse, sinon coordonnées ; carte intégrée avec la clé.
assert.equal(mapsLink({ name: 'Île', address: '', lat: 47.205, lon: -1.555 }), 'https://www.google.com/maps/search/?api=1&query=47.205000%2C-1.555000');
assert.equal(mapsLink({ name: 'Paris', address: '' }), 'https://www.google.com/maps/search/?api=1&query=Paris');
assert.equal(embedUrl('CLE', { name: 'Musée', address: '10 rue X, Nantes' }), 'https://www.google.com/maps/embed/v1/place?key=CLE&q=Mus%C3%A9e%2C+10+rue+X%2C+Nantes&language=fr');
// Adresse avec numéro : cherchée seule (le nom d'un commerce égare la recherche) ; sinon nom et ville.
assert.deepEqual(placeQueries({ name: 'Musée', address: '10 rue X, 44000 Nantes' }), ['10 rue X, 44000 Nantes']);
assert.deepEqual(placeQueries({ name: 'Jardin des plantes', address: '44000 Nantes' }), ['Jardin des plantes, 44000 Nantes', '44000 Nantes']); // code postal : pas un numéro de rue
assert.deepEqual(placeQueries({ name: 'Jardin des plantes', address: 'rue Stanislas-Baudry, Nantes' }), ['Jardin des plantes, rue Stanislas-Baudry, Nantes', 'rue Stanislas-Baudry, Nantes']);
assert.deepEqual(placeQueries({ name: 'Paris', address: '' }), ['Paris']); assert.deepEqual(placeQueries({ name: '', address: 'Nantes' }), ['Nantes']);

// ---- Recherche d'adresse : une à la fois, espacées ; résultat gardé (session et cache local) ; panne non retenue.
const store = {};
globalThis.chrome = { storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
const asked = []; let running = 0; let most = 0; let fail = false;
const fetcher = async (url) => {
  const q = new URL(url).searchParams.get('q'); asked.push({ q, at: Date.now(), url });
  running++; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 15)); running--;
  if (fail) return { ok: false, status: 503 };
  return { ok: true, json: async () => (q.includes('nulle part') ? [] : [{ lat: '47.2190', lon: '-1.5470' }]) };
};
const opts = { fetcher, gap: 60 };
const [a, b, c, none] = await Promise.all([locate('10 rue X,  Nantes', opts), locate('10 RUE X, Nantes', opts), locate('Paris', opts), locate('nulle part', opts)]);
assert.deepEqual(a, { lat: 47.219, lon: -1.547 }); assert.deepEqual(b, a); assert.deepEqual(c, a); assert.equal(none, null);
assert.deepEqual(asked.map((x) => x.q), ['10 rue x, nantes', 'paris', 'nulle part']); // même adresse : une seule demande
assert.equal(most, 1); assert.ok(asked[1].at - asked[0].at >= 55 && asked[2].at - asked[1].at >= 55, 'demandes espacées');
assert.match(asked[0].url, /^https:\/\/nominatim\.openstreetmap\.org\/search\?format=jsonv2&limit=1&accept-language=fr&q=/);
assert.equal(await locate(' ', opts), null); assert.equal(asked.length, 3);
assert.deepEqual(store.mapPlaces, { '10 rue x, nantes': [47.219, -1.547], paris: [47.219, -1.547] }); // l'introuvable n'est pas gardé
forgetPlaces(); // panneau rouvert : le cache local répond, sans demande
assert.deepEqual(await locate('Paris', opts), a); assert.equal(asked.length, 3);
fail = true;
await assert.rejects(locate('Lyon', opts), /indisponible \(503\)/);
fail = false;
assert.deepEqual(await locate('Lyon', opts), a); // la panne n'a rien retenu

// ---- Réglages : carte active par défaut, aussi pour d'anciens réglages ; la clé est un secret.
assert.deepEqual(DEFAULT_SETTINGS.maps, { enabled: true, apiKey: '' });
const { readFileSync } = await import('node:fs');
assert.match(readFileSync(new URL('../../lib/sync.js', import.meta.url), 'utf8'), /SECRET_PATHS = \[[^\]]*'maps\.apiKey'/);

console.log('maps : OK');
