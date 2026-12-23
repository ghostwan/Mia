const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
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
  const watch = (p, n) => { p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(`${n} console: ${m.text()}`); }); };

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
  const info = async (label, mode, chips, msgs) => { same(`${label} : mode`, await panel.$eval('#mode .on', (e) => e.textContent), mode); same('   puces', await panel.$$eval('#chips .label', (e) => e.map((x) => x.textContent)), chips); same('   messages', await panel.$$eval('.msg', (e) => e.map((x) => x.className.replace('msg ', '') + ':' + (x.querySelector('.bubble') || x.querySelector('.body')).textContent.slice(0, 12))), msgs); };
  await info('A initial', 'Cette page', ['Hôtel Alpha'], []);
  const ask = async (text, n) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };
  await ask('Question sur A', 1);
  verify('req1 has ALPHA page:', requests.at(-1).body.messages.at(-1).content.includes('ALPHA_PAGE'), '| outils de lecture proposés:', ['list_tabs', 'read_tab', 'search_history', 'search_conversations'].every((n) => (requests.at(-1).body.tools || []).some((t) => t.function.name === n)));
  await activate(tabB.id); await panel.waitForTimeout(500);
  await info('B (doit être vide)', 'Cette page', ['Hôtel Beta'], []);
  await ask('Question sur B', 1);
  await activate(tabA.id); await panel.waitForTimeout(500);
  await info('retour A', 'Cette page', ['Hôtel Alpha'], ['user:Question sur', 'assistant:Réponse à : ']);
  await panel.screenshot({ path: shot('shot-page.png') });

  // Réouverture : fermer l'onglet A, rouvrir la même URL, recharger le panneau (comme une fermeture/réouverture)
  await a.close();
  const a2 = await ctx.newPage(); await a2.goto(base + '/a');
  await panel.reload(); await panel.waitForSelector('#model option', { state: 'attached' });
  const tabA2 = (await sw.evaluate(() => chrome.tabs.query({}))).find((t) => t.url.endsWith('/a'));
  await activate(tabA2.id); await panel.waitForTimeout(600);
  await info('A rouvert (nouvel onglet, panneau rechargé)', 'Cette page', ['Hôtel Alpha'], ['user:Question sur', 'assistant:Réponse à : ']);
  await ask('Suite sur A', 2);
  verify('suite dans l’onglet rouvert : page rejointe', requests.at(-1).body.messages.at(-1).content.includes('ALPHA_PAGE'), '| historique gardé:', requests.at(-1).body.messages.length === 4);

  // Global + outils
  await panel.click('#mode [data-mode=global]'); await panel.waitForTimeout(300);
  await info('global', 'Global', [], []);
  await ask('Quels tickets parlent du crash ?', 1);
  const g = requests.filter((r) => r.body).slice(-2);
  verify('global : page non jointe', !/<onglet/.test(g[0].body.messages.at(-1).content), '| system liste onglets:', /Onglets actuellement ouverts[\s\S]*Hôtel Beta/.test(g[0].body.messages[0].content));
  same('global : outils puis réponse', g[1].body.messages.map((m) => m.role).join(','), 'system,user,assistant,tool,tool');
  { const t = g[1].body.messages.filter((m) => m.role === 'tool').map((m) => m.content); verify('résultats : ticket Jira', /^MIA-42 \| Bug \| En cours \| Corriger le crash/.test(t[0]), '| conversation passée', /« Question sur A »/.test(t[1])); }
  same('recherche Jira', decodeURIComponent(requests.find((r) => r.jira)?.jira), /^\/jira\/rest\/api\/2\/search\/jql\?jql=text ~ "crash" ORDER BY updated DESC/);
  same('étapes', await panel.$$eval('.steps div', (e) => e.map((x) => x.textContent)), ['› Jira : « crash »', '› Conversations Mia : « MARQUEUR_ALPHA hôtel »']);
  same('réponse', await panel.$eval('.msg.assistant .body', (e) => e.textContent), /^Je cherche\.\s*Synthèse : MIA-42/);
  await panel.screenshot({ path: shot('shot-global.png') });
  await panel.click('#mode [data-mode=page]'); await panel.waitForTimeout(400);
  await info('retour mode page sur A', 'Cette page', ['Hôtel Alpha'], ['user:Question sur', 'assistant:Réponse à : ', 'user:Suite sur A', 'assistant:Réponse à : ']);
  await panel.click('#btn-history'); await panel.waitForTimeout(300);
  { const h = await panel.$$eval('.conv', (e) => e.map((x) => x.textContent)); verify('historique : trois conversations et leur origine', h.length === 3, /^Quels tickets parlent du crash \?Chat global/.test(h[0]), /^Question sur APage · 127\.0\.0\.1 — Hôtel Alpha/.test(h[1]), /^Question sur BPage · 127\.0\.0\.1 — Hôtel Beta/.test(h[2])); }

  const opt = await ctx.newPage(); watch(opt, 'options'); await opt.setViewportSize({ width: 900, height: 1500 });
  await opt.goto(`chrome-extension://${id}/options/options.html`); await opt.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await opt.waitForTimeout(400);
  await opt.click('#jira-test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('jira-result').textContent));
  verify('réglages : Jira', (await opt.textContent('#jira-result')) === '✓ Connecté en tant que Erwan Test', '| retour Microsoft', (await opt.textContent('#m365-redirect')) === `https://${ID}.chromiumapp.org/`, '| Microsoft non connecté', (await opt.textContent('#m365-status')).startsWith('Non connecté'));
  await opt.locator('h2', { hasText: 'Services' }).scrollIntoViewIfNeeded();
  await opt.screenshot({ path: shot('shot-services.png'), fullPage: true });
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
