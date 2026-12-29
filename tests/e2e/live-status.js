// Tâche longue : la ligne d'état de la réponse en cours dit ce que Mia fait et le temps écoulé (dès 5 s), mis à jour
// chaque seconde, pour ne jamais avoir l'air bloquée. Modèle factice qui met 8 s à répondre.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const http = require('http');
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      return setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Voilà.' } }] })}\n\n`);
        res.end('data: [DONE]\n\n');
      }, 8000);
    }
    res.statusCode = 404; res.end('nope');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  const ctx = await chromium.launchPersistentContext(tmp('live-status'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b }, model: { custom: 'mock-1' } } }), base);
  const errors = [];
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await page.waitForSelector('#model option', { state: 'attached' });
  await page.fill('#input', 'Bonjour');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.live-status');
  const first = await page.textContent('.live-status');
  await page.waitForFunction(() => /^\d+ s$/.test(document.querySelector('.live-status .ls-time')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  const a = await page.textContent('.live-status .ls-time').catch(() => '');
  await page.waitForTimeout(1200);
  const b = await page.textContent('.live-status .ls-time').catch(() => '');
  verify('état affiché', !!first.trim(), `(${first})`, '| temps écoulé dès 5 s', /^\d+ s$/.test(a), `(${a})`, '| mis à jour chaque seconde', a !== b && /^\d+ s$/.test(b));
  verify('sans débordement à 380 px', await page.$eval('.live-status', (n) => n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().height < 24).catch(() => false));
  await page.screenshot({ path: shot('live-status-380.png') });
  await page.waitForSelector('.msg.assistant:not(.live) .body', { timeout: 10000 });
  const saved = await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations || []));
  verify('rien de provisoire enregistré', !/statusAt|statusSeen|"at":/.test(saved));
  verify('erreurs de page', errors.length === 0 || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
