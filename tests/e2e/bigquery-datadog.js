// BigQuery par l'onglet (fausse console) et Datadog (fausse API, puis faux explorateur).
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const dd = [];
const CONSOLE = (monaco) => `<!doctype html><title>BigQuery</title><main><textarea id="ed" rows="8" cols="90">SELECT 1</textarea><button id="run">Exécuter</button><div id="out"></div></main><script>
const ed = document.getElementById('ed');
${monaco ? "window.monaco = { editor: { getEditors: () => [{ getDomNode: () => ed, setValue: (v) => { ed.value = v; }, focus: () => ed.focus(), hasTextFocus: () => false }] } };" : ''}
document.getElementById('run').onclick = () => setTimeout(() => {
  const id = /CONCAT\\('MIA', '_', '(\\w+)'\\)/.exec(ed.value)?.[1];
  document.getElementById('out').innerHTML = '<div role="grid"><div role="row"><span role="columnheader">mia</span><span role="columnheader">utilisateurs</span><span role="columnheader">pct</span></div><div role="row"><span role="gridcell">MIA_' + id + '</span><span role="gridcell">1234</span><span role="gridcell">23.4</span></div></div>';
}, 1200);
</script>`;
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(o)); };
  const html = (t) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(t); };
  if (req.url.startsWith('/console-monaco')) return html(CONSOLE(true));
  if (req.url.startsWith('/console-plain')) return html(CONSOLE(false));
  if (req.url.startsWith('/logs') || req.url.startsWith('/rum/sessions')) return html(`<title>Datadog</title><main><h1>${req.url.startsWith('/rum') ? 'Sessions' : 'Logs'}</h1><p>42 résultats trouvés</p><p>${decodeURIComponent(req.url)}</p></main>`);
  if (req.url.startsWith('/api/')) {
    dd.push({ url: req.url, keys: `${req.headers['dd-api-key']}/${req.headers['dd-application-key']}`, origin: req.headers.origin || '', body: b ? JSON.parse(b) : null });
    if (req.headers['dd-application-key'] !== 'app') return json({ errors: ['Forbidden'] }, 403);
    if (req.url.includes('/analytics/aggregate')) return json({ data: { buckets: [{ by: { service: 'paiement' }, computes: { c0: 312 } }, { by: { service: 'profil' }, computes: { c0: 7 } }] } });
    if (req.url.startsWith('/api/v1/query')) return json({ series: [{ scope: 'service:api', unit: [{ short_name: 'ms' }], pointlist: [[1, 100], [2, 110], [3, 300], [4, 320]] }] });
    if (req.url.startsWith('/api/v1/monitor/search')) return json({ monitors: [{ id: 9, name: 'Taux d\'erreur paiement', status: 'Alert', tags: ['team:mobile'] }] });
  }
  res.writeHead(404).end();
}); });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${server.address().port}`; const base = `http://${host}`;
  const ctx = await chromium.launchPersistentContext(tmp('bq'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const meet = await ctx.newPage(); await meet.goto(`${base}/logs?reunion`); // l'onglet que l'utilisateur regarde
  const setup = (services) => ext.evaluate(async (services) => { const { saveSettings } = await import('/lib/storage.js'); await saveSettings({ services: Object.fromEntries(Object.entries(services).map(([k, v]) => [k, { enabled: true, ...v }])) }); }, services);
  const SQL = "WITH u AS (SELECT user_pseudo_id, COUNTIF(event_name = 'one_click_pay') > 0 AS used FROM `p.analytics_1.events_*` WHERE _TABLE_SUFFIX >= '20261015' GROUP BY 1)\nSELECT COUNT(*) AS utilisateurs, ROUND(100 * COUNTIF(used) / COUNT(*), 1) AS pct FROM u;";
  const tool = (name, args) => ext.evaluate(async ([name, args]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), features: { todo: true, services: true, sprint: true } }, {}); return { names: kit.names.filter((n) => /bigquery|datadog/.test(n)), out: name ? await kit.run(name, args) : '' }; }, [name, args]);

  for (const kind of ['monaco', 'plain']) {
    await setup({ bigquery: { project: 'p', dataset: 'analytics_1', docs: 'espace MOBILE', console: `${base}/console-${kind}` } });
    await meet.bringToFront();
    const pending = tool('bigquery_query', { sql: SQL, purpose: 'part des utilisateurs du paiement en un clic' });
    const bq = await ctx.waitForEvent('page');
    await bq.waitForSelector('#mia-banner');
    same(`${kind}: bandeau`, await bq.textContent('#mia-banner'), kind === 'monaco' ? /^✦ Mia a préparé la requête : exécutez-la/ : /^✦ Requête de Mia copiée : cliquez dans l'éditeur/);
    if (kind === 'monaco') verify('   éditeur rempli:', /CONCAT\('MIA'/.test(await bq.inputValue('#ed')), '| requête enveloppée, sans ;:', !/;/.test(await bq.inputValue('#ed')));
    else { await bq.click('#ed'); await bq.keyboard.press('ControlOrMeta+A'); await bq.keyboard.press('ControlOrMeta+V'); verify('   collage depuis le presse-papiers:', /CONCAT\('MIA'/.test(await bq.inputValue('#ed'))); }
    await bq.click('#run');
    const { out, names } = await pending;
    verify('   outil proposé', names.join() === 'bigquery_query', '| résultat lu dans l’onglet', /^Résultat lu dans l'onglet BigQuery[^\n]*\nmia \| utilisateurs \| pct\nMIA_\w+ \| 1234 \| 23\.4/.test(out));
    verify('   bandeau retiré:', !(await bq.$('#mia-banner')), '| retour à l\'onglet de réunion:', await ext.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].url.includes('reunion')));
    if (kind === 'monaco') {
      // seconde requête : l'onglet existant est réutilisé
      const again = tool('bigquery_query', { sql: 'SELECT 1 AS n' }); await bq.waitForSelector('#mia-banner'); await bq.click('#run'); await again;
      verify('   onglet réutilisé:', ctx.pages().filter((p) => p.url().includes('console-')).length === 1);
    }
    await bq.close();
  }
  const refused = await ext.evaluate(async () => { const { checkSelect, runInBigQueryTab } = await import('/lib/analytics.js'); const { getSettings } = await import('/lib/storage.js'); const t = (q) => { try { checkSelect(q); return 'ok'; } catch (e) { return e.message.slice(0, 34); } };
    const timeout = await runInBigQueryTab(await getSettings(), 'SELECT 2', { timeout: 2500 }).catch((e) => e.message.slice(0, 70));
    return [t('DELETE FROM t'), t('SELECT 1; DROP TABLE t'), t("SELECT 'delete; update' AS x -- drop\nFROM t"), t('WITH a AS (SELECT 1) SELECT * FROM a'), t('SELECT * FROM t WHERE x IN (SELECT 1); CREATE TABLE y AS SELECT 1'), timeout]; });
  same('garde-fous : lecture seule, une instruction, délai', refused, ['Seules les requêtes de lecture (SE', 'Une seule instruction par requête.', 'ok', 'ok', 'Une seule instruction par requête.', "Aucun résultat n'est apparu dans l'onglet BigQuery en 3 s : la requête"]);

  // Datadog par clés : l'hôte de test est en http, on y redirige les adresses https calculées
  await setup({ datadog: { site: 'app.datadog.test', apiKey: 'api', appKey: 'app' } });
  await ext.evaluate(async (b) => chrome.declarativeNetRequest.updateSessionRules({ addRules: [
    { id: 98, priority: 5, action: { type: 'redirect', redirect: { regexSubstitution: b + '\\1' } }, condition: { regexFilter: '^https://api\\.datadog\\.test(/.*)', resourceTypes: ['xmlhttprequest'] } },
    { id: 97, priority: 5, action: { type: 'redirect', redirect: { regexSubstitution: b + '\\1' } }, condition: { regexFilter: '^https://app\\.datadog\\.test(/.*)', resourceTypes: ['main_frame'] } }] }), base);
  await ext.waitForTimeout(500);
  let r = await tool('datadog_query', { source: 'logs', query: 'status:error env:prod', hours: 6, group_by: 'service' });
  verify('datadog : outils', r.names.join() === 'bigquery_query,datadog_query,datadog_metric,datadog_monitors', '| agrégat', r.out === 'service=paiement : 312\nservice=profil : 7', '| clés transmises', dd.at(-1)?.keys === 'api/app');
  same('   requête', (({ compute, filter, group_by: g }) => [compute, filter, g[0].facet])(dd.at(-1).body), [[{ aggregation: 'count' }], { query: 'status:error env:prod', from: 'now-6h', to: 'now' }, 'service']);
  // L'hôte de test redirige : l'en-tête reçu n'est pas celui de la vraie requête, on vérifie donc la règle posée par Mia.
  verify('   Origin retiré vers Datadog', await sw.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).some((x) => x.condition.requestDomains?.includes('api.datadog.test') && x.action.requestHeaders?.some((h) => /^origin$/i.test(h.header) && h.operation === 'remove'))));
  r = await tool('datadog_query', { source: 'rum', query: '@type:session', measure: 'uniques:@usr.id' }); same('   rum', [dd.at(-1).url, dd.at(-1).body.compute], ['/api/v2/rum/analytics/aggregate', [{ aggregation: 'cardinality', metric: '@usr.id' }]]);
  same('   métrique', (await tool('datadog_metric', { query: 'avg:trace.http.request.duration{service:api}' })).out, 'service:api (ms) : moyenne 207.5, max 320, dernière 320 ; première moitié de la période 105, seconde 310');
  same('   moniteurs', (await tool('datadog_monitors', {})).out, "Alert | Taux d'erreur paiement | team:mobile | https://app.datadog.test/monitors/9");
  await setup({ datadog: { appKey: 'mauvaise' } }); same('   clé refusée', (await tool('datadog_query', { query: 'x' })).out, /^Erreur : Datadog a répondu 403 \(clé refusée/);
  await setup({ datadog: { apiKey: '', appKey: '' } });
  r = await tool('datadog_query', { source: 'rum', query: '@view.name:Checkout', hours: 2 });
  verify('   sans clé : lu dans un onglet', /^Page Datadog lue \(https:\/\/app\.datadog\.test\/rum\/sessions\?query=%40view\.name%3ACheckout/.test(r.out) && r.out.includes('42 résultats trouvés'), '| outils', r.names.join() === 'bigquery_query,datadog_query');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
