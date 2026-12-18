// Conversation de page liée à l'onglet : elle suit l'onglet quand il navigue ; une fois l'onglet fermé,
// revenir sur la page initiale (historique, favori) dans un nouvel onglet reprend la même conversation.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp } = require('../lib');

const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
  if (req.url === '/v1/chat/completions') {
    req.resume();
    return req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse de test' } }] })}\n\ndata: [DONE]\n\n`);
    });
  }
  res.setHeader('content-type', 'text/html');
  res.end(`<title>Page ${req.url}</title><main>Page de test ${req.url}</main>`);
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-tab'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 420, height: 800 } });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    // Réglage expérimental d'avant : ignoré (option supprimée).
    await sw.evaluate((url) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${url}/v1` }, model: { custom: 'mock' }, experimental: { chatByUrl: true } } }), base);
    const page = await ctx.newPage(); await page.goto(`${base}/depart`);
    const tab = (await sw.evaluate(() => chrome.tabs.query({}))).find((t) => t.url.endsWith('/depart'));
    await ctx.addInitScript((windowId) => {
      if (!location.pathname.endsWith('sidepanel.html') || !location.search.includes('sim')) return;
      chrome.tabs.getCurrent = async () => undefined;
      chrome.windows.getCurrent = async () => ({ id: windowId });
    }, tab.windowId);
    const [panel] = await Promise.all([
      ctx.waitForEvent('page'),
      sw.evaluate((url) => chrome.windows.create({ url, type: 'popup', width: 440, height: 820 }), `chrome-extension://${id}/sidepanel/sidepanel.html?sim`),
    ]);
    await panel.waitForSelector('#model option', { state: 'attached' });
    const activate = (tabId) => sw.evaluate(async (t) => { const x = await chrome.tabs.update(t, { active: true }); await chrome.windows.update(x.windowId, { focused: true }); }, tabId);
    const userTexts = () => panel.$$eval('.msg.user', (m) => m.map((x) => x.textContent));
    await activate(tab.id);
    await panel.waitForFunction(() => /Page \/depart|Une question sur cette page/.test(document.body.textContent));

    await panel.fill('#input', 'Question sur la page de départ'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1);

    // L'onglet navigue (lien, Mia…) : même conversation.
    await page.goto(`${base}/ailleurs`);
    await panel.waitForTimeout(800);
    check('navigation dans l’onglet : même conversation', (await userTexts()).some((t) => t.includes('Question sur la page de départ')));

    // Onglet fermé, puis la page de départ rouverte dans un nouvel onglet : la conversation revient.
    await page.close();
    const again = await ctx.newPage(); await again.goto(`${base}/depart`);
    const tab2 = (await sw.evaluate(() => chrome.tabs.query({}))).find((t) => t.url.endsWith('/depart'));
    await activate(tab2.id);
    await panel.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Question sur la page de départ')), null, { timeout: 5000 }).catch(() => {});
    check('page de départ rouverte : conversation reprise', (await userTexts()).some((t) => t.includes('Question sur la page de départ')));

    // Une autre page jamais discutée : conversation vide.
    const other = await ctx.newPage(); await other.goto(`${base}/neuve`);
    const tab3 = (await sw.evaluate(() => chrome.tabs.query({}))).find((t) => t.url.endsWith('/neuve'));
    await activate(tab3.id);
    await panel.waitForFunction(() => !document.querySelector('.msg.user'), null, { timeout: 5000 }).catch(() => {});
    check('page jamais discutée : conversation vide', (await userTexts()).length === 0);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
