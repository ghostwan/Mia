// Skill « Mes réunions » : réglages Confluence (page parente, étiquette) → CQL injecté dans la demande.
const { chromium } = require('playwright');
const { EXT, ID, tmp, verify } = require('../lib');
const http = require('http');
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse.' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.end('ok');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('meetings-skill'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, services: { confluence: { enabled: true, baseUrl: b + '/wiki' } } } }), base);
  const errors = [];

  // Réglages : page parente et étiquette, saisies dans l'onglet Services.
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${ID}/options/options.html`);
  await opt.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {});
  await opt.fill('#confluence-meetings', 'https://wiki.exemple.test/wiki/spaces/EQ/pages/123456/Comptes+rendus');
  await opt.fill('#confluence-meetings-label', 'compte-rendu');
  await opt.press('#confluence-meetings-label', 'Tab');
  await opt.waitForTimeout(600);
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.services?.confluence);
  verify('réglages enregistrés:', saved?.meetings?.endsWith('/123456/Comptes+rendus'), '| étiquette', saved?.meetingsLabel === 'compte-rendu');

  // Chat : /reunions envoie le périmètre CQL au modèle.
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  await panel.fill('#input', '/reu');
  await panel.waitForSelector('#popup .item');
  verify('skill proposé:', (await panel.$$eval('#popup .item', (e) => e.map((x) => x.textContent))).some((t) => t.includes('/reunions') && /comptes rendus/.test(t)));
  await panel.fill('#input', '/reunions Qu’a-t-on décidé sur la recette ?');
  await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions');
  const last = requests.at(-1).messages.filter((m) => m.role === 'user').at(-1).content;
  const text = typeof last === 'string' ? last : last.map((p) => p.text || '').join('\n');
  verify('périmètre CQL envoyé:', text.includes('type = page AND ancestor = 123456 AND label = "compte-rendu"'), '| question gardée', text.includes('décidé sur la recette'), '| pas de gabarit restant', !text.includes('{{'));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
