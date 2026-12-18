// GitLab en lecture seule, sur une fausse instance.
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');
 const hits = []; let needToken = false;
const FILE = Array.from({ length: 900 }, (_, i) => (i === 119 ? 'class OneClickPay(private val api: PayApi) {' : `// ligne ${i + 1}`)).join('\n');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); hits.push({ path: decodeURIComponent(u.pathname) + u.search, method: req.method, token: req.headers['private-token'] || '' });
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (needToken && req.headers['private-token'] !== 'tok') return json({ message: '401 Unauthorized' }, 401);
  const p = decodeURIComponent(u.pathname).replace('/api/v4', '');
  if (p === '/user') return json({ name: 'Erwan Test' });
  if (p === '/projects') return json([{ path_with_namespace: 'mobile/app-android', description: 'App Android', default_branch: 'develop', web_url: 'https://g/mobile/app-android' }]);
  if (p === '/projects/mobile/app-android/search') return json([{ path: 'app/src/pay/OneClickPay.kt', ref: 'develop', startline: 120, data: 'class OneClickPay(private val api: PayApi) {\n  fun pay() = api.charge()\n' }]);
  if (p === '/projects/mobile/app-ios/search') return json({ message: '404 Project Not Found' }, 404);
  if (p === '/projects/mobile/app-android/repository/files/app/src/pay/OneClickPay.kt/raw') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(FILE); }
  if (p === '/projects/mobile/app-android/repository/tree') return json([{ type: 'tree', path: 'app/src/pay' }, { type: 'blob', path: 'app/build.gradle.kts' }]);
  if (p === '/projects/mobile/app-android/merge_requests') return json([{ iid: 42, title: 'Paiement en un clic', state: 'opened', draft: false, author: { name: 'Camille' }, reviewers: [{ name: 'Paul' }], source_branch: 'feat/pay', target_branch: 'develop', updated_at: '2026-11-11T10:00:00Z', web_url: 'https://g/mr/42' }]);
  if (p === '/projects/mobile/app-android/merge_requests/42') return json({ iid: 42, title: 'Paiement en un clic', state: 'opened', author: { name: 'Camille' }, source_branch: 'feat/pay', target_branch: 'develop', head_pipeline: { status: 'failed' }, has_conflicts: true, description: 'Ajoute le paiement.', web_url: 'https://g/mr/42' });
  if (p === '/projects/mobile/app-android/merge_requests/42/changes') return json({ changes: [{ new_path: 'OneClickPay.kt', new_file: true, diff: '+class OneClickPay' }] });
  if (p === '/projects/mobile/app-android/merge_requests/42/notes') return json([{ system: true, body: 'x' }, { author: { name: 'Paul' }, created_at: '2026-11-11T10:00:00Z', body: 'Il manque un test.' }]);
  json({ message: '404' }, 404);
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('gl'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const setup = (gitlab) => ext.evaluate(async (gitlab) => { const { saveSettings } = await import('/lib/storage.js'); await saveSettings({ services: { gitlab: { enabled: true, ...gitlab } } }); }, gitlab);
  const tool = (name, args) => ext.evaluate(async ([name, args]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), features: { todo: true, services: true, sprint: true } }, {}); return name ? kit.run(name, args) : kit.names.filter((n) => n.startsWith('gitlab')).join(); }, [name, args]);
  console.log('sans URL:', JSON.stringify(await tool()));
  await setup({ baseUrl: base, projects: 'mobile/app-android, mobile/app-ios' });
  console.log('outils:', await tool());
  console.log('projets:', await tool('gitlab_projects', {}));
  console.log('recherche (2 projets, un en erreur):\n' + await tool('gitlab_search_code', { query: 'OneClickPay' }));
  const file = await tool('gitlab_read_file', { project: 'mobile/app-android', path: 'app/src/pay/OneClickPay.kt', start: 118, lines: 4 });
  console.log('fichier:\n' + file);
  const whole = await tool('gitlab_read_file', { project: 'mobile/app-android', path: 'app/src/pay/OneClickPay.kt' });
  console.log('long fichier:', whole.split('\n')[0].slice(0, 80), '| suite annoncée:', /suite à partir de la ligne 401/.test(whole));
  console.log('dossier:', (await tool('gitlab_tree', { project: 'mobile/app-android', path: 'app' })).replace(/\n/g, ' ; '));
  console.log('MR:', (await tool('gitlab_merge_requests', { project: 'mobile/app-android' })).slice(0, 170));
  console.log('MR 42:', (await tool('gitlab_merge_request', { project: 'mobile/app-android', iid: 42 })).replace(/\n+/g, ' / ').slice(0, 330));
  console.log('que des lectures:', hits.every((h) => h.method === 'GET'), '| sans jeton:', hits.every((h) => !h.token));
  needToken = true; console.log('session refusée:', (await tool('gitlab_projects', {})).slice(0, 150));
  await setup({ token: 'tok' }); console.log('avec jeton:', (await tool('gitlab_projects', {})).slice(0, 40));
  await ext.reload(); await ext.waitForTimeout(500); await ext.$eval('#gitlab-test', (b) => b.click()); await ext.waitForFunction(() => /✓|✗/.test(document.getElementById('gitlab-result').textContent));
  console.log('réglages:', await ext.textContent('#gitlab-result'), '| jeton hors synchro:', await ext.evaluate(async () => { const { mergeState } = await import('/lib/sync.js'); const { getSettings } = await import('/lib/storage.js'); const local = await chrome.storage.local.get(null); return mergeState({ ...local, settings: await getSettings() }, {}).remote.settings?.services?.gitlab?.token === ''; }));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
