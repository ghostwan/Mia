// Icône d'une conversation dessinée à partir d'une description : menu « ⋯ » (dessin, régénération, annulation, échec) et
// demande dans le chat (outil conversation_icon, carte avec aperçu). Réponse piégée refusée ; tracé piégé venu de la
// synchronisation jamais affiché.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot } = require('../lib');

const D = { rocket: 'M12 3c3 2 4.5 5 4.5 8.5v5h-9v-5C7.5 8 9 5 12 3Z', other: 'M4 20 20 4M12 4h8v8', boat: 'M3 15h18l-3 5H6ZM12 3v12M12 4l6 8h-6' };
const svg = (d, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="${d}"/>${extra}</svg>`;
let answer = svg(D.rocket);
let before = '';
let hold = null;       // réponse retenue : promesse
let drawings = [];     // demandes de dessin reçues
let reviews = [], review = 'OK', holdReview = null; // relectures de l'image
let toolResult = '';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    const { messages, tools } = JSON.parse(body);
    let delta;
    const user = messages.at(-1).content;
    if (Array.isArray(user)) { // relecture : l'image dessinée
      reviews.push(user);
      if (holdReview) await holdReview;
      delta = { content: review };
    } else if (/Tu dessines une icône/.test(JSON.stringify(messages[0]))) {
      drawings.push({ user: messages.at(-1).content, tools: (tools || []).length });
      if (hold) await hold;
      delta = { content: `${before}Voici :\n\`\`\`svg\n${answer}\n\`\`\`` };
    } else if (messages.at(-1).role === 'tool') { toolResult = messages.at(-1).content; delta = { content: 'Voilà.' }; }
    else delta = (tools || []).some((t) => t.function?.name === 'conversation_icon')
      ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'conversation_icon', arguments: JSON.stringify({ description: 'un bateau à voile' }) } }] }
      : { content: 'Outil absent.' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('convicon'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 }, colorScheme: 'light' });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const conv = (id, title, extra) => ({ id, mode: 'global', title, pageKeys: [], messages: [{ role: 'user', text: 'Bonjour' }, { role: 'assistant', text: 'Réponse.' }], updatedAt: Date.now(), ...extra });
  const trap = '<path d="M1 1h2"/><image href="x" onerror="window.__pwned = 1"/><script>window.__pwned = 1</script>';
  await sw.evaluate(([b, list]) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } }, conversations: list,
  }), [base, [conv('a', 'Lancement du produit', { color: 'vert' }), conv('b', 'Recette de crêpes'), conv('x', 'Venue d\'ailleurs', { glyph: 'perso', glyphSvg: trap, glyphText: '<img src=x onerror="window.__pwned=1">' })]]);

  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const stored = async (id) => (await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations)).find((c) => c.id === id);
  const favicon = () => p.getAttribute('link[rel="icon"]', 'href');
  const logoPath = () => p.evaluate(() => document.querySelector('.brand .logo path')?.getAttribute('d') || '');
  const fits = (sel) => p.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return n.scrollWidth <= n.clientWidth && r.left >= 0 && r.right <= innerWidth && [...n.querySelectorAll('button')].filter((b) => b.offsetWidth).every((b) => { const q = b.getBoundingClientRect(); return q.right <= r.right - 4 && q.left >= r.left + 4; }); });
  const open = async (title) => {
    await p.click('#btn-history');
    await p.click(`#history-list .conv:has-text("${title}")`);
    await p.waitForSelector('#btn-conv:not([hidden])');
  };
  const button = (name) => `.icon-studio button:text-is("${name}"):visible`;
  const describe = async () => { await p.click('#btn-conv'); await p.click('#conv-menu .item:has-text("Décrire une icône")'); await p.waitForSelector('#conv-menu .icon-studio'); };

  // ---------- Menu ⋯ ----------
  await open('Lancement du produit');
  await p.click('#btn-conv');
  check('menu : « Décrire une icône… », rien de dessiné', await p.isVisible('#conv-menu .item:has-text("Décrire une icône")') && !(await p.$('#conv-menu .glyph-own .glyph')));
  await p.click('#btn-conv');
  await describe();
  check('sans description : Dessiner désactivé', await p.isDisabled(button('Dessiner')));
  let release; hold = new Promise((r) => { release = r; });
  await p.fill('.icon-studio input', 'une fusée qui décolle');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => /\d s/.test(document.querySelector('.icon-view .icon-time')?.textContent));
  check('attente : ce que fait Mia et le temps écoulé', /Mia dessine l'icône…/.test(await p.innerText('.icon-view')) && !(await p.$(button('Adopter'))));
  await p.screenshot({ path: shot('conv-icon-wait.png') });
  release(); hold = null;
  await p.waitForSelector('.icon-view svg');
  check('relecture : le modèle a reçu l\'image', reviews.length === 1 && /^data:image\/png/.test(reviews[0][1].image_url.url));
  check('aperçu : onglet à 48 et 16 px, trait vert', (await p.$$('.icon-view img')).length === 2 && await p.$eval('.icon-view svg', (n) => n.style.color === 'rgb(30, 142, 62)'));
  check('   description transmise, sans outil', drawings.at(-1).user.includes('une fusée qui décolle') && drawings.at(-1).tools === 0);
  check('   rien d\'enregistré avant l\'adoption', !(await stored('a')).glyph && (await logoPath()) === '');
  check('   rien ne déborde à 380 px', await fits('#conv-menu'));
  await p.screenshot({ path: shot('conv-icon-preview.png') });
  await p.setViewportSize({ width: 470, height: 760 });
  await p.screenshot({ path: shot('conv-icon-preview-470.png') });
  await p.setViewportSize({ width: 380, height: 760 });

  answer = svg(D.other);
  await p.click(button('Régénérer'));
  await p.waitForFunction((d) => document.querySelector('.icon-view svg path')?.getAttribute('d') === d, D.other);
  check('régénérer : une autre version demandée', drawings.at(-1).user.includes(D.rocket));
  await p.click(button('Annuler'));
  check('annuler : icône inchangée', !(await stored('a')).glyph && !(await p.$('#conv-menu')));

  answer = svg(D.rocket);
  await describe();
  await p.fill('.icon-studio input', 'une fusée qui décolle');
  await p.click(button('Dessiner'));
  await p.click(button('Adopter'));
  await p.waitForSelector('.brand .logo svg');
  await p.waitForFunction(() => document.querySelector('link[rel="icon"]').href.startsWith('data:image/png'));
  let a = await stored('a');
  check('adoptée : enregistrée, couleur gardée', a.glyph === 'perso' && a.glyphSvg === `<path d="${D.rocket}"/>` && a.glyphText === 'une fusée qui décolle' && a.color === 'vert');
  check('   en-tête et onglet', (await logoPath()) === D.rocket);

  // Réponse piégée : message clair, icône gardée, nouvel essai possible.
  const kept = await favicon();
  answer = svg(D.other, '<script>window.__pwned = 1</script>');
  await describe();
  check('description reprise', (await p.inputValue('.icon-studio input')) === 'une fusée qui décolle');
  await p.click(button('Dessiner'));
  await p.waitForSelector('.icon-error');
  check('réponse piégée : refusée, message clair', /icône actuelle est gardée/.test(await p.innerText('.icon-error')) && !(await p.$(button('Adopter'))));
  check('   rien ne déborde', await fits('#conv-menu'));
  await p.screenshot({ path: shot('conv-icon-error.png') });
  answer = svg(D.other);
  await p.click(button('Réessayer'));
  await p.waitForSelector('.icon-view svg');
  await p.keyboard.press('Escape');
  check('   icône gardée après Échap', (await stored('a')).glyphSvg.includes(D.rocket) && (await favicon()) === kept && !(await p.$('#conv-menu')));

  // Icônes récentes : même celles qui n'ont pas été adoptées, reprises sans nouveau dessin, après rechargement aussi.
  await p.reload();
  await p.waitForSelector('#model option', { state: 'attached' });
  await open('Recette de crêpes');
  await describe();
  await p.waitForSelector('.icon-recent button');
  const drawnBefore = drawings.length;
  check('récentes : les deux dessins, la dernière en tête', JSON.stringify(await p.$$eval('.icon-recent button', (l) => l.map((b) => b.dataset.svg))) === JSON.stringify([D.other, D.rocket].map((d) => `<path d="${d}"/>`)));
  check('   rien ne déborde', await fits('#conv-menu'));
  await p.click('.icon-recent button:nth-of-type(2)');
  check('   reprise : aperçu, description et couleur', (await p.getAttribute('.icon-view svg path', 'd')) === D.rocket && (await p.inputValue('.icon-studio input')) === 'une fusée qui décolle'
    && (await p.getAttribute('.icon-recent button:nth-of-type(2)', 'aria-pressed')) === 'true' && (await p.getAttribute('.icon-studio .swatch[title="Vert"]', 'aria-checked')) === 'true');
  await p.click(button('Adopter'));
  await p.waitForSelector('.brand .logo svg');
  check('   adoptée dans une autre conversation, sans nouveau dessin', (await stored('b')).glyphSvg.includes(D.rocket) && drawings.length === drawnBefore);
  // Remise en état pour la suite, et liste pleine pour la capture.
  await sw.evaluate(async (d) => {
    const { conversations } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }));
    for (const c of conversations) if (c.id === 'b') { delete c.glyph; delete c.glyphSvg; delete c.glyphText; delete c.color; }
    const colors = [null, 'vert', 'bleu', 'rouge'];
    await chrome.storage.local.set({ conversations, recentIcons: Array.from({ length: 16 }, (_, i) => ({ svg: `<path d="${Object.values(d)[i % 3]}"/><path d="M${i} 1h1"/>`, text: `icône ${i}`, color: colors[i % 4], at: 1 })) });
  }, D);
  await p.reload();
  await p.waitForSelector('#model option', { state: 'attached' });
  await open('Lancement du produit');
  await describe();
  await p.waitForSelector('.icon-recent button:nth-of-type(16)');
  await p.click('.icon-recent button:nth-of-type(2)');
  check('   seize icônes : deux lignes, rien ne déborde', await fits('#conv-menu') && await p.$eval('.icon-recent', (r) => new Set([...r.querySelectorAll('button')].map((b) => b.offsetTop)).size === 2));
  await p.screenshot({ path: shot('conv-icon-recent.png') });
  await p.keyboard.press('Escape');

  // Autre symbole, puis retour à l'icône dessinée sans la redessiner.
  await p.click('#btn-conv');
  check('menu : icône dessinée cochée', (await p.getAttribute('#conv-menu .glyph-own .glyph', 'aria-checked')) === 'true' && await fits('#conv-menu'));
  await p.screenshot({ path: shot('conv-icon-menu.png') });
  await p.click('#conv-menu .glyph[title="Cœur"]');
  await p.waitForFunction((h) => document.querySelector('link[rel="icon"]').href !== h, kept);
  const count = drawings.length;
  await p.click('#btn-conv');
  await p.click('#conv-menu .glyph-own .glyph');
  await p.waitForFunction((h) => document.querySelector('link[rel="icon"]').href === h, kept);
  check('cœur, puis icône dessinée reprise sans nouveau dessin', (await stored('a')).glyph === 'perso' && drawings.length === count);

  await p.reload();
  await p.waitForSelector('#model option', { state: 'attached' });
  await p.click('#btn-history');
  await p.waitForSelector('#history-list .conv');
  const ico = (title) => p.$eval(`#history-list .conv:has-text("${title}") .conv-ico`, (n) => ({ d: n.querySelector('path').getAttribute('d'), color: n.style.color, html: n.innerHTML }));
  check('historique après rechargement', (await ico('Lancement du produit')).d === D.rocket && (await ico('Lancement du produit')).color === 'rgb(30, 142, 62)');
  const x = await ico('Venue d\'ailleurs');
  check('tracé piégé de la synchronisation : icône ordinaire', !/image|script|M1 1h2/.test(x.html) && x.color === '');
  await p.screenshot({ path: shot('conv-icon-history.png') });
  await p.click('#history-list .conv:has-text("Venue d\'ailleurs")');
  await p.waitForSelector('#btn-conv:not([hidden])');
  await p.click('#btn-conv');
  check('   étoile, rien d\'exécuté', (await p.$eval('.brand .logo', (n) => n.textContent)) === '✦' && !(await p.$('#conv-menu .glyph-own .glyph')) && !(await p.evaluate(() => window.__pwned)));
  await p.click('#btn-conv');

  // Forme pleine sur fond noir, corrigée après relecture de l'image.
  await open('Lancement du produit');
  answer = svg(D.other); before = 'fond : noir\n';
  review = `<svg viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="${D.boat}"/></svg>`;
  let see; holdReview = new Promise((r) => { see = r; });
  await describe();
  await p.fill('.icon-studio input', 'un bateau plein, blanc, sur fond noir');
  await p.click(button('Dessiner'));
  await p.waitForSelector('.icon-view:has-text("Mia vérifie le dessin")');
  check('vérification : premier dessin visible, déjà adoptable', !!(await p.$('.icon-view img')) && !!(await p.$(button('Adopter'))));
  await p.screenshot({ path: shot('conv-icon-check.png') });
  see(); holdReview = null;
  await p.waitForSelector('.icon-view svg');
  check('   dessin corrigé, plein ; couleur déjà choisie gardée', await p.$eval('.icon-view svg path', (n, d) => n.getAttribute('d') === d && getComputedStyle(n).fill !== 'none', D.boat) && (await p.getAttribute('.icon-studio .swatch[title="Vert"]', 'aria-checked')) === 'true');
  await p.click('.icon-studio .swatch[title="Noir"]');
  check('   rien ne déborde', await fits('#conv-menu'));
  await p.screenshot({ path: shot('conv-icon-solid.png') });
  await p.click(button('Adopter'));
  await p.waitForFunction((h) => document.querySelector('link[rel="icon"]').href !== h, kept);
  const px = await p.evaluate(async () => { const img = new Image(); img.src = document.querySelector('link[rel="icon"]').href; await img.decode(); const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return { bg: [...g.getImageData(3, 24, 1, 1).data], ink: [...g.getImageData(24, 33, 1, 1).data] }; });
  check('   onglet : blanc sur noir', (await stored('a')).color === 'noir' && px.bg.slice(0, 3).every((v) => v < 60) && px.ink.slice(0, 3).every((v) => v > 230));
  review = 'OK';

  // ---------- Demande dans le chat ----------
  await open('Recette de crêpes');
  answer = svg(D.boat);
  await p.fill('#input', 'Donne à cette conversation une icône de bateau à voile');
  await p.keyboard.press('Enter');
  await p.waitForSelector(`.confirm ${button('Adopter')}`);
  check('chat : carte avec aperçu', (await p.inputValue('.confirm .icon-studio input')) === 'un bateau à voile' && (await p.$$('.confirm .icon-view img')).length === 2 && await fits('.confirm'));
  check('   rien d\'enregistré avant l\'adoption', !(await stored('b')).glyph);
  await p.waitForSelector('.confirm .icon-view svg');
  check('   sans couleur choisie : celle de la description', (await p.getAttribute('.confirm .swatch[title="Noir"]', 'aria-checked')) === 'true');
  await p.screenshot({ path: shot('conv-icon-chat.png') });
  await p.setViewportSize({ width: 470, height: 760 });
  await p.screenshot({ path: shot('conv-icon-chat-470.png') });
  await p.click(`.confirm ${button('Adopter')}`);
  await p.waitForSelector('.msg.assistant:has-text("Voilà.")');
  await p.waitForFunction((d) => document.querySelector('.brand .logo path')?.getAttribute('d') === d, D.boat);
  await p.waitForFunction(() => !document.querySelector('.msg.live'));
  const b = await stored('b');
  check('   adoptée et gardée après la réponse', b.glyph === 'perso' && b.glyphSvg.includes(D.boat) && b.glyphText === 'un bateau à voile' && /^Icône adoptée/.test(toolResult));
  await p.fill('#input', 'Une autre');
  await p.keyboard.press('Enter');
  await p.click(`.confirm ${button('Annuler')}`);
  await p.waitForFunction(() => !document.querySelector('.msg.live'));
  check('   annulée : icône gardée', /Annulé/.test(toolResult) && (await stored('b')).glyphSvg.includes(D.boat));

  check('aucune erreur de page', !errors.length || (console.log(errors), false));
  await ctx.close(); server.close();
})();
