// Couleur et symbole de l'icône d'une conversation (menu « ⋯ ») : onglet, logo et historique, sans toucher à la couleur
// du chat, commune à toutes les conversations (Réglages → Personnalisation, `chatColor`). À l'ancien format (sans `color` ni `glyph`) : violet et étoile de Mia.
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
  const stored = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations);
  const accent = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const logoColor = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--icon').trim());
  const favicon = () => p.getAttribute('link[rel="icon"]', 'href');
  const open = async (title) => {
    await p.click('#btn-history');
    await p.click(`#history-list .conv:has-text("${title}")`);
    await p.waitForSelector('#btn-conv:not([hidden])');
  };

  await open('Budget du trimestre');
  check('ancien format : violet de Mia', (await accent()) === '#6d3df5' && (await favicon()).endsWith('icon48.png'));

  await p.click('#btn-conv');
  check('menu ⋯ : 9 pastilles, violet coché', (await p.$$('#conv-menu .swatch')).length === 9
    && (await p.getAttribute('#conv-menu .swatch[aria-checked="true"]', 'title')).startsWith('Violet'));
  const fits = await p.$eval('#conv-menu .swatches', (r) => r.scrollWidth <= r.clientWidth && [...r.children].every((c) => c.getBoundingClientRect().top === r.children[1].getBoundingClientRect().top || c.tagName === 'svg'));
  check('   pastilles sur une ligne à 380 px', fits);
  await p.screenshot({ path: shot('conv-color-menu.png') });
  await p.click('#conv-menu .swatch[title="Vert"]');
  await p.waitForSelector('#conv-menu', { state: 'detached' });
  await p.waitForFunction(() => document.querySelector('link[rel="icon"]').href.startsWith('data:image/png'));
  check('vert : enregistré', (await stored()).find((c) => c.id === 'a').color === 'vert');
  check('   logo vert, couleur du chat inchangée', (await logoColor()) === '#1e8e3e' && (await accent()) === '#6d3df5');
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
  check('   retour : vert', (await logoColor()) === '#1e8e3e');

  // Rechargement : la couleur suit la conversation.
  await p.reload();
  await p.waitForSelector('#model option', { state: 'attached' });
  await open('Budget du trimestre');
  check('après rechargement : vert', (await logoColor()) === '#1e8e3e');

  await p.setViewportSize({ width: 470, height: 760 });
  await p.click('#btn-conv');
  check('   pastille verte cochée', (await p.getAttribute('#conv-menu .swatch[aria-checked="true"]', 'title')) === 'Vert');
  await p.screenshot({ path: shot('conv-color-menu-470.png') });
  await p.click('#conv-menu .swatch[title^="Violet"]');
  await p.waitForFunction(() => document.querySelector('link[rel="icon"]').getAttribute('href').endsWith('icon48.png'));
  check('violet : couleur retirée', (await stored()).find((c) => c.id === 'a').color === null && (await accent()) === '#6d3df5');

  // Symbole : à la place de l'étoile, dans l'onglet, l'en-tête et l'historique ; indépendant de la couleur.
  const logo = () => p.$eval('.brand .logo', (n) => (n.querySelector('svg') ? 'svg' : n.textContent));
  // Part de blanc dans l'icône d'onglet, et opacité du coin : le symbole est bien dessiné sur le fond arrondi.
  const iconStats = () => p.evaluate(async () => {
    const img = new Image(); img.src = document.querySelector('link[rel="icon"]').href; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, 48, 48).data; let white = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240 && d[i + 3] > 240) white++;
    const at = (x, y) => [...d.slice((y * 48 + x) * 4, (y * 48 + x) * 4 + 4)];
    return { white: white / 2304, corner: at(0, 0)[3], bg: at(3, 24) };
  });
  const convA = async () => (await stored()).find((c) => c.id === 'a');
  const pick = async (sel) => {
    await p.click('#btn-conv');
    const already = await p.getAttribute(`#conv-menu ${sel}`, 'aria-checked') === 'true';
    const href = await favicon();
    await p.click(`#conv-menu ${sel}`);
    if (!already) await p.waitForFunction((h) => document.querySelector('link[rel="icon"]').getAttribute('href') !== h, href);
  };
  check('symbole : étoile par défaut', (await logo()) === '✦');
  await p.setViewportSize({ width: 380, height: 760 });
  await p.click('#btn-conv');
  check('   16 symboles, étoile cochée', (await p.$$('#conv-menu .glyph')).length === 16
    && (await p.getAttribute('#conv-menu .glyph[aria-checked="true"]', 'title')).startsWith('Étoile'));
  const names = await p.$$eval('#conv-menu .glyph', (l) => l.map((b) => b.title));
  check('   deux lignes, rien ne déborde', await p.$eval('#conv-menu .glyphs', (r) => r.scrollWidth <= r.clientWidth && new Set([...r.children].map((c) => c.offsetTop)).size === 2));
  await p.click('#btn-conv');

  await pick('.glyph[title="Cœur"]');
  let st = await convA();
  check('cœur : enregistré, sans toucher à la couleur', st.glyph === 'coeur' && st.color === null && (await accent()) === '#6d3df5');
  let ic = await iconStats();
  check('   dessiné dans l\'onglet, fond violet', ic.white > 0.1 && ic.white < 0.6 && ic.corner < 128 && ic.bg[2] > 200 && ic.bg[1] < 120);
  check('   logo de l\'en-tête', (await logo()) === 'svg');
  await pick('.swatch[title="Vert"]');
  ic = await iconStats(); st = await convA();
  check('cœur vert : les deux se combinent', st.glyph === 'coeur' && st.color === 'vert' && ic.white > 0.1 && ic.bg[1] > ic.bg[0] && ic.bg[1] > ic.bg[2]);
  await open('Recette de crêpes');
  check('   autre conversation : étoile', (await logo()) === '✦' && (await favicon()).endsWith('icon48.png'));

  await p.reload();
  await p.waitForSelector('#model option', { state: 'attached' });
  await p.click('#btn-history');
  await p.waitForSelector('#history-list .conv');
  check('historique après rechargement : cœur vert', await p.$eval('#history-list .conv:has-text("Budget du trimestre") .conv-ico',
    (n) => n.style.color === 'rgb(30, 142, 62)' && n.querySelector('path').getAttribute('d').startsWith('M12 20S3.5')));
  await p.screenshot({ path: shot('conv-glyph-history.png') });
  await p.click('#history-list .conv:has-text("Budget du trimestre")');
  await p.waitForSelector('.brand .logo svg');
  await p.click('#btn-conv');
  await p.screenshot({ path: shot('conv-glyph-menu.png') });
  await p.click('#btn-conv');

  // Chaque symbole donne une icône distincte et visible.
  const icons = [];
  for (const name of names.slice(1)) {
    await pick(`.glyph[title="${name}"]`);
    icons.push({ href: await favicon(), ...(await iconStats()) });
  }
  check('15 icônes distinctes et lisibles', new Set(icons.map((i) => i.href)).size === 15 && icons.every((i) => i.white > 0.04));

  // Symbole inconnu (version plus récente sur un autre ordinateur) : étoile, sans erreur.
  await sw.evaluate(async () => {
    const { conversations } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }));
    await chrome.storage.local.set({ conversations: conversations.map((c) => (c.id === 'b' ? { ...c, glyph: 'inconnu' } : c)) });
  });
  await open('Recette de crêpes');
  check('symbole inconnu : étoile', (await logo()) === '✦' && (await favicon()).endsWith('icon48.png'));
  await open('Budget du trimestre');
  await p.waitForSelector('.brand .logo svg');
  await pick('.glyph[title^="Étoile"]');
  check('étoile : symbole retiré', (await convA()).glyph === null && (await logo()) === '✦');

  // Planche des icônes d'onglet à 48 et 16 px, à relire à l'œil.
  const sheet = await ctx.newPage();
  await sheet.setViewportSize({ width: 960, height: 150 });
  await sheet.setContent(`<body style="margin:12px;background:#dee1e6">${[48, 16].map((s) => `<p>${icons.map((i) => `<img src="${i.href}" width="${s}" height="${s}" style="margin:3px">`).join(' ')}</p>`).join('')}</body>`);
  await sheet.screenshot({ path: shot('conv-glyph-sheet.png') });

  // Réglages → Personnalisation : la couleur du chat, pour toutes les conversations, sans toucher aux icônes.
  await pick('.swatch[title="Vert"]');
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
  await o.setViewportSize({ width: 470, height: 760 });
  await o.goto(`chrome-extension://${ID}/options/options.html#perso`);
  await o.click('.toptabs button[data-tab="perso"]');
  await o.waitForSelector('#chat-color button');
  check('réglages d\'avant : violet coché', (await o.$$('#chat-color button')).length === 8 && (await o.getAttribute('#chat-color [aria-checked="true"]', 'title')).startsWith('Violet'));
  await o.click('#chat-color button[title="Bleu"]');
  await p.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#1a73e8');
  check('chat bleu aussitôt, icône toujours verte', (await logoColor()) === '#1e8e3e' && (await favicon()).startsWith('data:'));
  await open('Recette de crêpes');
  check('   autre conversation : chat bleu, icône violette', (await accent()) === '#1a73e8' && (await favicon()).endsWith('icon48.png'));
  await open('Budget du trimestre');
  await p.reload();
  await p.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#1a73e8');
  check('   gardé après rechargement', (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.chatColor)) === 'bleu');
  await open('Budget du trimestre');
  await p.screenshot({ path: shot('chat-color-bleu.png') });
  await o.locator('#chat-color').scrollIntoViewIfNeeded();
  await o.screenshot({ path: shot('chat-color-settings.png') });
  await o.click('#chat-color button[title^="Violet"]');
  await p.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#6d3df5');
  check('   retour au violet', (await logoColor()) === '#1e8e3e');

  check('aucune erreur de page', !errors.length || (console.log(errors), false));
  await ctx.close(); server.close();
})();
