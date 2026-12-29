// Capture de la page entière (expérimental) : défilement de la fenêtre ou du conteneur principal d'une application,
// en-tête fixe présent une seule fois, écrans assemblés dans l'ordre, position de la page restaurée.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');

const COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#46f0f0', '#f032e6', '#bcf60c', '#008080', '#9a6324'];
const bands = (h) => COLORS.map((c) => `<div style="height:${h}px;background:${c}"></div>`).join('');
// Fenêtre qui défile, en-tête fixe noir de 50 px.
const LONG = `<title>Longue</title><style>body{margin:0}</style><div style="position:fixed;top:0;left:0;right:0;height:50px;background:#000"></div>${bands(300)}`;
// Application : la fenêtre ne défile pas, seule la zone principale (600 × 560 à partir de x=200, y=40).
const APP = `<title>Appli</title><style>body{margin:0;overflow:hidden;height:100vh}</style>
<div style="position:absolute;left:0;top:0;width:200px;bottom:0;background:#ccc"></div>
<div id="main" style="position:absolute;left:200px;top:40px;width:600px;height:560px;overflow:auto">${bands(200)}</div>`;

const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(req.url === '/app' ? APP : LONG); });
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('full-shot'), { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${id}/changelog/changelog.html`);
    // Page d'accueil du premier lancement : elle passerait au premier plan pendant la capture.
    const welcome = ctx.pages().find((p) => p.url().includes('/welcome/')) || await ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/welcome/'), timeout: 3000 }).catch(() => null);
    await welcome?.close();
    // Capture depuis la page de l'extension, l'onglet visé étant au premier plan ; analyse des images obtenues.
    const capture = async (page) => {
      await page.bringToFront();
      const url = page.url();
      return ext.evaluate(async ([url, colors]) => {
        const [tab] = await chrome.tabs.query({ url });
        const { captureFullPage } = await import(chrome.runtime.getURL('lib/fullshot.js'));
        const steps = [];
        const shots = await captureFullPage(tab, { onProgress: (i, n) => steps.push(`${i}/${n}`) });
        const hex = (r, g, b) => colors.findIndex((c) => [1, 3, 5].every((k, j) => Math.abs(parseInt(c.slice(k, k + 2), 16) - [r, g, b][j]) < 40));
        const out = [];
        for (const s of shots) {
          const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s; });
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
          const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const col = Math.floor(img.width / 2);
          const data = g.getImageData(col, 0, 1, img.height).data;
          let black = 0, run = 0, prev = -1; const seq = [];
          for (let y = 0; y < img.height; y++) {
            const [r, gg, b] = data.slice(y * 4, y * 4 + 3);
            if (r + gg + b < 60) black++;
            const k = hex(r, gg, b);
            run = k === prev ? run + 1 : 1; prev = k;
            if (k >= 0 && run === 8 && seq.at(-1) !== k) seq.push(k); // bande d'au moins 8 lignes (bords JPEG ignorés)
          }
          out.push({ w: img.width, h: img.height, black, seq });
        }
        return { out, steps };
      }, [url, COLORS]);
    };

    const long = await ctx.newPage(); await long.goto(`${base}/long`);
    await long.evaluate(() => scrollTo(0, 700));
    const a = await capture(long);
    check(`fenêtre : 5 écrans annoncés (${a.steps.join(' ')})`, a.steps.at(-1) === '5/5');
    check(`fenêtre : 2 images (3 + 2 écrans) (${a.out.map((o) => `${o.w}×${o.h}`)})`, a.out.length === 2 && a.out[0].h === 1800 && a.out[1].h === 1200);
    check(`en-tête fixe une seule fois (${a.out.map((o) => o.black)})`, Math.abs(a.out[0].black - 50) <= 2 && a.out[1].black === 0);
    const seq = [...a.out[0].seq, ...a.out[1].seq].filter((k, i, s) => s[i - 1] !== k);
    check(`bandes dans l'ordre (${seq})`, JSON.stringify(seq) === JSON.stringify([...COLORS.keys()]));
    check('position de la fenêtre restaurée', await long.evaluate(() => scrollY) === 700);

    const app = await ctx.newPage(); await app.goto(`${base}/app`);
    await app.evaluate(() => { document.getElementById('main').scrollTop = 100; });
    const b = await capture(app);
    check(`application : zone principale seule (${b.out.map((o) => `${o.w}×${o.h}`)})`, b.out.length === 2 && b.out.every((o) => o.w === 600) && b.out[0].h + b.out[1].h === 2000);
    const seqB = [...b.out[0].seq, ...b.out[1].seq].filter((k, i, s) => s[i - 1] !== k);
    check(`application : bandes dans l'ordre (${seqB})`, JSON.stringify(seqB) === JSON.stringify([...COLORS.keys()]));
    check('position de la zone restaurée', await app.evaluate(() => document.getElementById('main').scrollTop) === 100);

    // Page qui ne défile pas : une seule capture de l'écran visible.
    await app.evaluate(() => { document.getElementById('main').innerHTML = '<p>court</p>'; });
    const c = await capture(app);
    check(`page sans défilement : une capture de l'écran (${c.out.map((o) => `${o.w}×${o.h}`)})`, c.out.length === 1 && c.out[0].w === 800 && c.out[0].h === 600);

    // Bouton Capture du panneau : un menu, partie visible ou page entière.
    const wid = await sw.evaluate(async () => (await chrome.windows.getLastFocused()).id);
    const panel = await ctx.newPage(); await panel.setViewportSize({ width: 470, height: 700 });
    await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${wid}`); await panel.waitForSelector('#model option', { state: 'attached' });
    await panel.locator('#btn-shot').click();
    check('menu de capture', JSON.stringify(await panel.locator('#shot-menu .item').allInnerTexts()) === JSON.stringify(['Capturer la partie visible', 'Capturer la page entière']));
    check('menu dans la fenêtre, au-dessus du bouton', await panel.evaluate(() => { const r = document.getElementById('shot-menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= document.getElementById('btn-shot').getBoundingClientRect().top; }));
    await panel.screenshot({ path: shot('capture-menu-470.png') });
    await panel.keyboard.press('Escape'); check('Échap ferme le menu', !(await panel.locator('#shot-menu').count()));
    await panel.setViewportSize({ width: 380, height: 700 }); await panel.waitForFunction(() => innerWidth === 380);
    if (await panel.locator('#btn-shot').isVisible()) { await panel.locator('#btn-shot').click(); check('380 px : menu dans la fenêtre', await panel.evaluate(() => { const r = document.getElementById('shot-menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })); await panel.keyboard.press('Escape'); }
    await long.bringToFront();
    const pick = (n) => panel.evaluate((k) => { document.getElementById('btn-shot').click(); document.querySelectorAll('#shot-menu .item')[k].click(); }, n);
    await pick(0); await panel.locator('#chips', { hasText: 'Capture de l’onglet' }).waitFor({ state: 'attached', timeout: 10000 });
    await pick(1); await panel.locator('#chips', { hasText: 'Capture de la page (2/2)' }).waitFor({ state: 'attached', timeout: 20000 });
    check('les deux captures sont jointes', true);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
