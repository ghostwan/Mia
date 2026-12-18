// « Corriger… » sur une tâche de la to-do : le chat s'ouvre avec la tâche citée (puce), on écrit la correction ;
// le message part avec la tâche et son identifiant, pour que Mia la corrige avec todo_update.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
const http = require('http');
const requests = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Tâche corrigée.' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.statusCode = 404; res.end('nope');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  const ctx = await chromium.launchPersistentContext(tmp('todo-fix'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((base) => chrome.storage.local.set({ settings: { features: { todo: true, services: false }, provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock-1' } },
    todos: [{ id: 't1', title: 'Valider la PR #42', source: 'manuel', createdAt: Date.now() }, { id: 't2', title: 'Faite', source: 'manuel', done: true, doneAt: Date.now(), createdAt: Date.now() }] }), base);
  const errors = [];
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/todo/todo.html`);
  await page.waitForSelector('.todo .fix');
  console.log('« Corriger… » sur les tâches ouvertes', (await page.$$('.todo .fix')).length === 1 && !(await page.$('.todo.done .fix')),
    '| date de création affichée', /^créée /.test(await page.$eval('.todo .created', (e) => e.textContent)),
    '| sans débordement à 470 px', await page.$eval('.todo .meta', (m) => m.scrollWidth <= m.clientWidth + 1));
  await page.screenshot({ path: shot('todo-fix-470.png') });
  const wid = await page.evaluate(async () => (await chrome.windows.getCurrent()).id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  await page.bringToFront();
  await page.click('.todo .fix');
  await panel.waitForFunction(() => /Tâche · « Valider la PR #42 »/.test(document.getElementById('chips').textContent), null, { timeout: 10000 });
  console.log('chat : tâche citée en puce', true, '| rien envoyé', requests.length === 0);
  await panel.fill('#input', "C'est la PR #43, pas la 42");
  await panel.press('#input', 'Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 1, null, { timeout: 15000 });
  const last = requests.at(-1).messages.filter((m) => m.role === 'user').at(-1).content;
  const text = typeof last === 'string' ? last : last.map((p) => p.text || '').join('\n');
  console.log('message : correction + tâche avec son id', /PR #43/.test(text) && /Tâche de ma to-do \(id t1\) : « Valider la PR #42 » → à corriger/.test(text) && /todo_update/.test(text));
  console.log('erreurs de page:', errors.length ? errors : 'aucune');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
