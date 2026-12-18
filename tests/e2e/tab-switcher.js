// Sélecteur d'onglets (expérimental) : désactivé par défaut ; Alt+Q (Linux) affiche les onglets récents en
// miniatures dans un cadre de l'extension, chaque appui avance, relâcher Alt bascule ; Échap annule ; un cadre
// chargé par la page elle-même n'affiche rien.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');

const colors = { '/a': '#e74c3c', '/b': '#27ae60', '/c': '#2980b9' };
const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<title>Page ${req.url}</title><body style="margin:0;background:${colors[req.url] || '#fff'}"><h1 style="color:#fff;font:48px sans-serif;padding:40px">Page ${req.url}</h1></body>`);
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('tab-switcher'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 680 } });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const active = () => sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url || '');
    const frameShown = (p) => p.evaluate(() => !!document.querySelector('mia-switcher'));

    const a = await ctx.newPage(); await a.goto(`${base}/a`);
    // Désactivé par défaut : Alt+Q ne fait rien.
    await a.keyboard.down('Alt'); await a.keyboard.press('KeyQ'); await a.keyboard.up('Alt');
    await a.waitForTimeout(300);
    check('désactivé par défaut : rien ne s’affiche', !(await frameShown(a)));

    await sw.evaluate(async () => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { tabSwitcher: true } } }); });
    const b = await ctx.newPage(); await b.goto(`${base}/b`);
    const c = await ctx.newPage(); await c.goto(`${base}/c`);
    // Visite des onglets dans l'ordre a, b, c : miniatures prises à l'affichage.
    for (const p of [a, b, c]) { await p.bringToFront(); await p.waitForTimeout(1400); }
    const thumbs = await sw.evaluate(async () => Object.keys((await chrome.storage.session.get('switcherThumbs')).switcherThumbs || {}).length);
    check(`miniatures prises (${thumbs})`, thumbs >= 2);

    // Alt maintenu : premier appui = onglet précédent (b), second = a ; relâcher bascule sur a.
    await c.keyboard.down('Alt'); await c.keyboard.press('KeyQ');
    const frame = await (await c.waitForSelector('mia-switcher', { state: 'attached' })) && c.frames().find((f) => f.url().includes('switcher.html')) || await new Promise((r) => { const t = setInterval(() => { const f = c.frames().find((x) => x.url().includes('switcher.html')); if (f) { clearInterval(t); r(f); } }, 50); });
    await frame.waitForSelector('.card.sel');
    const titles = await frame.$$eval('.card .title', (t) => t.map((x) => x.textContent));
    check(`ordre récent : ${JSON.stringify(titles)}`, titles[0] === 'Page /c' && titles[1] === 'Page /b' && titles[2] === 'Page /a');
    check('premier appui : onglet précédent choisi', (await frame.textContent('.card.sel .title')) === 'Page /b');
    check('miniature affichée', (await frame.$$('.card img.shot')).length >= 2);
    await c.keyboard.press('KeyQ');
    await frame.waitForFunction(() => document.querySelector('.card.sel .title')?.textContent === 'Page /a');
    // Maj : recule (retour sur b), puis on avance de nouveau jusqu'à a.
    await c.keyboard.down('Shift'); await c.keyboard.press('KeyQ'); await c.keyboard.up('Shift');
    await frame.waitForFunction(() => document.querySelector('.card.sel .title')?.textContent === 'Page /b');
    check('Maj : recule', true);
    await c.keyboard.press('KeyQ');
    await frame.waitForFunction(() => document.querySelector('.card.sel .title')?.textContent === 'Page /a');
    await c.screenshot({ path: shot('tab-switcher.png') });
    await c.keyboard.up('Alt');
    for (let i = 0; i < 30 && !(await active()).endsWith('/a'); i++) await c.waitForTimeout(100);
    check('relâcher Alt : bascule sur l’onglet choisi', (await active()).endsWith('/a'));
    check('sélecteur refermé', !(await frameShown(c)));

    // Échap annule : on reste sur l'onglet.
    await a.bringToFront(); await a.waitForTimeout(300);
    await a.keyboard.down('Alt'); await a.keyboard.press('KeyQ');
    await a.waitForSelector('mia-switcher', { state: 'attached' });
    await a.waitForTimeout(400);
    await a.keyboard.press('Escape'); await a.keyboard.up('Alt');
    await a.waitForTimeout(400);
    check('Échap : annulé, même onglet', (await active()).endsWith('/a') && !(await frameShown(a)));

    // Clic sur une carte : bascule tout de suite.
    await a.keyboard.down('Alt'); await a.keyboard.press('KeyQ');
    await a.waitForSelector('mia-switcher', { state: 'attached' });
    let fr; for (let i = 0; i < 40 && !fr; i++) { fr = a.frames().find((f) => f.url().includes('switcher.html') && !f.url().includes('#faux')); if (!fr) await a.waitForTimeout(50); }
    await fr.waitForSelector('.card.sel');
    await fr.click('.card:has(.title:text-is("Page /c"))');
    for (let i = 0; i < 30 && !(await active()).endsWith('/c'); i++) await a.waitForTimeout(100);
    await a.keyboard.up('Alt');
    check('clic sur une carte : bascule', (await active()).endsWith('/c'));
    await a.bringToFront(); await a.waitForTimeout(300);

    // Depuis une page de Mia ouverte dans un onglet (liste de tâches) : même sélecteur, pas de navigation au clavier.
    const mia = await ctx.newPage(); await mia.goto(`chrome-extension://${id}/todo/todo.html`);
    await mia.bringToFront(); await mia.waitForTimeout(500);
    await mia.keyboard.down('Alt'); await mia.keyboard.press('KeyQ');
    await mia.waitForSelector('mia-switcher', { state: 'attached', timeout: 3000 }).catch(() => {});
    let mf; for (let i = 0; i < 40 && !mf; i++) { mf = mia.frames().find((f) => f.url().includes('switcher.html')); if (!mf) await mia.waitForTimeout(50); }
    if (mf) await mf.waitForSelector('.card.sel', { timeout: 3000 }).catch(() => {});
    check('page de Mia : sélecteur affiché', !!mf && (await mf.$$('.card')).length >= 3);
    await mia.keyboard.up('Alt');
    for (let i = 0; i < 30 && (await active()).includes('todo.html'); i++) await mia.waitForTimeout(100);
    check('page de Mia : relâcher bascule', !(await active()).includes('todo.html'));
    await a.bringToFront(); await a.waitForTimeout(300);

    // Une page qui charge le cadre elle-même n'obtient pas la liste des onglets.
    await a.evaluate((u) => { const f = document.createElement('iframe'); f.src = u; f.id = 'pirate'; document.body.append(f); }, `chrome-extension://${id}/switcher/switcher.html#faux`);
    await a.waitForTimeout(800);
    const pirate = a.frames().find((f) => f.url().includes('switcher.html#faux'));
    check('cadre chargé par la page : rien d’affiché', !!pirate && (await pirate.$$('.card')).length === 0);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
