// « Mes pages » : galerie des pages générées (pages à l'ancien format comprises), bouton du panneau,
// retouche d'une page existante par le modèle (list → read → update), « Retoucher avec Mia » pré-remplit la saisie.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:system-ui;margin:40px}h1{color:#6d3df5}</style></head><body><h1>${title}</h1>${body}</body></html>`;
const NEW_HTML = page('Budget vacances 2027', '<p id="v2">Version retouchée</p><label><input type="checkbox"> Réserver</label>');
const requests = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const call = (name, args) => [{ choices: [{ delta: { tool_calls: [{ index: 0, id: `c-${name}`, function: { name, arguments: JSON.stringify(args) } }] } }] }];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url !== '/v1/chat/completions') return res.end('x');
    const j = JSON.parse(body); requests.push(j);
    const tools = j.messages.filter((m) => m.role === 'tool');
    if (!tools.length) return sse(res, call('list_web_pages', { query: 'budget' }));
    const id = (tools[0].content.match(/\n([0-9a-f-]{36}) \|/) || [])[1];
    if (tools.length === 1) return sse(res, call('read_web_page', { id }));
    if (tools.length === 2) return sse(res, call('update_web_page', { id, html: NEW_HTML, title: 'Budget vacances 2027', description: 'Dépenses prévues et réservations' }));
    return sse(res, [{ choices: [{ delta: { content: tools.at(-1).content } }] }]);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('pages-gallery'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  // Pages à l'ancien format (sans description), comme avant la 1.61.
  const old = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Budget vacances', html: page('Budget vacances', '<label><input type="checkbox"> Billets</label><label><input type="checkbox"> Hôtel</label>'), createdAt: Date.now() - 86400000, updatedAt: Date.now() - 86400000, state: [true, false] },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Comparatif téléphones', html: page('Comparatif téléphones', '<table><tr><td>A</td><td>B</td></tr></table>'), createdAt: Date.now() - 3600000, updatedAt: Date.now() - 3600000, state: [] },
  ];
  await sw.evaluate(({ b, pages }) => chrome.storage.local.set({ pages, settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } } }), { b: base, pages: old });

  // 1. Le panneau montre « Mes pages » dès qu'une page existe.
  const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push('panel ' + e.message));
  await panel.setViewportSize({ width: 470, height: 760 });
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${win}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  check('bouton « Mes pages » affiché :', !(await panel.$eval('#btn-pages', (b) => b.hidden)));

  // 2. Galerie : les deux pages, vignettes rendues, recherche.
  const gallery = await ctx.newPage(); gallery.on('pageerror', (e) => errors.push('gallery ' + e.message));
  gallery.on('dialog', (d) => d.accept());
  await gallery.goto(`chrome-extension://${id}/viewer/pages.html`);
  await gallery.waitForSelector('.card');
  check('2 cartes :', (await gallery.$$('.card')).length === 2);
  check('compteur :', (await gallery.textContent('#count')) === '2 pages');
  await gallery.waitForFunction(() => document.querySelectorAll('.thumb iframe').length === 2);
  await gallery.waitForTimeout(500);
  const thumbs = gallery.frames().filter((f) => f.url().includes('sandbox.html'));
  const h1s = await Promise.all(thumbs.map((f) => f.textContent('h1').catch(() => '')));
  check(`vignettes rendues (${h1s.join(', ')}) :`, h1s.includes('Budget vacances') && h1s.includes('Comparatif téléphones'));
  await gallery.fill('#filter', 'telephone');
  const visible = await gallery.$$eval('.card:not([hidden]) .title', (e) => e.map((x) => x.textContent));
  check(`recherche sans accent → ${JSON.stringify(visible)} :`, visible.length === 1 && visible[0] === 'Comparatif téléphones');
  await gallery.fill('#filter', 'zzz');
  check('aucun résultat signalé :', await gallery.isVisible('#none'));
  await gallery.fill('#filter', '');

  // 3. Le modèle retrouve, lit et retouche la page : même identifiant, cases cochées conservées.
  await panel.fill('#input', 'Ajoute une ligne Réserver à ma page budget');
  await panel.press('#input', 'Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length && /mise à jour/.test(document.querySelector('.msg.assistant:not(.live)')?.textContent || ''), null, { timeout: 15000 });
  const names = requests[0].tools.map((t) => t.function.name);
  check('outils proposés (list/read/update) :', ['create_web_page', 'list_web_pages', 'read_web_page', 'update_web_page'].every((n) => names.includes(n)));
  check('consigne de retouche dans le prompt :', /update_web_page/.test(requests[0].messages[0].content));
  const readOut = requests[2].messages.filter((m) => m.role === 'tool')[1]?.content || '';
  check('read_web_page renvoie le HTML :', readOut.includes('<h1>Budget vacances</h1>'));
  const stored = (await sw.evaluate(() => chrome.storage.local.get('pages'))).pages;
  const budget = stored.find((p) => p.id === old[0].id);
  check('retouche : même id, nouveau HTML :', !!budget && budget.html === NEW_HTML && stored.length === 2);
  check('retouche : titre et description :', budget?.title === 'Budget vacances 2027' && budget?.summary === 'Dépenses prévues et réservations');
  check('retouche : cases conservées :', JSON.stringify(budget?.state) === '[true,false]');
  check('lien de la page dans la réponse :', await panel.$eval('.msg.assistant:not(.live) .body', (e) => !!e.querySelector(`a[href*="viewer.html?id=${'11111111'}"]`)));

  // 4. La galerie suit sans recharger.
  await gallery.waitForFunction(() => [...document.querySelectorAll('.card .title')].some((t) => t.textContent === 'Budget vacances 2027'), null, { timeout: 5000 }).catch(() => {});
  check('galerie à jour (titre, description) :', await gallery.evaluate(() => [...document.querySelectorAll('.card')].some((c) => c.querySelector('.title').textContent === 'Budget vacances 2027' && c.querySelector('.summary').textContent === 'Dépenses prévues et réservations')));
  await gallery.waitForTimeout(600);
  await gallery.screenshot({ path: shot('pages-gallery.png') });
  await gallery.setViewportSize({ width: 470, height: 760 });
  await gallery.waitForTimeout(200);
  check('470 px : rien ne déborde :', await gallery.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await gallery.screenshot({ path: shot('pages-gallery-470.png') });
  await gallery.setViewportSize({ width: 1000, height: 760 });

  // 5. Ouvrir une carte → visionneuse ; « Retoucher avec Mia » pré-remplit la demande sans l'envoyer.
  await gallery.click('.card >> nth=0');
  await gallery.waitForURL(/viewer\.html\?id=/);
  await gallery.waitForFunction(() => document.title !== 'Mia');
  check(`visionneuse ouverte (${await gallery.title()}) :`, (await gallery.title()) === 'Budget vacances 2027');
  const before = requests.length;
  await gallery.click('#edit');
  await panel.waitForFunction(() => document.getElementById('input').value.includes('Retouche'), null, { timeout: 5000 }).catch(() => {});
  const typed = await panel.inputValue('#input');
  check(`saisie du panneau pré-remplie (${typed}) :`, typed.includes('Budget vacances 2027') && typed.includes(old[0].id));
  await panel.waitForTimeout(300);
  check('   rien envoyé au modèle :', requests.length === before);
  check('lien « Mes pages » :', (await gallery.getAttribute('#all', 'href')) === 'pages.html');

  // 6. Supprimer depuis la visionneuse ramène à la galerie ; viewer.html sans id → galerie.
  await gallery.click('#delete');
  await gallery.waitForURL(/pages\.html/);
  await gallery.waitForSelector('.card');
  check('après suppression : 1 carte :', (await gallery.$$('.card')).length === 1);
  await gallery.goto(`chrome-extension://${id}/viewer/viewer.html`);
  await gallery.waitForURL(/pages\.html/);
  check('visionneuse sans id → galerie :', gallery.url().endsWith('/viewer/pages.html'));

  // 7. Plus aucune page : galerie vide, bouton du panneau masqué.
  await sw.evaluate(() => chrome.storage.local.set({ pages: [] }));
  await gallery.waitForSelector('#empty:not([hidden])');
  check('galerie vide : message affiché :', await gallery.isVisible('#empty'));
  await panel.waitForTimeout(200);
  check('bouton « Mes pages » masqué sans page :', await panel.$eval('#btn-pages', (b) => b.hidden));

  check('erreurs de page :', !errors.length || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
