// Conversation temporaire en mode « Cette page » : suit son onglet, ne reprend pas l'ancienne conversation de la page, et disparaît
// avec l'onglet sans rien laisser dans le stockage.
const { chromium } = require('playwright');
const http = require('http');
const { tmp, EXT, verify } = require('../lib');
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  if (req.url === '/v1/chat/completions') { res.setHeader('content-type', 'text/event-stream'); return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse.' } }] })}\n\ndata: [DONE]\n\n`); }
  res.setHeader('content-type', 'text/html'); res.end(`<title>Page ${req.url}</title><main>Page ${req.url}</main>`);
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('temp-tab'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const old = { id: 'avant', mode: 'page', title: 'Avant', pageKeys: [`${base}/a`], updatedAt: Date.now(), messages: [{ role: 'user', text: 'question d’avant' }, { role: 'assistant', text: 'r' }] };
  await sw.evaluate(([u, c]) => chrome.storage.local.set({ conversations: [c], settings: { provider: 'custom', custom: { baseUrl: `${u}/v1` }, model: { custom: 'mock' } } }), [base, old]);
  const page = await ctx.newPage(); await page.goto(`${base}/a`); const autre = await ctx.newPage(); await autre.goto(`${base}/b`);
  const tabs = await sw.evaluate(() => chrome.tabs.query({})); const [a, b] = ['/a', '/b'].map((x) => tabs.find((t) => t.url === base + x));
  await ctx.addInitScript((w) => { if (!location.search.includes('sim')) return; chrome.tabs.getCurrent = async () => undefined; chrome.windows.getCurrent = async () => ({ id: w }); }, a.windowId);
  const [p] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate((u) => chrome.windows.create({ url: u, type: 'popup', width: 440, height: 820 }), `chrome-extension://${id}/sidepanel/sidepanel.html?sim`)]);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.waitForSelector('#model option', { state: 'attached' });
  const activate = (t) => sw.evaluate((x) => chrome.tabs.update(x, { active: true }), t.id);
  const shows = (text) => p.waitForFunction((t) => document.getElementById('messages').textContent.includes(t), text, { timeout: 8000 }).then(() => true, () => false);
  await activate(a); verify('la page a déjà une conversation', await shows('question d’avant'));
  await p.click('#btn-new'); await p.click('#btn-temp'); verify('temporaire proposée', await shows('Rien n’en est gardé'));
  await activate(b); await shows('Une question sur cette page'); await activate(a);
  verify('revenir sur l’onglet : toujours temporaire, pas l’ancienne', await shows('Rien n’en est gardé'));
  await p.fill('#input', 'question GIRAFE'); await p.press('#input', 'Enter'); await p.waitForSelector('.msg.assistant:not(.live) .actions');
  await page.goto(`${base}/c`); verify('suit la navigation de l’onglet', await shows('GIRAFE') && await p.isVisible('#temp-note'));
  const dump = () => sw.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]));
  verify('aucune trace', !(await dump()).includes('GIRAFE') && !(await dump()).includes('/c"'));
  await page.close(); await activate(b); await shows('Une question sur cette page');
  const again = await ctx.newPage(); await again.goto(`${base}/a`); await activate(await sw.evaluate((u) => chrome.tabs.query({}).then((l) => l.find((t) => t.url === u)), `${base}/a`));
  verify('onglet fermé : la page retrouve sa conversation d’avant, pas la temporaire', await shows('question d’avant') && !(await p.textContent('#messages')).includes('GIRAFE'));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
