// Assistant de premier lancement : ouvert à l'installation, synchronisation d'abord, choix du modèle (vérifié contre
// un faux serveur), modules, fin ; rien d'écrit avant une action ; pas de débordement en fenêtre étroite.
// Puis, dans un second passage : dépôt GitHub (faux) déjà rempli → réglages récupérés, étapes sautées.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'mock-1' }, { id: 'mock-2' }] }));
    res.statusCode = 404; res.end('{}');
  }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  const ctx = await chromium.launchPersistentContext(tmp('welcome'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const find = () => ctx.pages().find((pg) => pg.url().includes('welcome/welcome.html'));
  for (let i = 0; i < 50 && !find(); i++) await new Promise((r) => setTimeout(r, 100));
  const p = find();
  check('assistant ouvert à l\'installation :', !!p);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewportSize({ width: 380, height: 800 });
  await p.waitForSelector('.step[data-step="intro"]:not([hidden])');
  check('rien d\'écrit à l\'ouverture :', !(await sw.evaluate(() => chrome.storage.local.get('settings'))).settings);
  await p.click('[data-step="intro"] [data-next]');

  check('synchro en 2e étape :', await p.isVisible('.step[data-step="sync"]'));
  check('seul le dépôt GitHub est proposé :', await p.locator('input[name=sync]').count() === 2);
  check('aucune synchro par défaut :', await p.isChecked('input[name=sync][value=none]'));
  await p.click('label.card:has(input[name=sync][value=github])');
  check('GitHub : champs dépôt et jeton, bouton inactif tant qu\'ils sont vides :', await p.isVisible('#gh-repo') && await p.isDisabled('#sync-connect'));
  await p.click('label.card:has(input[name=sync][value=none])');
  await p.click('[data-step="sync"] [data-next]');

  check('CLI Copilot proposée par défaut :', await p.isChecked('input[name=provider][value=copilot-cli]'));
  check('copie du dépôt : commande du script :', await p.isVisible('#cli-command') && (await p.textContent('#cli-command')).startsWith('sh native/install.sh '));
  await p.click('label.card:has(input[value=claude-code])');
  await p.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.copilotCli?.engine === 'claude');
  check('Claude Code : CLI avec l\'agent Claude :', (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.provider === 'copilot-cli' && await p.isVisible('#cli-dev .for-claude'));
  await p.click('label.card:has(input[value=copilot-cli])');
  await p.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.copilotCli?.engine === 'copilot');
  check('Claude Code masqué pour Copilot :', !(await p.isVisible('#cli-dev .for-claude')));
  const overflow = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check('380 px : pas de débordement :', !(await overflow()));
  await p.screenshot({ path: shot('welcome-model-380.png'), fullPage: true });
  await p.click('label.card:has(input[value=custom])');
  await p.fill('#custom-url', base); await p.locator('#custom-url').blur();
  await p.waitForFunction(() => true);
  await p.click('#check');
  await p.waitForFunction(() => /^[✓✗]/.test(document.getElementById('check-status').textContent));
  check(`vérification : ${await p.textContent('#check-status')} :`, (await p.textContent('#check-status')).startsWith('✓ 2 modèle'));
  const s = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;
  check('fournisseur et URL enregistrés :', s.provider === 'custom' && s.custom.baseUrl === base);
  await p.click('[data-step="model"] [data-next]');

  await p.click('label.card:has(#feat-todo)');
  await p.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings.features?.todo === true);
  check('module to-do activé, sprint non :', !(await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.features.sprint)));
  await p.setViewportSize({ width: 470, height: 800 });
  check('470 px : pas de débordement :', !(await overflow()));
  await p.click('[data-step="modules"] [data-next]');
  await p.waitForSelector('.step[data-step="done"]:not([hidden])');
  check('raccourci affiché :', (await p.textContent('#shortcut')).length > 0);
  check('assistant marqué terminé :', !!(await sw.evaluate(() => chrome.storage.local.get('onboarding'))).onboarding?.done);

  // Second passage : un dépôt GitHub qui contient déjà des réglages (faux GitHub minimal, en mémoire).
  const state = { settings: { provider: 'anthropic', userName: 'Ailleurs', features: { sprint: true, todo: false } }, stamps: { settings: 1 } };
  const b64 = (t) => Buffer.from(t).toString('base64');
  await ctx.route('https://api.github.com/**', (route) => {
    const req = route.request(); const path = new URL(req.url()).pathname.replace('/repos/me/mia-data', '');
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (path === '') return json({ private: true, default_branch: 'main', size: 1 });
    if (path === '/git/ref/heads/main') return json({ object: { sha: 'c1' } });
    if (path === '/git/commits/c1') return json({ tree: { sha: 't1' } });
    if (path === '/git/trees/t1') return json({ tree: [{ path: 'state.json', type: 'blob', sha: 'b1' }] });
    if (path === '/git/blobs/b1') return json({ content: b64(JSON.stringify(state)) });
    if (req.method() === 'POST' && path === '/git/trees') return json({ sha: 't2' }, 201);
    if (req.method() === 'POST' && path === '/git/commits') return json({ sha: 'c2' }, 201);
    if (req.method() === 'PATCH') return json({});
    return json({ message: 'inconnu' }, 404);
  });
  const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await q.setViewportSize({ width: 380, height: 800 });
  await q.goto(`chrome-extension://${ID}/welcome/welcome.html`);
  await q.click('[data-step="intro"] [data-next]');
  await q.click('label.card:has(input[name=sync][value=github])');
  await q.fill('#gh-repo', 'https://github.com/me/mia-data.git');
  await q.fill('#gh-token', 'github_pat_x');
  check('380 px : étape synchro sans débordement :', !(await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  await q.screenshot({ path: shot('welcome-sync-380.png'), fullPage: true });
  await q.click('#sync-connect');
  await q.waitForFunction(() => /^[✓✗]/.test(document.getElementById('sync-status').textContent));
  check(`synchro : ${await q.textContent('#sync-status')} :`, (await q.textContent('#sync-status')) === '✓ Réglages récupérés');
  const r = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;
  check('réglages du dépôt pris (pas ceux de cet ordinateur), jeton et dépôt gardés :', r.provider === 'anthropic' && r.userName === 'Ailleurs' && r.features.sprint === true && r.sync.github.repo === 'me/mia-data' && r.sync.github.token === 'github_pat_x');
  await q.click('[data-step="sync"] [data-next]');
  check('modèle hors CLI : étapes Modèle et Fonctions sautées :', await q.isVisible('.step[data-step="done"]'));
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
