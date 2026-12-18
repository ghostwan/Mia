// Pleine page : largeur du chat réglable (étroite, normale, large, toute la fenêtre) ; le panneau n'est pas concerné.
// Languette à gauche de la saisie pour remonter celle-ci. Raccourci ⌘⇧C / Ctrl+Shift+C : copie l'adresse de l'onglet actif.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('fpwidth'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1400, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];

  // Réglages à l'ancien format (sans fullPageWidth) : largeur normale.
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: false, services: false } } }));
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('.empty h2');
  const footer = () => p.$eval('footer', (f) => Math.round(f.getBoundingClientRect().width));
  check('ancien format → normale (840 px) :', (await footer()) === 840);

  const o = await ctx.newPage();
  await o.goto(`chrome-extension://${ID}/options/options.html`);
  await o.waitForSelector('#fullpage-width', { state: 'attached' });
  check('réglage sur « normale » :', (await o.$eval('#fullpage-width', (s) => s.value)) === 'normal');
  const pick = (v) => o.evaluate((x) => { const s = document.getElementById('fullpage-width'); s.value = x; s.dispatchEvent(new Event('change')); }, v);
  for (const [v, want] of [['narrow', 660], ['wide', 1080], ['full', 1380]]) {
    await pick(v);
    await p.waitForFunction((w) => Math.round(document.querySelector('footer').getBoundingClientRect().width) === w, want, { timeout: 4000 }).catch(() => {});
    check(`${v} → zone de saisie ${want} px :`, (await footer()) === want);
  }
  await p.screenshot({ path: shot('fullpage-width-full.png') });
  // Espace sous la zone de saisie : 10 px par défaut, réglé avec la languette.
  const gap = () => p.evaluate(() => Math.round(innerHeight - document.querySelector('footer').getBoundingClientRect().bottom));
  check('espace sous la saisie par défaut 10 px :', (await gap()) === 10);
  // Languette à gauche de la saisie : glisser de 70 px vers le haut remonte la saisie de 70 px, gardé dans les réglages.
  await p.hover('footer textarea');
  check('languette invisible hors survol :', await p.$eval('#lift', (l) => getComputedStyle(l).opacity === '0'));
  await p.hover('#lift'); await p.waitForTimeout(300);
  check('languette visible au survol :', await p.$eval('#lift', (l) => getComputedStyle(l).opacity === '1'));
  const box = await p.$eval('#lift', (l) => { const r = l.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; });
  check('languette visible en pleine page :', box.w > 0);
  await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x, box.y - 40); await p.mouse.move(box.x, box.y - 70); await p.mouse.up();
  await p.waitForTimeout(300);
  check('glisser de 70 px → 80 px sous la saisie :', (await gap()) === 80);
  check('position enregistrée :', (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.fullPageBottom)) === 80);
  await p.screenshot({ path: shot('fullpage-bottom-80.png') });
  await p.dblclick('#lift'); await p.waitForTimeout(300);
  check('double-clic → position par défaut :', (await gap()) === 10);
  // Le panneau latéral (simulé par une page compagne) garde sa largeur à 380 px.
  const side = await ctx.newPage(); await side.setViewportSize({ width: 380, height: 800 });
  await side.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=1`);
  await side.waitForSelector('footer');
  check('panneau à 380 px non concerné :', await side.$eval('footer', (f) => Math.round(f.getBoundingClientRect().width) === 360 && Math.round(innerHeight - f.getBoundingClientRect().bottom) === 10 && getComputedStyle(document.getElementById('lift')).display === 'none'));

  // Copier l'adresse : le raccourci est déclaré et copie l'URL de l'onglet actif.
  const cmds = await sw.evaluate(() => chrome.commands.getAll());
  check('commande copy-url déclarée :', cmds.some((c) => c.name === 'copy-url'));
  // Le clavier n'atteint pas les commandes en headless : on appelle la fonction du raccourci sur un onglet web.
  await ctx.route('https://example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>x</title>page' }));
  const web = await ctx.newPage(); await web.goto('https://example.com/a?b=1'); await web.bringToFront();
  const ok = await sw.evaluate(() => copyTabUrl());
  const toast = await web.waitForSelector('#mia-copied', { timeout: 2000 }).then(() => true, () => false);
  check('bulle « Lien copié » :', toast);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await o.bringToFront();
  const clip = await o.evaluate(() => navigator.clipboard.readText()).catch((e) => String(e));
  check(`copie de l'adresse (ok=${ok}, ${clip}) :`, ok && clip === 'https://example.com/a?b=1');
  // Page non injectable (page de Mia, pages internes) : copie par le document offscreen.
  await o.bringToFront();
  const ok2 = await sw.evaluate(() => copyTabUrl());
  const clip2 = await o.evaluate(() => navigator.clipboard.readText()).catch((e) => String(e));
  check(`copie par le document offscreen (${clip2}) :`, ok2 && clip2.endsWith('/options/options.html'));

  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
