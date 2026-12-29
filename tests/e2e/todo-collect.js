const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
const http = require('http');
const path = require('path');
const requests = [];
const ITEMS = [
  { title: 'Corriger le crash au démarrage', source: 'jira', source_label: 'MIA-42', url: 'https://jira.example/browse/MIA-42', requester: 'Léa', due: '2020-01-01', key: 'jira:MIA-42', details: 'Bloque la release.' },
  { title: 'Envoyer le budget à Paul', source: 'reunion', source_label: 'Comité produit 09/11', details: '« Mia, rappelle-moi d’envoyer le budget à Paul »', key: 'reunion:comite:budget' },
  { title: 'Relancer Léa sur le planning', source: 'chat' },
];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const call = (i, name, args) => ({ choices: [{ delta: { tool_calls: [{ index: i, id: 'c' + i + Date.now(), function: { name, arguments: JSON.stringify(args) } }] } }] });
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(body); requests.push(j);
      const tools = j.messages.filter((m) => m.role === 'tool');
      if (tools.length === 0) return sse(res, [call(0, 'todo_list', {})]);
      if (tools.length === 1) return sse(res, [call(0, 'todo_add', { items: ITEMS, open_page: true })]);
      return sse(res, [{ choices: [{ delta: { content: tools.at(-1).content } }] }]);
    }
    res.setHeader('content-type', 'text/html; charset=utf-8'); res.end('<title>Spec produit</title><main><h1>Spec produit</h1><p>' + 'texte '.repeat(200) + '</p></main>');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { todoSources: { ids: ['recordings', 'chats'] }, provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, userName: 'Erwan' } }), base);
  const errors = [];
  const spec = await ctx.newPage(); await spec.goto(base + '/spec');
  const tabs = await sw.evaluate(() => chrome.tabs.query({}));
  const specTab = tabs.find((t) => t.url.endsWith('/spec'));
  await ctx.addInitScript((winId) => { if (!location.search.includes('sim')) return; chrome.tabs.getCurrent = async () => undefined; chrome.windows.getCurrent = async () => ({ id: winId }); }, specTab.windowId);
  const [panel] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate((u) => chrome.windows.create({ url: u, type: 'popup', width: 440, height: 820 }), `chrome-extension://${id}/sidepanel/sidepanel.html?sim`)]);
  panel.on('pageerror', (e) => errors.push('panel ' + e.message));
  await panel.waitForSelector('#model option', { state: 'attached' });
  await sw.evaluate((t) => chrome.tabs.update(t, { active: true }), specTab.id); await panel.waitForTimeout(500);
  const todos = async () => (await sw.evaluate(() => chrome.storage.local.get('todos'))).todos || [];

  // 1. Mot-clé depuis un chat de page : ajout immédiat, sans appel au modèle
  await panel.fill('#input', '/tache Valider la spec avec le design'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant');
  let t = await todos();
  same('1. /tache', { title: t[0].title, source: t[0].source, label: t[0].sourceLabel, url: t[0].url.replace(base, '') }, { title: 'Valider la spec avec le design', source: 'page', label: 'Spec produit', url: '/spec' }); verify('   sans appel au modèle', requests.length === 0, '| réponse', /Ajouté à votre to-do : Valider la spec avec le design \(depuis « Spec produit »\)/.test(await panel.$eval('.msg.assistant .body', (e) => e.textContent)));
  await panel.fill('#input', '/tache valider la spec avec le design'); await panel.press('#input', 'Enter'); await panel.waitForTimeout(400);
  verify('   doublon ignoré:', (await todos()).length === 1);

  // 2. /todo : collecte
  await panel.click('#mode [data-mode=global]');
  const pagePromise = ctx.waitForEvent('page');
  await panel.fill('#input', '/todo'); await panel.press('#input', 'Enter'); await panel.press('#input', 'Enter');
  const todoPage = await pagePromise; todoPage.on('pageerror', (e) => errors.push('todo ' + e.message));
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1);
  same('2. /todo', await panel.$eval('.msg.assistant .body', (e) => e.textContent), /^3 tâche\(s\) ajoutée\(s\) : « Corriger le crash au démarrage », « Envoyer le budget à Paul », « Relancer Léa sur le planning »\. 0 ignorée/);
  verify('   prompt système (mots d’appel):', /Mots d'appel[^.]*« Erwan »[^.]*« Mia »/.test(requests[0].messages[0].content));
  await todoPage.bringToFront(); await todoPage.setViewportSize({ width: 900, height: 900 }); await todoPage.waitForSelector('.todo');
  const dump = async (count, rows) => { same('   page', await todoPage.$eval('#count', (e) => e.textContent), count); same('   sections et tâches', await todoPage.$$eval('#list > *', (e) => e.map((x) => x.tagName === 'H2' ? `[${x.textContent}]` : (x.classList.contains('done') ? '✓ ' : '') + x.querySelector('.title').textContent)), rows); };
  await dump('4 à faire', ['[En retard · 1]', 'Corriger le crash au démarrage', '[Sans échéance · 3]', 'Relancer Léa sur le planning', 'Envoyer le budget à Paul', 'Valider la spec avec le design']);
  { const p = await todoPage.$$eval('.todo', (e) => e.slice(0, 2).map((x) => [x.querySelector('.meta').textContent, x.querySelector('a')?.href || ''])); verify('   provenance : ticket', /Jira.*MIA-42.*demandé par Léa/.test(p[0][0]) && p[0][1] === 'https://jira.example/browse/MIA-42', '| conversation', /Chat Mia.*Ouvrir la conversation/.test(p[1][0])); }
  await todoPage.screenshot({ path: shot('shot-todolist.png') });

  // 3. cocher, puis relancer /todo : rien de rajouté, la coche est gardée
  await todoPage.locator('.todo', { hasText: 'Corriger le crash' }).locator('input').check(); await todoPage.waitForTimeout(300);
  requests.length = 0;
  await panel.bringToFront(); await panel.fill('#input', '/todo'); await panel.press('#input', 'Enter'); await panel.press('#input', 'Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  same('3. relance : rien en double', await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).textContent), /^0 tâche\(s\) ajoutée\(s\)\. 3 ignorée/); verify('   total', (await todos()).length === 4, '| le modèle voit la liste, faite comprise', requests[1].messages.at(-1).content.includes('Corriger le crash au démarrage'));
  await todoPage.bringToFront(); await todoPage.waitForTimeout(300); await dump('3 à faire', ['[Sans échéance · 3]', 'Relancer Léa sur le planning', 'Envoyer le budget à Paul', 'Valider la spec avec le design', '[Fait cette semaine · 1]', '✓ Corriger le crash au démarrage']);

  // Conversation d'origine : gardée sur les tâches nées dans le chat, rouverte depuis la to-do.
  const all = await todos();
  const convs = (await sw.evaluate(() => chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })))).conversations || [];
  const todoConv = convs.find((c) => c.messages?.some((m) => m.text === '/todo'));
  const chatTodo = all.find((x) => x.title === 'Relancer Léa sur le planning');
  const pageTodo = all.find((x) => x.title === 'Valider la spec avec le design');
  verify('   conversation d’origine gardée: todo_add', !!todoConv && chatTodo?.convId === todoConv.id, '| pas pour une tâche de page ou de ticket', !pageTodo?.convId && !all.find((x) => x.source === 'jira')?.convId);
  await todoPage.reload(); await todoPage.waitForSelector('.todo');
  const link = todoPage.locator('.todo', { hasText: 'Relancer Léa' }).locator('a.conv-link');
  verify('   lien « Ouvrir la conversation »:', await link.count() === 1);
  await panel.click('#btn-new');
  await link.click();
  verify('   conversation rouverte dans le panneau', await panel.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.trim() === '/todo'), null, { timeout: 5000 }).then(() => true, () => false));
  verify('   tâche passée en cours:', !!(await todos()).find((x) => x.title === 'Relancer Léa sur le planning')?.doing);

  // 4. semaine suivante : la tâche cochée passe aux archives ; suppression définitive
  await sw.evaluate(async () => { const { todos } = await chrome.storage.local.get('todos'); for (const x of todos) if (x.done) x.doneAt -= 8 * 86400000; await chrome.storage.local.set({ todos }); });
  await todoPage.waitForTimeout(400); await dump('3 à faire', ['[En cours · 1]', 'Relancer Léa sur le planning', '[Sans échéance · 2]', 'Envoyer le budget à Paul', 'Valider la spec avec le design']);
  same('4. archives', await todoPage.textContent('#archives summary'), 'Archives · 1 tâche(s) faite(s)'); same('   par semaine', await todoPage.$$eval('#archive-list > *', (e) => e.map((x) => x.tagName === 'H3' ? x.textContent.replace(/ du .* ·/, ' ·') : x.querySelector('.title').textContent)), ['Semaine · 1', 'Corriger le crash au démarrage']);
  await todoPage.locator('.todo', { hasText: 'Relancer Léa' }).hover(); await todoPage.locator('.todo', { hasText: 'Relancer Léa' }).locator('.del').click(); await todoPage.waitForTimeout(300);
  await todoPage.fill('#add-title', 'Tâche manuelle'); await todoPage.press('#add-title', 'Enter'); await todoPage.waitForTimeout(300);
  await dump('3 à faire', ['[Sans échéance · 3]', 'Tâche manuelle', 'Envoyer le budget à Paul', 'Valider la spec avec le design']);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
