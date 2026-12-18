const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');
const http = require('http');
const path = require('path');
const requests = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); let i = 0; const t = setInterval(() => { if (i < events.length) res.write(`data: ${JSON.stringify(events[i++])}\n\n`); else { res.write('data: [DONE]\n\n'); res.end(); clearInterval(t); } }, 5); };
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    const json = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    if (req.url === '/v1/models') return json({ data: [{ id: 'mock-1' }] });
    if (req.url.startsWith('/jira/rest/api/2/myself')) return json({ displayName: 'Erwan Test' });
    if (req.url.startsWith('/jira/rest/api/2/search/jql')) { requests.push({ jira: decodeURIComponent(req.url) }); return json({ issues: [{ key: 'MIA-42', fields: { summary: 'Corriger le crash au démarrage', status: { name: 'En cours' }, issuetype: { name: 'Bug' }, assignee: { displayName: 'Erwan' }, updated: '2026-11-09T10:00:00' } }] }); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(body); requests.push({ headers: req.headers, body: j });
      const last = j.messages[j.messages.length - 1];
      if (last.role === 'tool') {
        const tools = j.messages.filter((m) => m.role === 'tool').map((m) => m.content).join(' ## ');
        return sse(res, (`Synthèse : ${tools.slice(0, 400)}`).match(/[\s\S]{1,20}/g).map((c) => ({ choices: [{ delta: { content: c } }] })));
      }
      const txt = typeof last.content === 'string' ? last.content : last.content[0].text;
      if (j.tools && /ticket/i.test(txt)) {
        return sse(res, [
          { choices: [{ delta: { content: 'Je cherche. ' } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'jira_search', arguments: '{"que' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ry":"crash"}' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'search_conversations', arguments: '{"query":"MARQUEUR_ALPHA hôtel"}' } }] } }] },
        ]);
      }
      return sse(res, (`Réponse à : ${txt.slice(-40)} MARQUEUR_ALPHA`).match(/[\s\S]{1,9}/g).map((c) => ({ choices: [{ delta: { content: c } }] })));
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const name = req.url.startsWith('/a') ? 'Alpha' : 'Beta';
    return res.end(`<title>Hôtel ${name}</title><main><h1>Hôtel ${name}</h1><p>${`Contenu ${name.toUpperCase()}_PAGE. `.repeat(40)}</p></main>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 420, height: 800 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, services: { jira: { baseUrl: b + '/jira' } } } }), base);
  const errors = [];
  const watch = (p, n) => { p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${n} console: ${m.text()}`); }); };

  const a = await ctx.newPage(); await a.goto(base + '/a');
  const b = await ctx.newPage(); await b.goto(base + '/b');
  const tabs = await sw.evaluate(() => chrome.tabs.query({}).then((t) => t.map((x) => ({ id: x.id, url: x.url, windowId: x.windowId }))));
  const tabA = tabs.find((t) => t.url.endsWith('/a')); const tabB = tabs.find((t) => t.url.endsWith('/b'));
  const activate = (tid) => sw.evaluate((t) => chrome.tabs.update(t, { active: true }), tid);

  // Simule le panneau latéral : page de l'extension dans une autre fenêtre, rattachée à la fenêtre principale.
  await ctx.addInitScript((winId) => {
    if (!location.pathname.endsWith('sidepanel.html') || !location.search.includes('sim')) return;
    chrome.tabs.getCurrent = async () => undefined;
    chrome.windows.getCurrent = async () => ({ id: winId });
  }, tabA.windowId);
  const [panel] = await Promise.all([
    ctx.waitForEvent('page'),
    sw.evaluate((u) => chrome.windows.create({ url: u, type: 'popup', width: 440, height: 820 }), `chrome-extension://${id}/sidepanel/sidepanel.html?sim`),
  ]);
  watch(panel, 'panel');
  await panel.waitForSelector('#model option', { state: 'attached' });
  await activate(tabA.id); await panel.waitForTimeout(400);
  const info = async (label) => console.log(label, '| mode:', await panel.$eval('#mode .on', (e) => e.textContent), '| chips:', await panel.$$eval('#chips .label', (e) => e.map((x) => x.textContent)), '| msgs:', await panel.$$eval('.msg', (e) => e.map((x) => x.className.replace('msg ', '') + ':' + x.textContent.slice(0, 45))));
  await info('A initial');
  const ask = async (text, n) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };
  await ask('Question sur A', 1);
  console.log('req1 has ALPHA page:', requests.at(-1).body.messages.at(-1).content.includes('ALPHA_PAGE'), '| tools sent:', (requests.at(-1).body.tools || []).map((t) => t.function.name).join(','));
  await activate(tabB.id); await panel.waitForTimeout(500);
  await info('B (doit être vide)');
  await ask('Question sur B', 1);
  await activate(tabA.id); await panel.waitForTimeout(500);
  await info('retour A');
  await panel.screenshot({ path: shot('shot-page.png') });

  // Réouverture : fermer l'onglet A, rouvrir la même URL, recharger le panneau (comme une fermeture/réouverture)
  await a.close();
  const a2 = await ctx.newPage(); await a2.goto(base + '/a');
  await panel.reload(); await panel.waitForSelector('#model option', { state: 'attached' });
  const tabA2 = (await sw.evaluate(() => chrome.tabs.query({}))).find((t) => t.url.endsWith('/a'));
  await activate(tabA2.id); await panel.waitForTimeout(600);
  await info('A rouvert (nouvel onglet, panneau rechargé)');
  await ask('Suite sur A', 2);
  console.log('follow-up re-sends page:', requests.at(-1).body.messages.at(-1).content.includes('ALPHA_PAGE'), '| messages:', requests.at(-1).body.messages.length);

  // Global + outils
  await panel.click('#mode [data-mode=global]'); await panel.waitForTimeout(300);
  await info('global');
  await ask('Quels tickets parlent du crash ?', 1);
  const g = requests.filter((r) => r.body).slice(-2);
  console.log('global req1: page auto-jointe ?', /<onglet/.test(g[0].body.messages.at(-1).content), '| system liste onglets:', /Onglets actuellement ouverts[\s\S]*Hôtel Beta/.test(g[0].body.messages[0].content));
  console.log('global req2 roles:', g[1].body.messages.map((m) => m.role).join(','));
  console.log('tool results:', g[1].body.messages.filter((m) => m.role === 'tool').map((m) => m.content.slice(0, 230)));
  console.log('jira call:', requests.find((r) => r.jira)?.jira);
  console.log('steps:', await panel.$$eval('.steps div', (e) => e.map((x) => x.textContent)));
  console.log('answer:', (await panel.$eval('.msg.assistant .body', (e) => e.textContent)).slice(0, 160));
  await panel.screenshot({ path: shot('shot-global.png') });
  await panel.click('#mode [data-mode=page]'); await panel.waitForTimeout(400);
  await info('retour mode page sur A');
  await panel.click('#btn-history'); await panel.waitForTimeout(300);
  console.log('history:', await panel.$$eval('.conv', (e) => e.map((x) => x.textContent)));

  const opt = await ctx.newPage(); watch(opt, 'options'); await opt.setViewportSize({ width: 900, height: 1500 });
  await opt.goto(`chrome-extension://${id}/options/options.html`); await opt.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await opt.waitForTimeout(400);
  await opt.click('#jira-test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('jira-result').textContent));
  console.log('jira test:', await opt.textContent('#jira-result'), '| redirect:', await opt.textContent('#m365-redirect'), '| m365:', await opt.textContent('#m365-status'));
  await opt.locator('h2', { hasText: 'Services' }).scrollIntoViewIfNeeded();
  await opt.screenshot({ path: shot('shot-services.png'), fullPage: true });
  console.log('ERRORS:', errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
