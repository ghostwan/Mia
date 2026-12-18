// Agir dans les pages (expérimental) : éléments numérotés, saisie et liste sans validation, clic validé par une
// carte qui montre l'élément, refus du mot de passe, outils absents tant que l'option est décochée.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, shot } = require('../lib');
const results = [];
let script = [];
const FORM = `<title>Console</title><h1>Nouveau projet</h1>
<label>Nom du projet <input id="name"></label>
<label>Région <select id="region"><option value="">—</option><option value="eu">Europe</option><option value="us">États-Unis</option></select></label>
<label>Mot de passe <input id="pw" type="password"></label>
<button id="create" onclick="document.getElementById('out').textContent='Créé : '+document.getElementById('name').value+' / '+document.getElementById('region').value">Créer</button>
<p id="out"></p>
<iframe src="/cadre" style="width:400px;height:120px"></iframe>`;
const CADRE = `<title>Cadre</title><button id="add" onclick="document.getElementById('res').textContent='Ajouté'">Ajouter un niveau d'accès</button><p id="res"></p>`;
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const r = JSON.parse(body);
      const last = r.messages.at(-1);
      if (last.role === 'tool') results.push(last.content);
      const step = script.shift();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = step
        ? { tool_calls: [{ index: 0, id: `c${Math.random().toString(36).slice(2)}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] }
        : { content: 'Fait.' };
      res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      return res.end();
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(req.url === '/cadre' ? CADRE : FORM);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('page-actions'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const settings = (on) => sw.evaluate(([b, on]) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, experimental: { pageActions: on } }, panelMode: 'global' }), [base, on]);
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${id}/changelog/changelog.html`);
  const toolNames = () => ext.evaluate(async () => {
    const { getToolkit } = await import(chrome.runtime.getURL('lib/tools.js'));
    const { getSettings } = await import(chrome.runtime.getURL('lib/storage.js'));
    return (await getToolkit(await getSettings())).names;
  });

  await settings(false);
  check('option décochée : aucun outil d\'action :', !(await toolNames()).some((n) => n.startsWith('page_')));
  await settings(true);
  const names = await toolNames();
  check('option cochée : outils présents :', ['page_elements', 'page_click', 'page_fill', 'page_select', 'page_key', 'page_scroll'].every((n) => names.includes(n)));

  const page = await ctx.newPage(); await page.goto(`${base}/console`);
  const [{ id: tabId }] = await sw.evaluate(() => chrome.tabs.query({ url: '*://127.0.0.1/*' }));
  const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const send = async (text) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); };
  const done = (n) => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);

  script = [{ name: 'page_elements', args: { tab_id: tabId } }];
  await send('Liste'); await done(1);
  const list = results.at(-1);
  const ref = (label) => Number((list.match(new RegExp(`\\[(\\d+)\\][^\\n]*${label}`)) || [])[1]);
  check('éléments numérotés (champ, liste, mot de passe, bouton) :', ref('Nom du projet') > 0 && ref('Région') > 0 && /mot de passe/.test(list) && ref('Créer') > 0);

  script = [
    { name: 'page_fill', args: { tab_id: tabId, ref: ref('Nom du projet'), value: 'mia-sync' } },
    { name: 'page_select', args: { tab_id: tabId, ref: ref('Région'), value: 'Europe' } },
    { name: 'page_fill', args: { tab_id: tabId, ref: ref('Mot de passe'), value: 'secret' } },
    { name: 'page_click', args: { tab_id: tabId, ref: ref('Créer') } },
  ];
  await send('Crée le projet');
  await panel.waitForSelector('.confirm');
  const card = `${await panel.textContent('.confirm')} ${(await panel.$$eval('.confirm input', (e) => e.map((x) => x.value))).join(' | ')}`;
  console.log('   carte :', card.replace(/\s+/g, ' ').slice(0, 300));
  check('carte du clic : page et élément montrés :', /Cliquer/.test(card) && /bouton « Créer »/.test(card) && /Console/.test(card));
  check('saisie et liste faites sans validation :', (await page.inputValue('#name')) === 'mia-sync' && (await page.inputValue('#region')) === 'eu');
  check('mot de passe jamais saisi :', (await page.inputValue('#pw')) === '' && results.some((r) => /mot de passe : Mia n'y écrit jamais/.test(r)));
  const steps = await panel.$$eval('.msg', (e) => e.map((x) => x.textContent).join(' '));
  check('étapes nommées, mot de passe masqué :', /Saisie dans champ text « Nom du projet »|Saisie dans .*Nom du projet/.test(steps) && !steps.includes('secret') && /Saisie refusée/.test(steps));
  check('rien cliqué avant validation :', (await page.textContent('#out')) === '');
  check('carte : bouton « faire confiance » au site :', /faire confiance à 127\.0\.0\.1/.test(await panel.textContent('.confirm .trust')));
  await panel.setViewportSize({ width: 380, height: 800 });
  check('380 px : carte sans débordement :', await panel.$eval('.confirm', (c) => c.scrollWidth <= c.clientWidth + 1));
  await panel.screenshot({ path: shot('page-actions-carte.png') });
  await panel.click('.confirm .trust');
  await done(2);
  check('pastille de confiance affichée :', /Autorisé : Clics sur 127\.0\.0\.1/.test(await panel.textContent('#trust')));
  check('clic fait après validation :', (await page.textContent('#out')) === 'Créé : mia-sync / eu');

  // Élément dans un cadre (comme le contenu de la console Google) : numéro « cadre.élément ».
  const frameRef = (list.match(/\[(\d+\.\d+)\][^\n]*Ajouter un niveau d'accès/) || [])[1];
  check(`cadre listé (${frameRef}) :`, !!frameRef && /Cadre \d+ \(http/.test(list));
  script = [{ name: 'page_click', args: { tab_id: tabId, ref: frameRef } }];
  await send('Ajoute le niveau'); await done(3);
  check('site de confiance : clic sans carte, étape signalée :', !(await panel.$('.confirm')) && /Clic sur .*Ajouter un niveau d'accès.*\(autorisé : 127\.0\.0\.1\)/.test(await panel.$$eval('.msg.assistant .step', (e) => e.map((x) => x.textContent).join(' '))));
  const frame = page.frames().find((f) => f.url().endsWith('/cadre'));
  check('clic dans le cadre fait :', (await frame.textContent('#res')) === 'Ajouté');

  script = [{ name: 'page_click', args: { tab_id: tabId, ref: 999 } }];
  // Confiance retirée par la pastille : la carte revient.
  await panel.click('#trust button');
  check('pastille retirée :', await panel.$eval('#trust', (e) => e.hidden));
  await send('Clique 999'); await panel.waitForSelector('.confirm'); await panel.click('.confirm .primary'); await done(4);
  check('élément disparu : relire la page :', /introuvable.*page_elements/.test(results.at(-1)));
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
