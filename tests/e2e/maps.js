// Carte des lieux dans une réponse : fond OpenStreetMap sans clé (tuiles, repères, adresses situées une à une, zoom,
// déplacement, choix d'un lieu), carte intégrée Google Maps avec une clé ; réglages, consignes au modèle, 380 et 470 px.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

const fence = (kind, body) => `\`\`\`${kind}\n${typeof body === 'string' ? body : JSON.stringify(body)}\n\`\`\``;
const CARTE = { titre: 'Musées à voir à Nantes ce week-end', lieux: [
  { nom: 'Musée d’arts de Nantes', adresse: '10 rue Georges-Clemenceau, 44000 Nantes', note: 'fermé le mardi, nocturne le jeudi jusqu’à 21 h', url: 'https://exemple.com/musee' },
  { nom: 'Île de Nantes', lat: 47.205, lon: -1.555 },
  { nom: 'Lieu qui n’existe pas', adresse: 'nulle part' },
  { nom: 'Château des ducs de Bretagne', lat: 47.2162, lon: -1.5494, note: 'cour en accès libre' }] };
// PNG 1 × 1 gris, en guise de tuile.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mO8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');

let base, turns = [], system = '';
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); return res.end(); }
    system = JSON.parse(raw).messages[0].content;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: turns.shift() ?? 'Entendu.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('maps'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const tilesAsked = []; const searched = []; const embeds = [];
  await ctx.route('https://tile.openstreetmap.org/**', (r) => { tilesAsked.push(new URL(r.request().url()).pathname); r.fulfill({ contentType: 'image/png', body: PNG }); });
  await ctx.route('https://nominatim.openstreetmap.org/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q'); searched.push(q);
    r.fulfill({ json: q.includes('nulle part') ? [] : [{ lat: '47.2194', lon: '-1.5473' }] });
  });
  await ctx.route('https://www.google.com/maps/embed/**', (r) => { embeds.push(r.request().url()); r.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#cfe3d0">Google Maps</body>' }); });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    // Réglages d'avant la carte : aucun de ses champs.
    await sw.evaluate((s) => chrome.storage.local.set({ settings: s, panelMode: 'global' }), { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } });
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 900 });
    const open = async () => { await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' }); };
    await open();
    const replies = () => p.locator('.msg.assistant:not(.live) .actions').count();
    const ask = async (text, ...then) => { const n = await replies(); turns = then; await p.fill('#input', text); await p.press('#input', 'Enter'); await p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n + 1); };
    const last = '.msg.assistant:last-of-type';
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.widget, .widget *:not(.w-map-tiles img)')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) && document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const pins = () => p.$$eval(`${last} .w-map-pin:not([hidden])`, (l) => l.map((b) => { const r = b.getBoundingClientRect(); const m = b.closest('.w-map').getBoundingClientRect(); return { n: b.textContent, x: Math.round(r.left + r.width / 2 - m.left), y: Math.round(r.bottom - m.top), w: Math.round(m.width), h: Math.round(m.height) }; }));
    const put = (patch) => p.evaluate(async (s) => { const { saveSettings } = await import('/lib/storage.js'); await saveSettings(s); }, patch);

    // ---- Sans clé : OpenStreetMap. Les lieux sans coordonnées sont cherchés ; l'introuvable reste dans la liste.
    await ask('Quels musées voir à Nantes ?', `Voici de quoi occuper le week-end.\n\n${fence('carte', CARTE)}`);
    verify('consignes par défaut : bloc carte :', system.includes('```carte'));
    await p.waitForFunction((s) => document.querySelectorAll(`${s} .w-map-pin:not([hidden])`).length === 3 && document.querySelector(`${s} .w-map-note`).hidden, last);
    same('adresses cherchées : celles sans coordonnées, une fois', searched, ['10 rue georges-clemenceau, 44000 nantes', 'lieu qui n’existe pas, nulle part', 'nulle part']);
    same('titre et nombre de lieux', await p.locator(`${last} .w-head`).innerText().then((t) => t.replace(/\s+/g, ' ')), 'Musées à voir à Nantes ce week-end 4 lieux');
    let at = await pins();
    same('repères numérotés comme la liste', at.map((x) => x.n), ['1', '2', '4']);
    verify('tous les repères dans le cadre :', at.every((x) => x.x >= 20 && x.x <= x.w - 20 && x.y >= 20 && x.y <= x.h), at);
    verify('tuiles demandées à OpenStreetMap :', tilesAsked.length >= 2 && tilesAsked.every((t) => /^\/\d+\/\d+\/\d+\.png$/.test(t)), tilesAsked);
    verify('tuiles affichées sur tout le cadre :', await p.$eval(`${last} .w-map`, (m) => { const f = m.getBoundingClientRect(); const t = [...m.querySelectorAll('.w-map-tiles img')].map((i) => i.getBoundingClientRect()); return Math.min(...t.map((r) => r.left)) <= f.left && Math.max(...t.map((r) => r.right)) >= f.right && Math.min(...t.map((r) => r.top)) <= f.top && Math.max(...t.map((r) => r.bottom)) >= f.bottom; }));
    same('lieu non situé : signalé dans la liste', await p.$$eval(`${last} .w-places li`, (l) => l.map((li) => li.classList.contains('lost'))), [false, false, true, false]);
    same('liens : page du lieu et Google Maps', await p.$$eval(`${last} .w-places li:first-child a`, (l) => l.map((a) => a.href)), ['https://exemple.com/musee', 'https://www.google.com/maps/search/?api=1&query=Mus%C3%A9e+d%E2%80%99arts+de+Nantes%2C+10+rue+Georges-Clemenceau%2C+44000+Nantes']);
    verify('mention OpenStreetMap :', await p.locator(`${last} .w-map-credit`).innerText() === '© OpenStreetMap');
    verify('380 px : rien ne déborde :', await inside());
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('maps-osm-380.png') });

    // ---- Choisir un lieu : la carte s'y centre ; zoom ; déplacement à la souris ; « voir tous les lieux » recadre.
    const before = tilesAsked.length;
    await p.locator(`${last} .w-place`).nth(3).click();
    await p.waitForFunction((s) => document.querySelector(`${s} .w-map-pin.on`)?.textContent === '4', last);
    at = await pins();
    const four = at.find((x) => x.n === '4') || { x: 0, y: 0, w: 1, h: 1 };
    verify('lieu choisi : au centre :', Math.abs(four.x - four.w / 2) <= 2 && Math.abs(four.y - four.h / 2) <= 2, four);
    same('lieu choisi : marqué dans la liste', await p.$$eval(`${last} .w-place`, (l) => l.map((b) => b.getAttribute('aria-pressed'))), ['false', 'false', 'false', 'true']);
    verify('zoom de quartier : nouvelles tuiles :', tilesAsked.length > before && tilesAsked.at(-1).startsWith('/15/'), tilesAsked.at(-1));
    await p.locator(`${last} .w-map-tools button`).nth(0).click();
    await waitFor(p, (s) => document.querySelector(`${s} .w-map-tiles img`)?.src.includes('/16/'), last);
    const box = await p.locator(`${last} .w-map`).boundingBox();
    await p.mouse.move(box.x + 60, box.y + 150); await p.mouse.down(); await p.mouse.move(box.x + 110, box.y + 120, { steps: 4 }); await p.mouse.up();
    at = await pins();
    const dragged = at.find((x) => x.n === '4') || { x: 0, y: 0, w: 1, h: 1 };
    verify('déplacement à la souris : la carte suit :', Math.abs(dragged.x - (dragged.w / 2 + 50)) <= 2 && Math.abs(dragged.y - (dragged.h / 2 - 30)) <= 2, dragged);
    // Le fil redessiné garde la carte où elle a été laissée, sans rechercher les adresses.
    await ask('Merci', 'Avec plaisir.');
    const first = '.msg.assistant:has(.widget-map)';
    await p.waitForFunction((s) => document.querySelector(`${s} .w-map-pin.on`)?.textContent === '4' && document.querySelector(`${s} .w-map-tiles img`)?.src.includes('/16/'), first);
    same('fil redessiné : aucune adresse recherchée', searched.length, 3);
    await p.locator(`${first} .w-map-tools button`).nth(2).click();
    await p.waitForFunction((s) => document.querySelectorAll(`${s} .w-map-pin:not([hidden])`).length === 3 && !document.querySelector(`${s} .w-map-pin.on`), first);
    verify('voir tous les lieux : recadré :', await p.$$eval(`${first} .w-map-pin:not([hidden])`, (l) => l.every((b) => { const r = b.getBoundingClientRect(); const m = b.closest('.w-map').getBoundingClientRect(); return r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom; })));
    await p.setViewportSize({ width: 470, height: 900 });
    await p.waitForFunction((s) => document.querySelector(`${s} .w-map`).getBoundingClientRect().width > 400, first);
    verify('470 px : rien ne déborde :', await inside());
    await p.$eval(first, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('maps-osm-470.png') });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: shot('maps-sombre.png') }); await p.emulateMedia({ colorScheme: 'light' });
    await p.setViewportSize({ width: 380, height: 900 });

    // ---- Recherche d'adresse en panne : la carte reste, le lieu est signalé.
    await ctx.unroute('https://nominatim.openstreetmap.org/**');
    await ctx.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ status: 503, body: 'non' }));
    await ask('Et une librairie ?', `En voici une.\n\n${fence('carte', { lieux: [{ nom: 'Librairie du passage', adresse: '3 passage Y, Nantes' }] })}`);
    await p.waitForFunction((s) => !document.querySelector(`${s} .w-map-note`).hidden && document.querySelector(`${s} .w-places li.lost`), last);
    same('panne : dit sur la carte', await p.locator(`${last} .w-map-note`).innerText(), 'Lieux non situés : la recherche d’adresse n’a rien donné.');
    same('un seul lieu : son nom en titre', await p.locator(`${last} .w-head`).innerText().then((t) => t.trim()), 'Librairie du passage');

    // ---- Clé Google Maps : carte intégrée de Google, le lieu choisi dans la liste ; aucune demande à OpenStreetMap.
    await put({ maps: { apiKey: 'CLE-TEST' } });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).maps.apiKey === 'CLE-TEST'; });
    const osm = tilesAsked.length;
    await ask('Encore merci', 'De rien.');
    await p.waitForSelector(`${first} iframe.w-map-frame`);
    await waitFor(p, (s) => document.querySelector(`${s} iframe.w-map-frame`).src.includes('q=Mus%C3%A9e'), first);
    same('carte Google : premier lieu, avec la clé', await p.$eval(`${first} iframe.w-map-frame`, (f) => f.src), 'https://www.google.com/maps/embed/v1/place?key=CLE-TEST&q=Mus%C3%A9e+d%E2%80%99arts+de+Nantes%2C+10+rue+Georges-Clemenceau%2C+44000+Nantes&language=fr');
    await p.locator(`${first} .w-place`).nth(1).click();
    same('carte Google : lieu choisi par ses coordonnées', await p.$eval(`${first} iframe.w-map-frame`, (f) => new URL(f.src).searchParams.get('q')), '47.205000,-1.555000');
    await waitFor(p, () => true); // laisse partir les demandes
    verify('carte Google chargée :', embeds.length >= 2, embeds);
    same('avec la clé : rien demandé à OpenStreetMap', [tilesAsked.length - osm, await p.locator(`${first} .w-map-tiles`).count()], [0, 0]);
    verify('carte Google, 380 px : rien ne déborde :', await inside());
    await p.$eval(first, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('maps-google-380.png') });

    // ---- Décochée : le modèle n'est plus invité à écrire de carte.
    await put({ maps: { enabled: false } });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).maps.enabled === false; });
    await ask('Où est Lyon ?', 'Dans le Rhône.');
    verify('décochée : plus de consigne :', !system.includes('```carte'));

    // ---- Réglages : case cochée par défaut, clé masquée et rangée avec la carte ; depuis le chat aussi.
    await put({ maps: { enabled: true, apiKey: '' } });
    const o = await ctx.newPage();
    await o.goto(`chrome-extension://${id}/options/options.html#perso/maps-on`);
    await o.waitForSelector('#maps-on:checked');
    same('réglages : clé visible, masquée, vide', await o.$eval('#maps-key', (i) => [i.type, i.value, i.closest('#maps-detail').hidden]), ['password', '', false]);
    await o.fill('#maps-key', ' CLE-2 '); await o.locator('#maps-key').blur();
    await waitFor(o, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).maps.apiKey === 'CLE-2'; });
    await o.locator('#maps-on').uncheck();
    await waitFor(o, async () => { const { getSettings } = await import('/lib/storage.js'); const s = await getSettings(); return s.maps.enabled === false && s.maps.apiKey === 'CLE-2'; });
    verify('décochée : clé repliée :', await o.$eval('#maps-detail', (d) => d.hidden));
    verify('aide derrière l’icône d’information :', await o.$eval('#maps-on', (i) => !!i.closest('label').querySelector('.info, [class*="info"]')));
    await o.setViewportSize({ width: 900, height: 700 }); await o.locator('#maps-on').check(); await o.$eval('#maps-on', (i) => i.scrollIntoView({ block: 'center' })); await o.screenshot({ path: shot('maps-reglages.png') });
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})();
