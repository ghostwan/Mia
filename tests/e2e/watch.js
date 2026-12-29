// Surveiller une page (expérimental) : outils absents par défaut ; page lue dans un onglet d'arrière-plan refermé
// ensuite ; changement sans intérêt (RIEN) ignoré mais relevé mis à jour ; vrai changement résumé par le modèle à
// partir des seules lignes modifiées ; ticket Jira lu par l'API sans onglet ; modèle en panne : ancien relevé gardé ;
// liste dans les réglages.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
const http = require('http');

let price = '12 €'; let ad = 'Promo A'; let status = 'En cours'; let modelDown = false;
const calls = [];
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    if (req.url === '/v1/chat/completions') {
      if (modelDown) { res.writeHead(500); return res.end('panne'); }
      const body = JSON.parse(b); calls.push(body);
      const user = body.messages.at(-1).content;
      const reply = /Prix/.test(user) ? 'Prix : 12 € → 10 €.' : /Statut/.test(user) ? 'Statut : En cours → En revue.' : 'RIEN';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`); return res.end('data: [DONE]\n\n');
    }
    if (req.url.startsWith('/rest/api/2/issue/ABC-1')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ fields: { summary: 'Corriger la connexion', status: { name: status }, assignee: { displayName: 'Paul' }, priority: { name: 'Haute' }, comment: { comments: [] } } }));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<title>Casque audio</title><main><h1>Casque audio</h1><p>Prix ${price}</p><p>En stock</p><aside>${ad}</aside></main>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('watch'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const settings = { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, services: { jira: { enabled: true, baseUrl: base } } };
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  const errors = [];
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`);
  const names = () => page.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings(), {})).names.filter((n) => /watch/.test(n)); });
  console.log('désactivé: aucun outil', (await names()).length === 0);
  await sw.evaluate((s) => chrome.storage.local.set({ settings: { ...s, experimental: { watch: true } } }), settings);
  console.log('activé: outils', (await names()).join());

  const run = (name, args) => page.evaluate(async ([name, args]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings(), {})).run(name, args); }, [name, args]);
  const tabsBefore = (await ctx.pages()).length;
  const created = await run('watch_page', { url: `${base}/casque`, what: 'le prix', every_minutes: 15 });
  console.log('création:', created.slice(0, 90).replace(/\n/g, ' '), '| relevé contient le prix', /Prix 12 €/.test(created));
  await page.waitForTimeout(300);
  console.log('onglet de lecture refermé', (await ctx.pages()).length === tabsBefore);
  console.log('aucun appel au modèle à la création', calls.length === 0);

  const check = () => page.evaluate(async () => {
    const { getWatches, checkDueWatches } = await import('/lib/watch.js');
    const list = await getWatches(); await chrome.storage.local.set({ watches: list.map((w) => ({ ...w, checkedAt: 0 })) });
    return (await checkDueWatches()).map((w) => w.summary);
  });
  console.log('sans changement: rien à signaler', (await check()).length === 0, '| aucun appel', calls.length === 0);
  ad = 'Promo B';
  console.log('publicité changée: rien à signaler', (await check()).length === 0, '| modèle consulté', calls.length === 1);
  console.log('   seules les lignes modifiées envoyées', /Promo A/.test(calls[0].messages[1].content) && !/En stock/.test(calls[0].messages[1].content), '| suivi transmis', /le prix/.test(calls[0].messages[1].content));
  console.log('   relevé mis à jour (pas de nouvel appel)', (await check()).length === 0 && calls.length === 1);
  price = '10 €'; modelDown = true;
  const down = await check();
  const err = await page.evaluate(async () => (await (await import('/lib/watch.js')).getWatches())[0].error);
  console.log('modèle en panne: rien signalé', down.length === 0, '| problème noté', /Résumé impossible/.test(err));
  modelDown = false;
  console.log('prix changé (repris après la panne):', JSON.stringify(await check()));

  await run('watch_page', { url: `${base}/browse/ABC-1` });
  const jiraPages = (await ctx.pages()).length;
  status = 'En revue';
  const out = await check();
  console.log('Jira par API: changement', JSON.stringify(out), '| aucun onglet ouvert', (await ctx.pages()).length === jiraPages);
  console.log('liste:', (await run('list_watches', {})).split('\n').length, 'surveillances');

  await page.reload();
  await page.click('button[data-tab="functions"]');
  await page.waitForSelector('#watches li.watch');
  console.log('réglages: lignes', await page.locator('#watches li.watch').count(), '| case cochée', await page.isChecked('#exp-watch'));
  await page.locator('#exp-watch').scrollIntoViewIfNeeded();
  const over = await page.evaluate(() => [...document.querySelectorAll('#watches li.watch')].some((li) => li.scrollWidth > li.clientWidth + 1));
  console.log('aucun débordement', !over);
  await page.screenshot({ path: shot('watch-settings.png') });
  await page.locator('#watches li.watch button').first().click();
  await page.waitForFunction(() => document.querySelectorAll('#watches li.watch').length === 1);
  console.log('arrêt depuis les réglages: reste 1', true);
  console.log('ERRORS:', errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
