// Mia à distance, machine endormie : un relais joue celui du Codespace (il répond 404 quand la machine dort, ou
// redirige vers la connexion à GitHub). La page de réveil vient du téléphone, réveille la machine et rouvre Mia.
const { chromium, devices } = require('playwright');
const { EXT, FIX, tmp, shot, verify, same } = require('../lib');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');

let mode = 'up'; let port = 0;
const relay = http.createServer((req, res) => {
  if (req.url === '/connexion') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<title>Connexion GitHub</title>'); }
  if (mode === 'asleep') { res.writeHead(404); return res.end('relais'); }
  if (mode === 'login') { res.writeHead(302, { location: '/connexion' }); return res.end(); }
  const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => res.destroy()); res.on('close', () => up.destroy());
  return req.pipe(up);
});
function startServer() {
  const launcher = path.join(tmp('launcher'), 'hote.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('home')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  const child = spawn(process.execPath, [path.join(EXT, 'native/remote/server.mjs'), '--port', '0', '--dir', tmp('remote'), '--host', launcher], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CODESPACE_NAME: 'essai-abc123', GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'app.github.dev' } });
  let out = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Le serveur ne démarre pas :\n${out}`)), 40000);
    const read = (d) => { out += d; const m = /Sur cette machine : http:\/\/127\.0\.0\.1:(\d+)\/\?k=(\S+)/.exec(out); if (m) { clearTimeout(timer); resolve({ child, port: Number(m[1]), key: m[2] }); } };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('exit', (code) => reject(new Error(`Serveur arrêté (code ${code}) :\n${out}`)));
  });
}

(async () => {
  const s = await startServer(); port = s.port;
  await new Promise((r) => relay.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${relay.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    // API de GitHub : état de la machine, démarrage, jeton refusé.
    const calls = []; let state = 'Shutdown'; let status = 200;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': 'GET, POST' };
    await ctx.route('https://api.github.com/**', (route) => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      calls.push(`${r.method()} ${new URL(r.url()).pathname} ${r.headers().authorization}`);
      if (status !== 200) return route.fulfill({ status, headers: cors, json: {} });
      if (r.method() === 'POST') state = 'Starting';
      return route.fulfill({ status: 200, headers: cors, json: { state } });
    });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/?k=${s.key}`);
    await page.waitForSelector('#input');
    await page.waitForFunction(() => navigator.serviceWorker.controller && caches.match('/__mia/wake.html').then(Boolean));
    verify('page de réveil gardée sans demander les notifications', true);

    // --- Endormie, sans jeton : la page vient du téléphone, le bouton mène au Codespace.
    mode = 'asleep';
    await page.goto(`${base}/sidepanel/sidepanel.html`);
    await page.waitForFunction(() => document.getElementById('step')?.textContent === 'La machine de Mia dort');
    same('sans jeton : lien vers les Codespaces', await page.getAttribute('#open', 'href'), 'https://github.com/codespaces');
    same('sans jeton : GitHub n’est pas appelé', calls.length, 0);
    same('sans la clé : rien de la page de réveil', (await fetch(`http://127.0.0.1:${port}/__mia/wake.html`)).status, 401);
    await page.screenshot({ path: shot('remote-wake.png') });
    await page.click('#auto');
    await page.waitForSelector('#token:focus');
    await page.screenshot({ path: shot('remote-wake-jeton.png') });

    // --- Endormie, et le relais renvoie à la connexion GitHub (404 à cet instant) : page de réveil quand même.
    mode = 'login';
    await page.goto(`${base}/sidepanel/sidepanel.html`);
    await page.waitForSelector('#login:visible');
    await page.screenshot({ path: shot('remote-wake-connexion.png') });
    same('redirection non suivie, machine endormie', [page.url(), await page.textContent('#step')], [`${base}/sidepanel/sidepanel.html`, 'La machine de Mia dort']);
    await page.click('#login');
    await page.waitForURL(`${base}/connexion`);
    mode = 'asleep';
    await page.goto(`${base}/sidepanel/sidepanel.html`);
    await page.click('#auto');

    // --- Jeton refusé : dit pourquoi, n'insiste pas.
    status = 404;
    await page.fill('#token', 'faux'); await page.press('#token', 'Enter');
    await page.waitForFunction(() => /compte qui le possède/.test(document.getElementById('error').textContent));
    await page.waitForTimeout(6000);
    same('jeton refusé : une seule demande', calls.length, 1);
    await page.click('#forget');
    same('jeton oublié', await page.evaluate(() => localStorage.getItem('mia-remote-reveil')), null);

    // --- Bon jeton : la machine est démarrée une seule fois, puis Mia revient seule.
    status = 200; calls.length = 0;
    await page.click('#auto'); await page.fill('#token', 'bon'); await page.press('#token', 'Enter');
    await page.waitForFunction(() => document.getElementById('step').textContent === 'Réveil de la machine…');
    await page.waitForTimeout(6000);
    same('réveil demandé une fois', calls.filter((c) => c.startsWith('POST')), ['POST /user/codespaces/essai-abc123/start Bearer bon']);
    state = 'Available';
    await page.waitForFunction(() => document.getElementById('step').textContent === 'Machine prête, Mia démarre…');
    mode = 'up';
    await page.waitForSelector('#input', { timeout: 15000 });
    same('Mia rouverte à son adresse', page.url(), `${base}/sidepanel/sidepanel.html`);

    // --- Ouvertures suivantes : réveil d'office ; chat resté affiché : pas de réveil sans appui.
    mode = 'asleep'; state = 'Shutdown'; calls.length = 0;
    relay.closeAllConnections();
    await page.waitForSelector('#mia-status button:text("Réveiller")', { timeout: 15000 });
    await page.waitForTimeout(3000);
    same('chat resté affiché : machine pas rallumée toute seule', calls.length, 0);
    await page.click('#mia-status button');
    await page.waitForFunction(() => document.getElementById('step')?.textContent === 'Réveil de la machine…');
    same('réveil d’office avec le jeton gardé', calls.filter((c) => c.startsWith('POST')).length, 1);

    // --- GitHub redemande la connexion une fois la machine prête : la page y va d'elle-même.
    mode = 'login'; state = 'Available';
    await page.waitForURL(`${base}/connexion`, { timeout: 15000 });
    verify('connexion à GitHub ouverte d’elle-même', true);

    // --- Issue de secours : l'adresse telle quelle, et un refus de Mia n'est pas pris pour une machine endormie.
    mode = 'asleep';
    await page.goto(`${base}/sidepanel/sidepanel.html?sans-reveil=1`);
    same('adresse ouverte quand même', await page.textContent('body'), 'relais');
    mode = 'up';
    await page.goto(`${base}/?k=fausse`);
    same('refus de Mia laissé tel quel', await page.textContent('body'), 'Clé refusée.');
    same('pas d’erreur dans la page', errors, []);
  } finally {
    await browser.close(); relay.closeAllConnections(); relay.close();
    s.child.removeAllListeners('exit'); s.child.kill();
  }
})().catch((e) => { console.error('ECHEC', e); process.exitCode = 1; });
