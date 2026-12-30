// Développer avec Mia (expérimental) : désactivé par défaut ; ouverture d'un vrai dépôt après accord, changement montré en différence,
// Discuter, Refuser et Appliquer, propositions gardées sous la réponse ; même parcours par la CLI Copilot.
const { chromium } = require('playwright');
const { EXT, ID, FIX, tmp, shot, verify, same, waitFor } = require('../lib');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const fs = require('fs');
const http = require('http');
const path = require('path');

const requests = [];
const sse = (res, delta) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); };
const FILE = 'app/src/main/java/fr/exemple/panier/ui/PanierViewModel.kt';
const EDIT = { path: FILE, why: 'Le total ignorait la quantité : deux articles identiques n’étaient comptés qu’une fois.', edits: [{ find: 'articles.sumOf { it.prix }', replace: 'articles.sumOf { article -> article.prix * article.quantite.coerceAtLeast(1) } // la quantité peut manquer' }] };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const j = JSON.parse(body); requests.push(j); const last = j.messages.at(-1);
    if (last.role === 'tool') return sse(res, { content: `Résultat : ${last.content.split('\n')[0]}` });
    const txt = typeof last.content === 'string' ? last.content : last.content[0].text;
    const call = (name, args) => sse(res, { tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name, arguments: JSON.stringify(args) } }] });
    if (/ouvre/i.test(txt)) return call('code_open', { repo: 'app' });
    if (/propose/i.test(txt)) return call('code_propose', EDIT);
    if (/teste/i.test(txt)) return call('code_run', { tasks: [':app:testDebugUnitTest'] });
    if (/publie/i.test(txt)) return call('code_run', { tasks: ['publish'] });
    if (/lent/i.test(txt)) return call('code_run', { tasks: [':app:compileLent'] });
    if (/journaux/i.test(txt)) return call('code_logs', { source: 'app' });
    return sse(res, { content: 'ok' });
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const home = tmp('code-home'); const projects = tmp('code-projets'); const app = path.join(projects, 'app');
  const git = (...a) => execFileSync('git', ['-C', app, '-c', 'user.name=Test', '-c', 'user.email=test@exemple.fr', '-c', 'commit.gpgsign=false', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });
  fs.mkdirSync(path.join(app, path.dirname(FILE)), { recursive: true });
  const lines = ['package fr.exemple.panier.ui', '', '/** État du panier. */', 'class PanierViewModel(private val articles: List<Article>) : ViewModel() {', '', '    fun total(): Double {', '        return articles.sumOf { it.prix }', '    }', '}', ''];
  fs.writeFileSync(path.join(app, FILE), lines.join('\n')); fs.writeFileSync(path.join(app, 'app/Main.kt'), 'val total = 0\n');
  const { fakeAndroid } = await import(pathToFileURL(path.join(FIX, 'fake-android.mjs')).href); const sdk = tmp('code-sdk');
  fakeAndroid({ app, sdk, jdk: path.join(home, '.sdkman/candidates/java/17') });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'Départ');
  const code = () => fs.readFileSync(path.join(app, FILE), 'utf8');

  const profile = tmp('code-profile'); const launcher = path.join(tmp('code-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' } } }), `http://127.0.0.1:${server.address().port}`);
  const errors = [];
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(`chrome-extension://${ID}/${url}`); return p; };
  const panel = await open('sidepanel/sidepanel.html'); await panel.setViewportSize({ width: 380, height: 900 });
  await panel.waitForSelector('#model option', { state: 'attached' });
  const send = async (p, text) => { await p.fill('#input', text); await p.press('#input', 'Enter'); };
  const answered = (p, n) => p.waitForFunction((k) => !document.querySelector('.msg.live') && document.querySelectorAll('.msg.assistant .actions').length === k, n);
  const toolNames = () => requests.at(-1).tools.map((t) => t.function.name);

  await send(panel, 'Bonjour'); await answered(panel, 1);
  verify('désactivé par défaut : aucun outil de code', !toolNames().some((n) => n.startsWith('code_')), '| rien dans le prompt', !/code_open/.test(requests.at(-1).messages[0].content));

  const opt = await open('options/options.html#functions'); await opt.waitForSelector('#exp-code');
  verify('réglages : décoché, détail masqué', !(await opt.isChecked('#exp-code')) && await opt.isHidden('#code-detail'));
  await opt.check('#exp-code'); await opt.fill('#code-dir', projects); await opt.press('#code-dir', 'Tab');
  // Skills : catalogues au départ, sources publiques visibles seulement au troisième choix, adresses nettoyées.
  same('skills : réglage de départ', [await opt.inputValue('#code-skills'), await opt.isVisible('#code-sources')], ['catalogs', false]);
  await opt.selectOption('#code-skills', 'community'); await opt.waitForSelector('#code-sources', { state: 'visible' }); same('source de départ : Google', await opt.inputValue('#code-sources'), 'android/skills');
  await opt.fill('#code-sources', 'android/skills\nhttps://github.com/moi/skills.git\nhttps://ailleurs.test/x/y'); await opt.press('#code-sources', 'Tab');
  await opt.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.code?.skillSources === 'android/skills\nmoi/skills'); verify('sources enregistrées, adresse hors GitHub écartée', true);
  await opt.setViewportSize({ width: 380, height: 900 }); verify('carte : rien ne déborde à 380 px', await opt.evaluate(() => { const c = document.querySelector('#code-detail'); return c.scrollWidth <= c.clientWidth + 1; })); await opt.locator('#code-detail').screenshot({ path: shot('code-skills.png') }); await opt.setViewportSize({ width: 1280, height: 900 });
  await opt.selectOption('#code-skills', 'catalogs');
  await waitFor(sw, async (d) => { const s = (await chrome.storage.local.get('settings')).settings; return s.experimental.code === true && s.code.dir === d; }, projects);

  // Ouverture : rien n'est lu avant l'accord.
  await send(panel, 'Ouvre app'); await panel.waitForSelector('.confirm');
  verify('carte d’ouverture : dossier montré', (await panel.locator('.confirm input').inputValue()) === fs.realpathSync(app), '| rien de lu', requests.at(-1).messages.at(-1).role === 'user');
  await panel.click('.confirm .primary'); await answered(panel, 2);
  verify('état donné au modèle', /Dépôt « app »[\s\S]*Branche : main/.test(requests.at(-1).messages.at(-1).content), '| outils présents', toolNames().includes('code_propose'));

  // Discuter : la remarque repart au modèle dans la même réponse, le fichier ne bouge pas.
  const before = code();
  await send(panel, 'Propose'); await panel.waitForSelector('.proposal .patch');
  verify('différence : une ligne retirée, une ajoutée', (await panel.locator('.proposal .p-row.del').count()) === 1 && (await panel.locator('.proposal .p-row.add').count()) === 1,
    '| code en couleurs', (await panel.locator('.proposal .p-row.add .hl-f').count()) > 0, '| consignes de binôme', /en binôme/.test(requests.at(-1).messages[0].content), '| rien d’écrit', code() === before);
  const fits = () => panel.evaluate(() => { const c = document.querySelector('.proposal'); const b = [...c.querySelectorAll('.confirm-bar:not([hidden]) button')].filter((x) => x.offsetParent); return { over: [...c.querySelectorAll('*')].filter((n) => n.offsetParent && n.getBoundingClientRect().right > c.getBoundingClientRect().right + 1 && !n.closest('strong')).length, scroll: document.documentElement.scrollWidth > innerWidth, line: new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size }; });
  same('380 px : rien ne dépasse, boutons sur une ligne', await fits(), { over: 0, scroll: false, line: 1 });
  await panel.screenshot({ path: shot('code-380.png') }); await panel.setViewportSize({ width: 470, height: 900 });
  same('470 px : de même', await fits(), { over: 0, scroll: false, line: 1 });
  await panel.screenshot({ path: shot('code-470.png') });
  await panel.getByRole('button', { name: 'Discuter' }).click();
  verify('envoi impossible sans texte', await panel.locator('.p-reply .primary').isDisabled());
  await panel.fill('.p-reply textarea', 'Et si la quantité est nulle ?'); await panel.press('.p-reply textarea', 'Enter'); await answered(panel, 3);
  verify('remarque reçue par le modèle', /Et si la quantité est nulle/.test(requests.at(-1).messages.at(-1).content), '| rien d’écrit', code() === before);

  await send(panel, 'Propose encore'); await panel.waitForSelector('.proposal .patch');
  verify('la proposition discutée est rappelée au modèle', /à discuter[\s\S]*quantité est nulle/.test(JSON.stringify(requests.at(-1).messages)));
  await panel.getByRole('button', { name: 'Refuser' }).click(); await answered(panel, 4);
  verify('refusé : rien d’écrit', code() === before && /Refusé/.test(requests.at(-1).messages.at(-1).content));

  // Fichier changé pendant que la carte attend : pas écrasé.
  await send(panel, 'Propose'); await panel.waitForSelector('.proposal .patch');
  fs.appendFileSync(path.join(app, FILE), '// à moi\n');
  await panel.getByRole('button', { name: 'Appliquer' }).click(); await answered(panel, 5);
  verify('fichier modifié entre-temps : gardé', code() === `${before}// à moi\n`, '| dit au modèle', /a changé depuis la proposition/.test(requests.at(-1).messages.at(-1).content));
  await send(panel, 'Propose'); await panel.waitForSelector('.proposal .patch');
  await panel.getByRole('button', { name: 'Appliquer' }).click(); await answered(panel, 6);
  verify('appliqué', /quantite\.coerceAtLeast\(1\)/.test(code()) && /\/\/ à moi/.test(code()));

  // Compiler et tester : une carte la première fois, puis l'accord de la conversation ; publier demande toujours.
  const said = () => requests.at(-1).messages.at(-1).content;
  await send(panel, 'Teste'); await panel.waitForSelector('.confirm');
  same('commande montrée', await panel.locator('.confirm textarea').inputValue(), './gradlew :app:testDebugUnitTest');
  await panel.screenshot({ path: shot('code-run-card.png') });
  await panel.locator('.confirm .trust').click(); await answered(panel, 7);
  verify('tests lancés', /RÉUSSI[\s\S]*2 lancé/.test(said()), '| autorisation rappelée', /Compiler et essayer app/.test(await panel.textContent('#trust')));
  const code7 = code(); fs.writeFileSync(path.join(app, 'app/src/Main.kt'), '\n\nval x = ERREUR\n');
  await send(panel, 'Teste encore'); await answered(panel, 8);
  verify('sans seconde carte, erreur à sa ligne', /ÉCHEC[\s\S]*app\/src\/Main\.kt:3/.test(said()));
  await panel.locator('.proposal-kept.run.failed summary').click(); await panel.locator('.proposal-kept.run.failed').scrollIntoViewIfNeeded();
  await panel.setViewportSize({ width: 380, height: 900 }); await panel.screenshot({ path: shot('code-run.png') }); await panel.setViewportSize({ width: 470, height: 900 });
  fs.rmSync(path.join(app, 'app/src/Main.kt'));
  await send(panel, 'Journaux'); await answered(panel, 9);
  verify('journaux : plantage lu, jeton masqué, autre application absente', /panier vide/.test(said()) && !/abc123secret|privé/.test(said()));
  await send(panel, 'Publie'); await panel.waitForSelector('.confirm');
  verify('publier : carte malgré l’accord, sans « pour cette conversation »', !(await panel.locator('.confirm .trust').count())); await panel.click('.confirm-bar button:first-child'); await answered(panel, 10);
  await send(panel, 'Lent'); await panel.waitForFunction(() => /app:lent/.test(document.querySelector('.live-status')?.textContent || ''));
  verify('avancement affiché', true); await panel.click('#btn-send'); await answered(panel, 11);
  verify('arrêté pour de bon', await (async () => { for (let i = 0; i < 100; i++) { if (!execFileSync('sh', ['-c', `ps -eo args | grep "[g]radlew.*compileLent" | grep "${app}" || true`]).toString()) return true; await panel.waitForTimeout(50); } return false; })(), '| code intact', code() === code7);

  // Gardées sous les réponses, avec leur sort, après réouverture.
  const convId = await waitFor(sw, async () => (await chrome.storage.local.get('convIndex')).convIndex?.[0]);
  const again = await open(`sidepanel/sidepanel.html?conv=${convId}`); await again.setViewportSize({ width: 380, height: 900 });
  if (!await again.waitForSelector('.proposal-kept', { timeout: 4000 }).catch(() => null)) { await again.click('#btn-history'); await again.locator('#history-list .conv').first().click(); await again.waitForSelector('.proposal-kept'); }
  same('états gardés', (await again.locator('.proposal-kept small').allTextContents()).map((x) => x.replace(/ · .*/, '')), ['à discuter', 'refusée', 'non appliquée', 'appliquée', '2 tests OK', '1 erreur', 'arrêté']);
  await again.locator('.proposal-kept').first().locator('summary').click();
  verify('dépliée : remarque et différence', /Et si la quantité/.test(await again.locator('.proposal-kept').first().textContent()) && await again.locator('.proposal-kept').first().locator('.p-row.add').isVisible());
  await again.locator('.proposal-kept').first().scrollIntoViewIfNeeded(); await again.screenshot({ path: shot('code-kept.png') });
  await opt.bringToFront(); await opt.locator('#exp-code').scrollIntoViewIfNeeded(); await opt.screenshot({ path: shot('code-settings.png') });

  // Reprise sur un autre ordinateur : ce qui diffère est dit une fois, à l'utilisateur et au modèle, sans rouvrir le dépôt.
  const place = await sw.evaluate(async (id) => (await chrome.storage.local.get(`conv:${id}`))[`conv:${id}`].codeAt, convId);
  same('relevé gardé avec la conversation', place.map((r) => [r.name, r.branch, r.head.length, r.dirty > 0]), [['app', 'main', 40, true]]);
  await again.close(); await panel.goto('about:blank');
  await sw.evaluate(async (id) => {
    const k = `conv:${id}`; const { [k]: conv } = await chrome.storage.local.get(k);
    await chrome.storage.local.set({ codeDevice: 'autre', [k]: { ...conv, codeAt: [{ ...conv.codeAt[0], branch: 'panier', head: 'a'.repeat(40), dirty: 2 }] } });
  }, convId);
  const moved = await open(`sidepanel/sidepanel.html?conv=${convId}`); await moved.setViewportSize({ width: 380, height: 900 }); await moved.waitForSelector('.proposal-kept');
  const replies = await moved.locator('.msg.assistant .actions').count();
  await send(moved, 'On continue ?'); await answered(moved, replies + 1);
  const told = requests.at(-1).messages.findLast((m) => m.role === 'user').content;
  verify('état des lieux : donné au modèle', /AUTRE ordinateur[\s\S]*- app, branche ouverte ici : main : 2 fichiers modifiés mais pas committés sur l’autre ordinateur ; dernier commit \(aaaaaaa\) introuvable ici, sans doute pas envoyé ; branche panier absente ici/.test(told), told, '| sans chemin ni nom de fichier', !told.includes(projects) && !told.includes('Main.kt'));
  same('état des lieux : montré à l’utilisateur', await moved.locator('.msg.assistant .note').last().textContent(), /^Autre ordinateur\. app : 2 fichiers modifiés/);
  await moved.locator('.msg.assistant .note').last().scrollIntoViewIfNeeded(); await moved.screenshot({ path: shot('code-place-380.png') });
  await send(moved, 'Et ensuite ?'); await answered(moved, replies + 2);
  verify('une seule fois', !/État des lieux/.test(requests.at(-1).messages.findLast((m) => m.role === 'user').content)); await moved.close();

  // Par la CLI Copilot : la carte s'affiche, l'accord ou la remarque reviennent à l'agent dans le même tour.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, provider: 'copilot-cli' } }); });
  const cli = await open('sidepanel/sidepanel.html'); await cli.setViewportSize({ width: 470, height: 900 }); await cli.waitForSelector('#model option', { state: 'attached' });
  await cli.click('#btn-new'); await send(cli, 'CODE_CLI');
  await cli.locator('.confirm .primary', { hasText: 'Ouvrir' }).click(); await cli.waitForSelector('.proposal .patch');
  await cli.getByRole('button', { name: 'Appliquer' }).click(); await answered(cli, 1);
  verify('CLI : ouvert puis appliqué, outil long suivi', /code_open: Dépôt « app »[\s\S]*code_propose: Appliqué[\s\S]*code_app: patient/.test(await cli.locator('.msg.assistant .body').last().textContent()), '| écrit', fs.readFileSync(path.join(app, 'app/Main.kt'), 'utf8') === 'val total = 1\n');
  verify('aucune erreur de page', !errors.length, errors.join());
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
