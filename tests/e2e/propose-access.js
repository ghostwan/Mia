// Proposer un site ou un outil manquant (expérimental) : outils absents par défaut et hors du chat, carte avec la raison,
// refus, accord limité au site et à la conversation, pastille qui le retire, page de connexion, fonction activée.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, shot } = require('../lib');
const results = [];
let script = [];
let offered = [];
const SHOP = '<title>Mes commandes</title><h1>Commande 4521 : livrée le 18 décembre</h1><label>Note <input id="note"></label><button id="go" onclick="document.title=\'Envoyé\'">Envoyer</button>';
const LOGIN = '<title>Connexion</title><label>Mot de passe <input type="password"></label>';
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const r = JSON.parse(body);
      offered = (r.tools || []).map((t) => t.function.name);
      if (r.messages.at(-1).role === 'tool') results.push(r.messages.at(-1).content);
      let step = script.shift();
      if (typeof step === 'function') step = step();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = step ? { tool_calls: [{ index: 0, id: `c${Math.random().toString(36).slice(2)}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] } : { content: 'Fait.' };
      res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      return res.end();
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(req.url === '/compte' ? LOGIN : SHOP);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('propose-access'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, features: { todo: false }, experimental: {} }, panelMode: 'global' }), base);
  const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.setViewportSize({ width: 380, height: 800 });
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  let n = 0;
  const send = async (text) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); };
  const done = () => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, ++n);
  const tabs = () => sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => ({ id: t.id, url: t.url || t.pendingUrl, active: t.active })));
  const shopTab = async () => (await tabs()).find((t) => t.url.endsWith('/commandes'));

  await send('Bonjour'); await done();
  check('désactivé par défaut : aucun outil :', offered.length > 0 && !offered.some((t) => /^(propose_|page_)/.test(t)));

  // Activation par la case des réglages.
  const opts = await ctx.newPage(); await opts.goto(`chrome-extension://${id}/options/options.html#perso`);
  await opts.waitForSelector('#exp-propose-access', { state: 'visible' });
  check('case décochée par défaut :', !(await opts.isChecked('#exp-propose-access')));
  await opts.check('#exp-propose-access');
  await opts.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings.experimental?.proposeAccess === true);
  const outside = await opts.evaluate(async () => {
    const { getToolkit } = await import(chrome.runtime.getURL('lib/tools.js')); const { getSettings } = await import(chrome.runtime.getURL('lib/storage.js'));
    return (await getToolkit(await getSettings())).names;
  });
  check('hors du chat (routines, tableau de bord) : rien :', !outside.some((t) => /^(propose_|page_)/.test(t)));
  await opts.close();

  // Refus : rien ne s'ouvre.
  const ask = { name: 'propose_access', args: { url: `${base}/commandes`, reason: 'Vos commandes ne sont visibles que dans votre compte.' } };
  script = [ask];
  await send('Où est ma commande ?'); await panel.waitForSelector('.confirm');
  const card = `${await panel.textContent('.confirm')} ${(await panel.$$eval('.confirm input', (e) => e.map((x) => x.value))).join(' | ')}`;
  check('carte : site, raison, adresse, Refuser / Autoriser :', /accéder à 127\.0\.0\.1/.test(card) && /visibles que dans votre compte/.test(card) && card.includes('/commandes') && /Refuser.*Autoriser/.test(card));
  check('rien d\'ouvert avant l\'accord :', !(await shopTab()));
  check('380 px : sans débordement :', await panel.$eval('.confirm', (c) => c.scrollWidth <= c.clientWidth + 1));
  await panel.click('.confirm-bar button:not(.primary)'); await done();
  check('refus transmis, rien d\'ouvert :', /Refusé par l'utilisateur/.test(results.at(-1)) && !(await shopTab()));

  // Sans accord, les actions dans la page sont refusées, sans carte.
  const other = await ctx.newPage(); await other.goto(`${base.replace('127.0.0.1', 'localhost')}/autre`);
  const otherId = (await tabs()).find((t) => t.url.endsWith('/autre')).id;
  await panel.bringToFront();
  script = [{ name: 'page_fill', args: { tab_id: otherId, ref: '1', value: 'x' } }];
  await send('Remplis'); await done();
  check('site non accordé : action refusée :', /pas d'accord pour agir sur localhost/.test(results.at(-1)));

  // Accord : page lue en arrière-plan, action possible, clic toujours validé.
  script = [ask];
  await send('Finalement oui'); await panel.waitForSelector('.confirm');
  await panel.click('.confirm .primary'); await done();
  const shop = await shopTab();
  check('accord : page lue, onglet en arrière-plan :', /Commande 4521/.test(results.at(-1)) && shop && !shop.active);
  check('pastille de l\'accord :', /Accès à 127\.0\.0\.1/.test(await panel.textContent('#trust')));
  script = [{ name: 'page_elements', args: { tab_id: shop.id } }];
  await send('Liste'); await done();
  const ref = (l) => (results.at(-1).match(new RegExp(`\\[(\\d+)\\][^\\n]*${l}`)) || [])[1];
  const [note, go] = [ref('Note'), ref('Envoyer')];
  script = [{ name: 'page_fill', args: { tab_id: shop.id, ref: note, value: 'Merci' } }, { name: 'page_click', args: { tab_id: shop.id, ref: go } }];
  await send('Envoie'); await panel.waitForSelector('.confirm');
  const page = ctx.pages().find((p) => p.url().endsWith('/commandes'));
  check('champ rempli, clic encore soumis à validation :', (await page.inputValue('#note')) === 'Merci' && (await page.title()) === 'Mes commandes');
  await panel.click('.confirm .primary'); await done();
  check('clic fait après validation :', (await page.title()) === 'Envoyé');
  script = [{ name: 'page_elements', args: { tab_id: otherId } }];
  await send('Et l\'autre site ?'); await done();
  check('accord limité à ce site :', /pas d'accord/.test(results.at(-1)));

  // Page de connexion : affichée, la main à l'utilisateur ; site déjà accordé, donc sans nouvelle carte.
  script = [{ name: 'propose_access', args: { url: `${base}/compte`, reason: 'Votre compte.' } }];
  await send('Mon compte'); await done();
  check('connexion demandée : onglet affiché :', /demande de se connecter/.test(results.at(-1)) && (await tabs()).find((t) => t.url.endsWith('/compte')).active);
  await panel.bringToFront();
  await panel.click('#trust button');
  script = [{ name: 'page_elements', args: { tab_id: shop.id } }];
  await send('Relis'); await done();
  check('pastille retirée : accès retiré :', /pas d'accord/.test(results.at(-1)));

  // Fonction de Mia désactivée : activée sur place après accord, offerte au message suivant.
  script = [{ name: 'propose_tool', args: { tool: 'todo', reason: 'Pour garder ce rappel après cette conversation.' } }];
  await send('Rappelle-moi'); await panel.waitForSelector('.confirm');
  check('carte de l\'outil :', /Activer « To-do list »/.test(await panel.textContent('.confirm')) && !offered.includes('todo_add'));
  await panel.click('.confirm .primary'); await done();
  await panel.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings.features?.todo === true);
  await send('continue'); await done();
  check('outils présents au message suivant :', offered.includes('todo_add'));

  // Service à régler : les réglages s'ouvrent.
  script = [{ name: 'propose_tool', args: { tool: 'jira', reason: 'Pour lire vos tickets.' } }];
  await send('Mes tickets'); await panel.waitForSelector('.confirm'); await panel.click('.confirm .primary'); await done();
  check('réglages ouverts :', (await tabs()).some((t) => t.url.includes('options.html#services')));

  // Captures à la fin (elles retirent le focus).
  await panel.bringToFront();
  script = [{ name: 'propose_access', args: { url: 'https://www.exemple.fr/mon-compte/commandes', reason: 'Le suivi de votre colis n\'est visible que dans votre compte client.' } }];
  await send('Où est mon colis ?'); await panel.waitForSelector('.confirm');
  await panel.waitForTimeout(600);
  check('carte entièrement en vue :', await panel.$eval('.confirm-bar', (e) => e.getBoundingClientRect().bottom <= document.querySelector('#input').getBoundingClientRect().top));
  await panel.screenshot({ path: shot('propose-access-380.png') });
  await panel.setViewportSize({ width: 470, height: 800 });
  await panel.screenshot({ path: shot('propose-access-470.png') });
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
