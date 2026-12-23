// Adresse envoyée seule dans le chat (expérimental) : désactivé par défaut (le message part au modèle) ; activé,
// l'adresse s'ouvre dans un nouvel onglet sans appel au modèle, avec ou sans http(s):// ; un nom de fichier ou
// une phrase contenant une adresse restent des questions.
const { chromium } = require('playwright');
const { EXT, ID, tmp, verify } = require('../lib');
const http = require('http');

const calls = [];
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    if (req.url === '/v1/chat/completions') { calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\n`); return res.end('data: [DONE]\n\n'); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<title>Page</title><h1>${req.url}</h1>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('open-url'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP github.com 127.0.0.1'], viewport: { width: 420, height: 700 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock' } } }), base);
  const errors = [];
  const site = await ctx.newPage(); await site.goto(`${base}/site`);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  const wid = await panel.evaluate(async () => (await chrome.windows.getCurrent()).id);
  await site.bringToFront();
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });

  const tabOpened = async (u) => {
    for (let i = 0; i < 50; i++) {
      if (await sw.evaluate(async (x) => (await chrome.tabs.query({})).some((t) => (t.pendingUrl || t.url) === x), u)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  const sendText = async (t) => { await panel.fill('#input', t); await panel.press('#input', 'Enter'); await panel.waitForTimeout(600); };

  await sendText(`${base}/a`);
  for (let i = 0; i < 50 && calls.length < 1; i++) await new Promise((r) => setTimeout(r, 100));
  verify('désactivé: envoyé au modèle', calls.length === 1);

  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { openUrl: true } } }); });
  await panel.waitForTimeout(300);
  await sendText(`${base}/b`);
  verify('activé: http ouvert', await tabOpened(`${base}/b`), '| aucun appel', calls.length === 1, '| saisie vidée', (await panel.inputValue('#input')) === '');
  await sendText('github.com/ghostwan/Mia');
  verify('   sans schéma: ouvert en https', await tabOpened('https://github.com/ghostwan/Mia'), '| aucun appel', calls.length === 1);
  await sendText('storage.js');
  for (let i = 0; i < 50 && calls.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  verify('   nom de fichier: envoyé au modèle', calls.length === 2);
  await panel.waitForFunction(() => !document.querySelector('.msg.live, .typing'), null, { timeout: 3000 }).catch(() => {});
  await sendText(`résume ${base}/c`);
  for (let i = 0; i < 50 && calls.length < 3; i++) await new Promise((r) => setTimeout(r, 100));
  verify('   phrase avec adresse: envoyée au modèle', calls.length === 3);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
