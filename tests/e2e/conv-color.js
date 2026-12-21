// Couleur d'une conversation (menu « ⋯ ») : accent de la page et icône de l'onglet teintée, pour distinguer les
// onglets Mia. Une conversation à l'ancien format (sans champ `color`) garde le violet de Mia.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot } = require('../lib');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(req.url === '/v1/models' ? { data: [{ id: 'mock-1' }] } : {}));
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('convcolor'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 }, colorScheme: 'light' });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const conv = (id, title) => ({ id, mode: 'global', title, pageKeys: [], messages: [{ role: 'user', text: 'Bonjour' }, { role: 'assistant', text: 'Réponse.' }], updatedAt: Date.now() });
  await sw.evaluate(([b, list]) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } },
    conversations: list,
  }), [base, [conv('a', 'Budget du trimestre'), conv('b', 'Recette de crêpes')]]);

  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const stored = () => sw.evaluate(async () => (await chrome.storage.local.get('conversations')).conversations);
  const accent = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const favicon = () => p.getAttribute('link[rel="icon"]', 'href');
  const open = async (title) => {
    await p.click('#btn-history');
    await p.click(`#history-list .conv:has-text("${title}")`);
    await p.waitForSelector('#btn-conv:not([hidden])');
  };

  await open('Budget du trimestre');
  check('ancien format : violet de Mia', (await accent()) === '#6d3df5' && (await favicon()).endsWith('icon48.png'));

  await p.click('#btn-conv');
  check('menu ⋯ : 8 pastilles, violet coché', (await p.$$('#conv-menu .swatch')).length === 8
    && (await p.getAttribute('#conv-menu .swatch[aria-checked="true"]', 'title')).startsWith('Violet'));
  const fits = await p.$eval('#conv-menu .swatches', (r) => r.scrollWidth <= r.clientWidth && [...r.children].every((c) => c.getBoundingClientRect().top === r.children[1].getBoundingClientRect().top || c.tagName === 'svg'));
  check('   pastilles sur une ligne à 380 px', fits);
  await p.screenshot({ path: shot('conv-color-menu.png') });
  await p.click('#conv-menu .swatch[title="Vert"]');
  await p.waitForSelector('#conv-menu', { state: 'detached' });
  await p.waitForFunction(() => document.querySelector('link[rel="icon"]').href.startsWith('data:image/png'));
  check('vert : enregistré', (await stored()).find((c) => c.id === 'a').color === 'vert');
  check('   accent de la page', (await accent()) === '#1e8e3e');
  check('   icône de l\'onglet teintée', (await favicon()).startsWith('data:image/png'));
  const px = await p.evaluate(async () => {
    const img = new Image(); img.src = document.querySelector('link[rel="icon"]').href; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const [r, gg, b] = g.getImageData(8, 24, 1, 1).data; return { r, g: gg, b };
  });
  check('   fond de l\'icône vert', px.g > px.r && px.g > px.b);

  // Une autre conversation garde sa couleur (aucune) ; revenir rend la sienne.
  await open('Recette de crêpes');
  check('autre conversation : violet', (await accent()) === '#6d3df5' && (await favicon()).endsWith('icon48.png'));
  await open('Budget du trimestre');
  await p.waitForFunction(() => document.querySelector('link[rel="icon"]').href.startsWith('data:'));
  check('   retour : vert', (await accent()) === '#1e8e3e');

  // Rechargement : la couleur suit la conversation.
  await p.reload();
  await p.waitForSelector('#model option', { state: 'attached' });
  await open('Budget du trimestre');
  check('après rechargement : vert', (await accent()) === '#1e8e3e');

  await p.setViewportSize({ width: 470, height: 760 });
  await p.click('#btn-conv');
  check('   pastille verte cochée', (await p.getAttribute('#conv-menu .swatch[aria-checked="true"]', 'title')) === 'Vert');
  await p.screenshot({ path: shot('conv-color-menu-470.png') });
  await p.click('#conv-menu .swatch[title^="Violet"]');
  await p.waitForFunction(() => document.querySelector('link[rel="icon"]').getAttribute('href').endsWith('icon48.png'));
  check('violet : couleur retirée', (await stored()).find((c) => c.id === 'a').color === null && (await accent()) === '#6d3df5');

  check('aucune erreur de page', !errors.length || (console.log(errors), false));
  await ctx.close(); server.close();
})();
