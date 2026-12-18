const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');
const http = require('http');
const path = require('path');
const requests = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') { requests.push(JSON.parse(body)); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`); return res.end(); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const n = req.url.slice(1).toUpperCase();
    res.end(`<title>Page ${n}</title><main><h1>Page ${n}</h1><p>${`Contenu ${n}_PAGE. `.repeat(40)}</p></main>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } }, panelMode: 'global' }), base);
  const pages = {};
  for (const n of ['a', 'b', 'c']) { pages[n] = await ctx.newPage(); await pages[n].goto(`${base}/${n}`); }
  const tabs = await sw.evaluate(() => chrome.tabs.query({}));
  const tab = (n) => tabs.find((t) => t.url.endsWith('/' + n));
  console.log('Chromium', (await sw.evaluate(() => navigator.userAgent)).match(/Chrome\/\S+/)[0], '| splitViewId natif:', 'splitViewId' in tabs[0]);
  const activate = (tid) => sw.evaluate((t) => chrome.tabs.update(t, { active: true }), tid);
  // Simule le panneau latéral et une vue scindée A|B.
  await ctx.addInitScript(([winId, splitIds]) => {
    if (!location.search.includes('sim')) return;
    chrome.tabs.getCurrent = async () => undefined;
    chrome.windows.getCurrent = async () => ({ id: winId });
    const q = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (o) => (await q(o)).map((t) => ({ ...t, splitViewId: splitIds.includes(t.id) ? 7 : -1 }));
  }, [tab('a').windowId, [tab('a').id, tab('b').id]]);
  const errors = [];
  const [panel] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate((u) => chrome.windows.create({ url: u, type: 'popup', width: 440, height: 820 }), `chrome-extension://${id}/sidepanel/sidepanel.html?sim`)]);
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.waitForSelector('#model option', { state: 'attached' });
  const info = async (l) => console.log(l, '| mode:', await panel.$eval('#mode .on', (e) => e.textContent), '| chips:', await panel.$$eval('#chips .chip', (e) => e.map((x) => x.querySelector('.label').textContent + (x.classList.contains('off') ? ' (exclu)' : ''))), '| msgs:', await panel.$$eval('.msg', (e) => e.length));
  const ask = async (t, n) => { await panel.fill('#input', t); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };
  await activate(tab('a').id); await panel.waitForTimeout(500);
  await info('ouverture sur A (scindé avec B)');
  await ask('Compare les deux', 1);
  const u = requests.at(-1).messages.at(-1).content;
  console.log('A envoyé:', u.includes('A_PAGE'), '| B envoyé:', u.includes('B_PAGE'), '| C envoyé:', u.includes('C_PAGE'), '| actif marqué:', /titre="Page A"[^>]*actif="oui"/.test(u), '| côtés:', /<onglet id="\d+" titre="Page A"[^>]*vue-scindee="gauche"/.test(u) && /titre="Page B"[^>]*vue-scindee="droite"/.test(u));
  console.log('outils chats:', requests.at(-1).tools.map((t) => t.function.name).filter((n) => /conversation/.test(n)).join(','));
  await activate(tab('b').id); await panel.waitForTimeout(500);
  await info('clic dans le volet B');
  await ask('Suite', 2);
  console.log('suite ne renvoie pas les pages:', !/<onglet/.test(requests.at(-1).messages.at(-1).content));
  await activate(tab('c').id); await panel.waitForTimeout(500);
  await info('onglet C (hors vue scindée)');
  console.log('ERRORS:', errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
