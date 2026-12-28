// Mode auto (« Piloter cet onglet ») : après un clic sur le bouton de la carte, saisies, choix, clics et navigation passent
// sans carte dans cet onglet ; suppression, sortie du site, cadre d'un autre site et autre onglet reviennent à la carte.
const http = require('http');
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const results = [];
let script = [];
let said = 0; // réponses finales du modèle
const PAGE = () => `<title>Boutique</title><h1>Fiche</h1><label>Titre <input id="t"></label>
<label>État <select id="s"><option>Brouillon</option><option>Relu</option></select></label><label>Mot de passe <input id="pw" type="password"></label>
<button onclick="out.textContent+='[suite]'">Suite</button><button onclick="out.textContent+='[supprimé]'">Supprimer la fiche</button>
<a href="http://autre.exemple/">Partenaire</a><p id="out"></p>
<iframe src="http://autre.exemple/cadre" style="width:300px;height:80px"></iframe>`;
const srv = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock-1"}]}'); }
    if (req.url === '/v1/chat/completions') {
      const last = JSON.parse(body).messages.at(-1);
      if (last.role === 'tool') results.push(last.content);
      const s = script.shift();
      if (!s) said += 1;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = s ? { tool_calls: [].concat(s).map((c, index) => ({ index, id: `c${Math.random().toString(36).slice(2)}`, function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : { content: 'Fait.' };
      return res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (req.url === '/cadre') return res.end('<button onclick="document.title=\'x\';this.textContent=\'touché\'">Option du cadre</button>');
    res.end(PAGE());
  });
});
(async () => {
  await new Promise((r) => { srv.listen(0, '127.0.0.1', r); });
  const { port } = srv.address();
  const ctx = await chromium.launchPersistentContext(tmp('page-pilot'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server',
    `--host-resolver-rules=MAP boutique.exemple 127.0.0.1:${port}, MAP autre.exemple 127.0.0.1:${port}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((p) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${p}/v1` }, model: { custom: 'mock-1' }, experimental: { pageActions: true } }, panelMode: 'global' }), port);
  const page = await ctx.newPage(); await page.goto('http://boutique.exemple/fiche');
  const two = await ctx.newPage(); await two.goto('http://boutique.exemple/autre-onglet');
  const tabs = await sw.evaluate(() => chrome.tabs.query({}));
  const tab_id = tabs.find((t) => t.url.endsWith('/fiche')).id; const other = tabs.find((t) => t.url.endsWith('/autre-onglet')).id;
  const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.setViewportSize({ width: 380, height: 800 });
  panel.setDefaultTimeout(8000);
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  let n = 0;
  const send = async (t) => { n += 1; await panel.fill('#input', t); await panel.press('#input', 'Enter'); };
  // Fin de la réponse (le modèle a tout dit et rien n'est en cours), ou carte : ce qui arrive en premier.
  const next = async () => {
    for (const end = Date.now() + 15000; Date.now() < end; await panel.waitForTimeout(50)) {
      if (await panel.$('.confirm')) return true;
      if (said >= n && !(await panel.$('.msg.live'))) return false;
    }
    await panel.screenshot({ path: shot('page-pilot-bloque.png') });
    throw new Error('ni carte ni fin de réponse');
  };
  const note = () => panel.textContent('.confirm .note');
  const refuse = async () => { await panel.click('.confirm-bar button:not(.primary):not(.trust)'); await next(); };
  const out = () => page.textContent('#out');
  const list = async (id) => { script = [{ name: 'page_elements', args: { tab_id: id } }]; await send('Liste'); await next(); const l = results.at(-1); return (label) => (l.match(new RegExp(`\\[([\\d.]+)\\][^\\n]*${label}`)) || [])[1]; };
  const act = (name, args, id = tab_id) => ({ name, args: { tab_id: id, ...args } });

  let ref = await list(tab_id);
  script = [[act('page_fill', { ref: ref('Titre'), value: 'Un' }), act('page_select', { ref: ref('État'), value: 'Relu' }), act('page_click', { ref: ref('Suite') }), act('page_click', { ref: ref('Suite') })]];
  await send('Remplis');
  verify('site non fiable : la saisie est soumise à validation, avec « piloter cet onglet »', await next() && /piloter cet onglet/.test(await panel.textContent('.confirm .pilot')) && (await page.inputValue('#t')) === '');
  verify('380 px : sans débordement', await panel.$eval('.confirm', (c) => c.scrollWidth <= c.clientWidth + 1));
  await panel.screenshot({ path: shot('page-pilot-carte.png') });
  await panel.click('.confirm .pilot');
  verify('un clic : saisie, choix et clics suivants sans carte', !(await next()) && (await page.inputValue('#t')) === 'Un' && (await page.inputValue('#s')) === 'Relu' && (await out()) === '[suite][suite]', await out());
  verify('pastille du mode auto, étapes signalées', /Mode auto : boutique\.exemple/.test(await panel.textContent('#trust')) && /autorisé : mode auto/.test(await panel.textContent('.msg.assistant:last-of-type, #messages')));
  verify('pastille : nom du site en entier à 380 px', await panel.$eval('#trust .label', (e) => e.scrollWidth <= e.clientWidth + 1));
  await panel.screenshot({ path: shot('page-pilot-auto.png') });

  script = [act('page_fill', { ref: ref('Mot de passe'), value: 'secret' })];
  await send('Mot de passe'); await next();
  verify('mot de passe jamais saisi', (await page.inputValue('#pw')) === '' && /n'y écrit jamais/.test(results.at(-1)));

  script = [act('page_click', { ref: ref('Supprimer') })];
  await send('Supprime');
  const asked = await next();
  verify('suppression : carte, mode auto en pause, sans second bouton', asked && /en pause.*difficile à annuler/.test(await note()) && !(await panel.$('.confirm .pilot')) && !/supprimé/.test(await out()), asked ? await note() : results.at(-1));
  await refuse();
  script = [act('page_click', { ref: ref('Partenaire') })];
  await send('Partenaire');
  verify('lien vers un autre site : carte', await next() && /hors du site/.test(await note())); await refuse();
  script = [act('page_click', { ref: ref('Option du cadre') })];
  await send('Cadre');
  verify('cadre d’un autre site : carte', await next() && /cadre/.test(await note())); await refuse();

  const ref2 = await list(other);
  script = [act('page_click', { ref: ref2('Suite') }, other)];
  await send('Autre onglet');
  verify('autre onglet du même site : carte', await next() && !/en pause/.test(await note())); await refuse();

  script = [act('navigate_tab', { url: 'http://boutique.exemple/page2' })];
  await send('Page 2');
  verify('navigation sur le site : sans carte', !(await next()) && page.url().endsWith('/page2'));
  script = [act('navigate_tab', { url: 'http://autre.exemple/x' })];
  await send('Ailleurs');
  verify('navigation hors du site : carte', await next() && page.url().endsWith('/page2')); await refuse();

  // L'onglet a quitté le site (l'utilisateur, une redirection) : plus rien ne passe sans carte.
  await page.goto('http://autre.exemple/fiche'); ref = await list(tab_id);
  script = [act('page_click', { ref: ref('Suite') })];
  await send('Suite');
  verify('onglet parti sur un autre site : carte', await next() && /n’est plus sur boutique\.exemple/.test(await note()) && (await out()) === ''); await refuse();

  await page.goto('http://boutique.exemple/fiche'); ref = await list(tab_id);
  await panel.click('#trust button');
  script = [act('page_click', { ref: ref('Suite') })];
  await send('Encore');
  verify('pastille retirée : la carte revient', await next());
  // Page modifiée pendant que la carte attend : l'élément montré n'est plus là, rien n'est cliqué, même en mode auto.
  await page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Suite').textContent = 'Tout vider'; });
  await panel.click('.confirm .pilot'); await next();
  verify('élément changé depuis la carte : rien n’est cliqué', (await out()) === '' && /a changé/.test(results.at(-1)));
  verify('aucune erreur de page', !errors.length, errors.join(' '));
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
