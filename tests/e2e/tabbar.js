// Barre d'onglets rétractable.
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const srv = http.createServer((q, r) => { const csp = q.url.startsWith('/csp') ? { 'content-security-policy': "default-src 'self'; frame-src 'none'; img-src 'none'" } : {}; r.writeHead(200, { 'content-type': 'text/html', ...csp }); r.end(`<title>Page ${q.url.slice(1)}</title><body><h1>${q.url}</h1>${q.url === '/evil' ? `<iframe id="x" src="chrome-extension://${ID}/tabbar/tabbar.html#devine" style="width:300px;height:400px"></iframe>` : ''}`); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('tb'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1100, height: 700 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const a = await ctx.newPage(); a.on('pageerror', (e) => errors.push(e.message)); await a.goto(`${base}/Alpha`);
  const b = await ctx.newPage(); await b.goto(`${base}/Beta`);
  const c = await ctx.newPage(); c.on('pageerror', (e) => errors.push(e.message)); c.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); await c.goto(`${base}/csp-Gamma`);
  const bar = (p) => p.frames().find((f) => f.url().includes('tabbar/tabbar.html'));
  const shown = (p) => p.evaluate(() => { const h = document.querySelector('mia-tabbar'); return h ? 'présent' : 'absent'; });
  await c.mouse.move(2, 300); await c.waitForTimeout(600);
  verify('0. désactivée par défaut:', (await shown(c)) === 'absent', '| pas de cadre:', !bar(c));
  await sw.evaluate(() => chrome.storage.local.set({ settings: { tabBar: { enabled: true, side: 'left' } } })); await c.waitForTimeout(400);
  verify('1. activée sans rechargement:', (await shown(c)) === 'présent', '| cadre créé seulement au survol:', !bar(c));
  await c.mouse.move(500, 300); await c.mouse.move(2, 300); await c.waitForTimeout(900);
  const f = bar(c); await f.waitForSelector('.tab');
  same('2. survol du bord (page avec CSP stricte) : onglets', (await f.$$eval('.tab .title', (l) => l.map((x) => x.textContent))).sort(), ['Bienvenue — Mia', 'Page Alpha', 'Page Beta', 'Page csp-Gamma', 'about:blank']); same('   nombre', await f.textContent('#count'), '5 onglets');
  await c.screenshot({ path: shot('shot-tabbar.png') });
  // la souris quitte la barre → elle se cache
  const rect = () => c.evaluate(() => 0); // (shadow fermé : on vérifie par capture d'un point)
  await c.mouse.move(700, 300); await c.waitForTimeout(800);
  const hit = await c.evaluate(() => document.elementFromPoint(100, 300)?.tagName);
  verify('3. souris partie → barre cachée:', hit === 'BODY');
  // recherche + Entrée
  await c.mouse.move(2, 300); await c.waitForTimeout(700); await f.fill('#filter', 'alph'); await f.press('#filter', 'Enter'); await c.waitForTimeout(600);
  const active = () => sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.title);
  verify('4. recherche « alph » + Entrée → onglet actif:', (await active()) === 'Page Alpha');
  // épingler Beta depuis la barre de la page Alpha, fermer Gamma
  await a.mouse.move(2, 300); await a.waitForTimeout(900); const fa = bar(a); await fa.waitForSelector('.tab');
  await fa.hover('.tab:has-text("Beta")'); await fa.click('.tab:has-text("Beta") button[title^="Épingler"]'); await a.waitForTimeout(500);
  verify('5. Beta épinglé', (await fa.$$eval('#pinned button', (l) => l.length)) === 1, '| retiré de la liste', !(await fa.$$eval('.tab .title', (l) => l.map((x) => x.textContent))).includes('Page Beta'));
  await fa.hover('.tab:has-text("Gamma")'); await fa.click('.tab:has-text("Gamma") button[title="Fermer"]'); await a.waitForTimeout(500);
  verify('   Gamma fermé:', c.isClosed(), '| compté', (await fa.textContent('#count')) === '4 onglets');
  // raccourci
  await a.mouse.move(700, 300); await a.waitForTimeout(700);
  await sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); chrome.commands.onCommand.dispatch('toggle-tabbar', tab); }); await a.waitForTimeout(600);
  verify('6. raccourci : barre affichée', (await a.evaluate(() => document.elementFromPoint(100, 300)?.tagName)) === 'MIA-TABBAR');
  // page hostile qui intègre le cadre
  const evil = await ctx.newPage(); await evil.goto(`${base}/evil`); await evil.waitForTimeout(1200);
  const fe = evil.frames().find((x) => x.url().includes('#devine'));
  verify('7. cadre intégré par une page web → rien n’y est montré:', fe ? (await fe.evaluate(() => document.body.innerText)) === '' : true);
  // côté droit, puis désactivation
  await sw.evaluate(() => chrome.storage.local.set({ settings: { tabBar: { enabled: true, side: 'right' } } })); await a.bringToFront(); await a.waitForTimeout(300);
  await a.mouse.move(600, 300); await a.mouse.move(1098, 300); await a.waitForTimeout(900);
  verify('8. côté droit : barre affichée', (await a.evaluate(() => document.elementFromPoint(1000, 300)?.tagName)) === 'MIA-TABBAR');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { tabBar: { enabled: false } } })); await a.waitForTimeout(300);
  verify('   désactivée:', (await shown(a)) === 'absent', '| aucune erreur', !errors.length, errors);
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
