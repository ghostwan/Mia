// navigate_tab : charger une adresse dans un onglet ouvert (désigné ou affiché) au lieu d'en ouvrir un nouveau ;
// list_tabs signale l'onglet affiché.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp } = require('../lib');
const calls = []; const results = [];
let script = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const r = JSON.parse(body);
      const last = r.messages.at(-1);
      if (last.role === 'tool') results.push(last.content);
      const step = last.role === 'tool' ? null : script.shift();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = step
        ? { tool_calls: [{ index: 0, id: `c${calls.push(step)}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] }
        : { content: 'Fait.' };
      res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      return res.end();
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(`<title>Page ${req.url}</title><p>Page ${req.url}</p>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('navigate'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } }, panelMode: 'global' }), base);
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const a = await ctx.newPage(); await a.goto(`${base}/a`);
  const b = await ctx.newPage(); await b.goto(`${base}/b`);
  const tabs = await sw.evaluate(() => chrome.tabs.query({}));
  const tabA = tabs.find((t) => t.url.endsWith('/a'));
  const count = tabs.length;
  const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const ask = async (text, n) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };

  script = [{ name: 'list_tabs', args: {} }];
  await ask('Quels onglets ?', 1);
  check('list_tabs signale l\'onglet affiché :', / \| affiché/.test(results.at(-1) || ''));

  script = [{ name: 'navigate_tab', args: { url: `${base}/console`, tab_id: tabA.id } }];
  await ask('Ouvre la console dans l\'onglet A', 2);
  await sw.evaluate((t) => new Promise((r) => { const f = async () => ((await chrome.tabs.get(t)).url.endsWith('/console') ? r() : setTimeout(f, 50)); f(); }), tabA.id);
  const after = await sw.evaluate(() => chrome.tabs.query({}));
  check('onglet A chargé avec la nouvelle adresse :', after.find((t) => t.id === tabA.id).url.endsWith('/console'));
  check('aucun onglet ajouté :', after.length === count + 1); // + le panneau ouvert en onglet pour le test
  check(`résultat : ${results.at(-1)} :`, /page chargée.*\/console/.test(results.at(-1) || ''));

  // Onglet affiché = B (le panneau de test est lui-même un onglet : il ne doit pas être la cible).
  const tabB = tabs.find((t) => t.url.endsWith('/b'));
  await sw.evaluate((t) => chrome.tabs.update(t, { active: true }), tabB.id);
  script = [{ name: 'navigate_tab', args: { url: '127.0.0.1:1/sans-schema' } }];
  await ask('Et dans l\'onglet affiché', 3);
  check(`sans identifiant : onglet affiché, https ajouté (${results.at(-1)}) :`, new RegExp(`Onglet ${tabB.id} :`).test(results.at(-1) || '') && /https:\/\/127\.0\.0\.1:1\/sans-schema/.test(results.at(-1) || ''));
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${id}/changelog/changelog.html`);
  const tools = await ext.evaluate(async () => (await import(chrome.runtime.getURL('lib/tools.js'))).getToolkit((await (await import(chrome.runtime.getURL('lib/storage.js'))).getSettings())).then((t) => t.names));
  check('outil disponible sans module :', tools.includes('navigate_tab'));
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
