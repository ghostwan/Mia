// GitLab : lectures, et lancement validé d'un pipeline, sur une fausse instance.
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
 const hits = []; let needToken = false;
const FILE = Array.from({ length: 900 }, (_, i) => (i === 119 ? 'class OneClickPay(private val api: PayApi) {' : `// ligne ${i + 1}`)).join('\n');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); hits.push({ path: decodeURIComponent(u.pathname) + u.search, method: req.method, token: req.headers['private-token'] || '' });
  if (req.method === 'POST') {
    let raw = ''; req.on('data', (d) => { raw += d; }); req.on('end', () => {
      const body = JSON.parse(raw); hits.at(-1).body = body; const weak = body.ref === 'interdite';
      res.writeHead(weak ? 403 : 201, { 'content-type': 'application/json' });
      res.end(JSON.stringify(weak ? { error: 'insufficient_scope' } : { id: 61, status: 'created', web_url: 'https://g/p/61' }));
    }); return;
  }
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
  same('sans URL : aucun outil', await tool(), '');
  await setup({ baseUrl: base, projects: 'mobile/app-android, mobile/app-ios' });
  same('outils', await tool(), 'gitlab_projects,gitlab_search_code,gitlab_read_file,gitlab_tree,gitlab_merge_requests,gitlab_merge_request');
  same('projets', await tool('gitlab_projects', {}), 'mobile/app-android | App Android | branche par défaut : develop | https://g/mobile/app-android');
  { const s = await tool('gitlab_search_code', { query: 'OneClickPay' }); verify('recherche : trouvé avec sa ligne', /^mobile\/app-android \| app\/src\/pay\/OneClickPay\.kt:120 \| \S+#L120\n/.test(s), '| projet en erreur signalé sans tout bloquer', /mobile\/app-ios : GitLab a répondu 404/.test(s)); }
  const file = await tool('gitlab_read_file', { project: 'mobile/app-android', path: 'app/src/pay/OneClickPay.kt', start: 118, lines: 4 });
  same('fichier : lignes demandées', file, /lignes 118 à 121 sur 900 — .*\n118\t[^\n]*\n119\t[^\n]*\n120\tclass OneClickPay[^\n]*\n121\t[^\n]*\n\[… suite à partir de la ligne 122/);
  const whole = await tool('gitlab_read_file', { project: 'mobile/app-android', path: 'app/src/pay/OneClickPay.kt' });
  verify('long fichier:', /lignes 1 à 400 sur 900/.test(whole.split('\n')[0]), '| suite annoncée:', /suite à partir de la ligne 401/.test(whole));
  same('dossier', await tool('gitlab_tree', { project: 'mobile/app-android', path: 'app' }), '📁 app/src/pay\n📄 app/build.gradle.kts');
  same('MR', await tool('gitlab_merge_requests', { project: 'mobile/app-android' }), /^mobile\/app-android !42 \| Paiement en un clic \| opened \| Camille → relecteurs : Paul \| feat\/pay → develop \|/);
  { const m = await tool('gitlab_merge_request', { project: 'mobile/app-android', iid: 42 }); verify('MR 42 : état', /pipeline : failed \| conflits : oui/.test(m), '| description', m.includes('Ajoute le paiement.'), '| discussion', m.includes('Paul (2026-11-11) : Il manque un test.'), '| modifications', m.includes('+class OneClickPay')); }
  verify('que des lectures:', hits.every((h) => h.method === 'GET'), '| sans jeton:', hits.every((h) => !h.token));
  needToken = true; same('session refusée', await tool('gitlab_projects', {}), /^Erreur : Non connecté à GitLab : ouvrez GitLab dans un onglet et connectez-vous/);
  await setup({ token: 'tok' }); same('avec jeton', await tool('gitlab_projects', {}), /^mobile\/app-android \|/);
  // Pipeline : seulement avec un jeton (la liste d'outils sans jeton est vérifiée plus haut), par une carte, et ce qui est validé part tel quel.
  verify('avec jeton : outil de lancement', (await tool()).endsWith(',gitlab_run_pipeline'));
  const pipe = await ext.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const { READ_ONLY } = await import('/lib/routines.js');
    const kit = await getToolkit({ ...(await getSettings()), features: { services: true } }, {});
    const card = await kit.confirmation('gitlab_run_pipeline', { project: 'mobile/app-android', ref: 'develop' });
    return { fields: card.fields.map((f) => f.key), bad: await kit.check('gitlab_run_pipeline', { variables: 'sans valeur' }), good: await kit.check('gitlab_run_pipeline', { variables: 'A=1' }), routine: READ_ONLY.test('gitlab_run_pipeline') };
  });
  same('carte : tout se corrige', pipe.fields, ['project', 'ref', 'variables']);
  verify('variable illisible refusée avant la carte', /« sans valeur » illisible/.test(pipe.bad), '| lisible acceptée', pipe.good === '', '| jamais dans une routine', !pipe.routine);
  verify('rien lancé avant validation', hits.every((h) => h.method === 'GET'));
  same('pipeline lancé', await tool('gitlab_run_pipeline', { project: 'mobile/app-android', ref: ' feat/pay ', variables: 'ENV=recette\nURL=https://x/?a=b\n' }), 'Pipeline lancé : #61 sur feat/pay de mobile/app-android, en attente — https://g/p/61');
  { const h = hits.at(-1); same('requête', [h.method, h.path, h.token, h.body], ['POST', '/api/v4/projects/mobile/app-android/pipeline', 'tok', { ref: 'feat/pay', variables: [{ key: 'ENV', value: 'recette' }, { key: 'URL', value: 'https://x/?a=b' }] }]); }
  same('jeton read_api : dit quoi faire', await tool('gitlab_run_pipeline', { project: 'mobile/app-android', ref: 'interdite' }), /^Erreur : GitLab a répondu 403 : insufficient_scope\. Le jeton GitLab doit avoir le droit api/);
  { const n = hits.length; same('sans branche : rien ne part', await tool('gitlab_run_pipeline', { project: 'mobile/app-android', ref: '' }), /^Erreur : Projet et branche/); same('aucune requête', hits.length, n); }
  await ext.reload(); await ext.waitForTimeout(500); await ext.$eval('#gitlab-test', (b) => b.click()); await ext.waitForFunction(() => /✓|✗/.test(document.getElementById('gitlab-result').textContent));
  verify('réglages:', (await ext.textContent('#gitlab-result')) === '✓ Connecté en tant que Erwan Test', '| jeton hors synchro:', await ext.evaluate(async () => { const { mergeState } = await import('/lib/sync.js'); const { getSettings } = await import('/lib/storage.js'); const local = await chrome.storage.local.get(null); return mergeState({ ...local, settings: await getSettings() }, {}).remote.settings?.services?.gitlab?.token === ''; }));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
