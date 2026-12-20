// Données d'une app servie par Mia, dans le vrai navigateur : la page enregistre data/*.json par fetch PUT (l'origine
// envoyée par Chrome est acceptée), relit, et fermer l'onglet de l'app demande une synchronisation.
const { chromium } = require('playwright');
const { EXT, tmp } = require('../lib');
const { spawn } = require('child_process');
const { mkdirSync, writeFileSync, readFileSync } = require('fs');
const net = require('net');
const path = require('path');
const free = (p) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).listen(p, '127.0.0.1', () => s.close(() => ok(true))); });
(async () => {
  let port = 4800 + Math.floor(Math.random() * 150);
  while (!(await free(port))) port++;
  const dir = tmp('app'); mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'app.json'), '{"name":"Démo","static":true}');
  writeFileSync(path.join(dir, 'index.html'), '<h1>App</h1>');
  const srv = spawn(process.execPath, [path.join(EXT, 'native/mia-host.mjs'), '--serve-static', dir, '--port', String(port)], { stdio: 'ignore' });
  try {
    const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.session.get('appTabs')); // service worker démarré : ses écouteurs d'onglets sont posés
    const page = await ctx.newPage();
    for (let i = 0; i < 50; i++) { try { await page.goto(`http://localhost:${port}/`); break; } catch { await page.waitForTimeout(100); } }
    const r = await page.evaluate(async () => {
      const before = (await fetch('data/reglages.json')).status;
      const put = await fetch('data/reglages.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: 'sombre' }) });
      const back = await (await fetch('data/reglages.json')).json();
      return { before, put: put.status, back };
    });
    console.log('absent puis enregistré (404, 200):', r.before === 404 && r.put === 200, '| relu:', JSON.stringify(r.back), '| sur le disque:', readFileSync(path.join(dir, 'data/reglages.json'), 'utf8'));
    const other = await ctx.newPage();
    await sw.evaluate(() => chrome.alarms.clear('mia-sync-soon'));
    await page.close();
    let alarm = null;
    for (let i = 0; i < 30 && !alarm; i++) { alarm = await sw.evaluate(() => chrome.alarms.get('mia-sync-soon')); if (!alarm) await other.waitForTimeout(100); }
    console.log('onglet de l’app fermé : synchronisation demandée:', !!alarm);
    await ctx.close();
  } finally { srv.kill(); }
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
