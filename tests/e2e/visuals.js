// Visuels dans les réponses : graphique, dessin (isolé), extrait vérifié d'un onglet et d'un document joint, capture d'un
// tableau d'un onglet en arrière-plan, image générée après validation ; réglages, copie, réaffichage, 380 et 470 px.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

const CHART = { type: 'barres', titre: 'Temps de démarrage par version', unite: 'ms', categories: ['5.0', '5.1', '5.2', '5.3'], series: [{ nom: 'Android', valeurs: [820, 760, 610, 540] }, { nom: 'iOS', valeurs: [640, 600, 590, 480] }], source: 'tableau de bord' };
const ROWS = { type: 'barres', titre: 'Causes de crash', categories: ['Mémoire insuffisante au lancement', 'Réseau indisponible', 'Permission refusée par l\'utilisateur'], series: [{ valeurs: [42, 27, 9] }] };
const LINE = { type: 'courbe', titre: 'Utilisateurs actifs', categories: Array.from({ length: 30 }, (_, i) => `${i + 1}/11`), series: [{ nom: 'Actifs', valeurs: Array.from({ length: 30 }, (_, i) => 12000 + Math.round(3000 * Math.sin(i / 4)) + i * 120) }] };
const PIE = { type: 'secteurs', titre: 'Répartition des tickets', categories: ['Bug', 'Évolution', 'Dette technique'], series: [{ valeurs: [48, 32, 20] }] };
const fence = (kind, body) => `\`\`\`${kind}\n${typeof body === 'string' ? body : JSON.stringify(body)}\n\`\`\``;
const SVG = '<svg viewBox="0 0 720 220"><title>Flux de connexion</title><rect x="20" y="60" width="180" height="90" rx="12" fill="#ede7fe" stroke="#6d3df5"/><text x="110" y="112" text-anchor="middle" font-size="22">Appli & SDK</text><path d="M200 105h140" stroke="#444" stroke-width="3"/><rect x="340" y="60" width="180" height="90" rx="12" fill="#e2f6ee" stroke="#0f9d76"/><text x="430" y="112" text-anchor="middle" font-size="22">Serveur</text><image href="BASE/fuite.png" width="9" height="9"/><script>window.pwned = 1</script></svg>';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PAGE = `<!doctype html><meta charset="utf-8"><title>Conditions générales</title><body style="font:16px sans-serif;margin:40px">
<h1>Conditions</h1><p>Le client peut résilier «&nbsp;à tout moment&nbsp;»,<br>sous réserve d’un préavis de 30 jours.</p><div style="height:2200px"></div>
<h2>Tarifs</h2><table border="1" cellpadding="12" style="background:#ffe08a"><tr><th>Offre</th><th>Prix</th></tr><tr><td>Essentielle</td><td>9 €</td></tr></table><div style="height:1500px"></div>`;

let base, turns = [], offered = [], leaks = 0, system = '';
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  if (req.url === '/cgu') { res.setHeader('content-type', 'text/html'); return res.end(PAGE); }
  if (req.url === '/fuite.png') { leaks++; return res.end(); }
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); return res.end(); }
    const body = JSON.parse(raw);
    offered = (body.tools || []).map((t) => t.function.name); system = body.messages[0].content;
    const next = turns.shift();
    const delta = typeof next === 'function' ? next(body.messages.at(-1).content) : next;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: typeof delta === 'string' ? { content: delta } : { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: delta.tool, arguments: JSON.stringify(delta.args) } }] } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('visuals'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    // Réglages d'avant les visuels : pas de champ `visuals` ni `images`.
    await sw.evaluate((url) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${url}/v1` }, model: { custom: 'mock' } }, panelMode: 'global' }), base);
    const page = await ctx.newPage(); await page.goto(`${base}/cgu`);
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 900 });
    await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await p.waitForSelector('#model option', { state: 'attached' });
    let n = 0;
    const ask = async (text, ...replies) => { turns = replies; await p.fill('#input', text); await p.press('#input', 'Enter'); };
    const done = () => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, ++n);
    const last = '.msg.assistant:last-of-type';
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.visual, .visual *')].every((x) => x.closest('pre, .table-wrap') || x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) && document.documentElement.scrollWidth <= document.documentElement.clientWidth);

    await ask('Graphiques', [fence('graphique', CHART), fence('graphique', ROWS), fence('graphique', LINE), fence('graphique', PIE)].join('\n\n'));
    await done();
    verify('outils proposés dans le chat (réglages anciens) :', offered.includes('show_excerpt') && offered.includes('show_capture'), '| pas d\'image sans réglage :', !offered.includes('generate_image'), '| consigne :', system.includes('```graphique'));
    same('quatre graphiques', await p.locator(`${last} .visual-plot > svg`).count(), 4);
    verify('380 px : rien ne déborde :', await inside());
    // Aucun texte du graphique hors de son cadre.
    const spill = () => p.$$eval('.visual-plot > svg', (all) => all.flatMap((s) => { const b = s.getBoundingClientRect(); return [...s.querySelectorAll('text')].filter((t) => { const r = t.getBoundingClientRect(); return r.left < b.left - 1.5 || r.right > b.right + 1.5; }).map((t) => t.textContent); }));
    same('380 px : textes dans le cadre', await spill(), []);
    const plot = p.locator(`${last} .visual-plot`).first();
    await plot.locator('.viz-hit').nth(2).hover();
    same('survol : valeurs de la catégorie', await plot.locator('.visual-tip').innerText().then((t) => t.replace(/\s+/g, ' ')), '5.2 Android 610 ms iOS 590 ms');
    await p.locator(`${last} [title="Voir les données"]`).first().click();
    same('données en tableau', await p.locator(`${last} .visual-data tr`).nth(1).innerText().then((t) => t.replace(/\s+/g, ' ').trim()), '5.0 820 ms 640 ms');
    await p.locator(`${last} [title="Voir les données"]`).first().click();
    const [file] = await Promise.all([p.waitForEvent('download'), p.locator(`${last} [title="Télécharger l'image"]`).first().click()]);
    const png = require('node:fs').readFileSync(await file.path());
    verify('téléchargement en PNG :', file.suggestedFilename() === 'temps-de-demarrage-par-version.png' && png.readUInt32BE(16) > 600 && png.length > 5000);
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('visuals-graph-380.png') });
    await p.setViewportSize({ width: 470, height: 1500 }); await p.waitForTimeout(200);
    same('470 px : redessiné, textes dans le cadre', await spill(), []);
    verify('470 px : à la largeur du panneau :', await plot.locator('svg').evaluate((s) => Math.abs(s.getBoundingClientRect().width - s.parentElement.clientWidth) < 3 && +s.getAttribute('width') > 380));
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('visuals-graph-470.png') });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: shot('visuals-graph-sombre.png') }); await p.emulateMedia({ colorScheme: 'light' });

    await ask('Dessin', `Voici :\n\n${fence('svg', SVG.replace('BASE', base))}\n\n${fence('graphique', '{oups')}`);
    await done();
    const img = p.locator(`${last} .visual-pic img`);
    await p.waitForFunction((s) => document.querySelector(`${s} .visual-pic img`)?.naturalWidth > 0, last);
    verify('dessin : une image, jamais du SVG dans la page :', (await img.getAttribute('src')).startsWith('data:image/svg+xml'), '| ni script ni chargement :', await p.evaluate(() => window.pwned === undefined) && leaks === 0);
    same('titre du dessin', await p.locator(`${last} .visual-label`).first().innerText(), 'Flux de connexion');
    same('graphique illisible : dit, avec son contenu', await p.locator(`${last} .visual.failed`).innerText().then((t) => t.replace(/\s+/g, ' ')), 'Visuel impossible à afficher : description illisible. {oups');
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('visuals-dessin-470.png') });
    await p.click(`${last} .visual-pic`);
    verify('agrandi, puis refermé :', await p.locator('dialog.visual-zoom').isVisible());
    await p.click('dialog.visual-zoom'); await p.waitForSelector('dialog.visual-zoom', { state: 'detached' });

    // Extrait : refusé s'il n'est pas dans la page, puis montré tel qu'il y est écrit.
    let said = '';
    const place = (result) => { said = result; return `D'après la page :\n\n${/!\[.*\)/.exec(result)?.[0]}\n\nSoit un mois.`; };
    await ask('Que dit la page ?', { tool: 'show_excerpt', args: { url: `${base}/cgu`, quote: 'résiliation gratuite et immédiate' } },
      (r) => { said = r; return { tool: 'show_excerpt', args: { url: `${base}/cgu`, quote: 'le client peut résilier "à tout moment", sous réserve d\'un préavis de 30 jours' } }; }, place);
    await done();
    const quoted = p.locator(`${last} .visual.excerpt`);
    same('extrait : texte de la source', await quoted.locator('.visual-quote').innerText().then((t) => t.replace(/\s+/g, ' ')), 'Le client peut résilier « à tout moment », sous réserve d’un préavis de 30 jours');
    verify('lien vers le passage :', (await quoted.locator('a').getAttribute('href')).startsWith(`${base}/cgu#:~:text=Le%20client`), '| placé entre les phrases :', /D'après.*Conditions générales.*Soit un mois/s.test(await p.locator(`${last} .body`).innerText()));

    // Document joint, et visuel non placé par le modèle : ajouté à la fin.
    await p.setInputFiles('#file', { name: 'contrat.txt', mimeType: 'text/plain', buffer: Buffer.from('Clause 7 : la garantie court sur vingt-quatre mois à compter de la livraison.') });
    await p.waitForSelector('#chips .chip');
    // Affichage en retard (onglet chargé, panneau caché) : il ne doit pas effacer ce qui a été ajouté à la fin de la réponse.
    await p.evaluate(() => { const raf = window.requestAnimationFrame; window.late = 0; window.requestAnimationFrame = (f) => { window.late++; return setTimeout(() => { window.late--; f(performance.now()); }, 500); }; window.normalFrames = () => { window.requestAnimationFrame = raf; }; });
    await ask('Et le contrat ?', { tool: 'show_excerpt', args: { file: 'contrat.txt', quote: 'la garantie court sur vingt-quatre mois' } }, 'Deux ans.');
    await done();
    await p.waitForFunction(() => !window.late, null, { polling: 50 }); await p.evaluate(() => window.normalFrames());
    verify('document joint :', (await p.locator(`${last} .visual.excerpt`).innerText()).includes('la garantie court sur vingt-quatre mois'), '| sans lien :', await p.locator(`${last} .visual.excerpt a`).count() === 0);

    // Capture du tableau, plus bas dans un onglet en arrière-plan.
    await page.setViewportSize({ width: 470, height: 900 }); await p.setViewportSize({ width: 470, height: 900 }); // même fenêtre : même échelle de capture
    await page.evaluate(() => scrollTo(0, 100));
    const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, `${base}/cgu`);
    await p.bringToFront();
    await ask('Montre les tarifs', { tool: 'show_capture', args: { tab_id: tabId, quote: 'Essentielle', zone: 'tableau', title: 'Grille des tarifs' } }, place);
    await done();
    same('fil redessiné : les deux extraits sont toujours là', await p.locator('.visual.excerpt').count(), 2);
    const cap = p.locator(`${last} .visual.capture img`);
    await cap.waitFor();
    require('node:fs').writeFileSync(shot('visuals-capture.webp'), Buffer.from((await cap.getAttribute('src')).split(',')[1], 'base64'));
    const seen = await cap.evaluate(async (i) => { await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return { w: c.width, h: c.height, px: [...g.getImageData(Math.round(c.width / 2), Math.round(c.height / 2) + 6, 1, 1).data] }; });
    verify('capture : le tableau seul :', seen.w < 400 && seen.h < 200 && seen.px[0] > 240 && seen.px[2] < 170, JSON.stringify(seen));
    same('page remise à sa place', await page.evaluate(() => scrollY), 100);
    same('onglet de Mia toujours affiché', await sw.evaluate(async () => (await chrome.tabs.query({ active: true })).map((t) => t.url.includes('sidepanel'))), [true]);
    await p.setViewportSize({ width: 380, height: 1100 }); verify('380 px : rien ne déborde :', await inside());
    await p.$eval('#messages', (m) => { m.scrollTop = m.scrollHeight; }); await p.screenshot({ path: shot('visuals-extraits-380.png') });

    // Images : réglage, carte de validation (description corrigible), puis image dans la réponse.
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${id}/options/options.html#model`);
    verify('images décochées par défaut :', !(await opt.isChecked('#images-on')) && await opt.isHidden('#images-key'));
    await opt.check('#images-on'); await opt.fill('#images-key', 'cle-test'); await opt.locator('#images-key').blur();
    await opt.screenshot({ path: shot('visuals-reglages.png'), fullPage: true });
    const stored = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
    const im = (await stored()).images; same('réglage gardé', [im.enabled, im.service, im.apiKey, im.model], [true, 'gemini', 'cle-test', '']);
    const sent = [];
    await ctx.route('https://generativelanguage.googleapis.com/**', (r) => {
      const q = r.request(); sent.push([q.method(), new URL(q.url()).pathname, q.headers()['x-goog-api-key'], q.postDataJSON()]);
      return r.fulfill({ json: q.method() === 'GET' ? { models: [{ name: 'models/gemini-nano-banana-2.1', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] }] } : { candidates: [{ content: { parts: [{ text: 'Voilà' }, { inlineData: { mimeType: 'image/png', data: PNG } }] } }] } });
    });
    await p.bringToFront();
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).images.enabled; });
    await ask('Une image de phare', { tool: 'generate_image', args: { prompt: 'Un phare breton', format: 'paysage', title: 'Phare' } }, place);
    await p.waitForSelector('.confirm');
    verify('rien ne part avant l\'accord :', sent.every(([m]) => m === 'GET'), '| service et modèle affichés :', (await p.locator('.confirm input').inputValue()) === 'Google Gemini · gemini-nano-banana-2.1');
    await p.fill('.confirm textarea', 'Un phare breton au crépuscule'); await p.screenshot({ path: shot('visuals-carte-380.png') });
    await p.click('.confirm .primary'); await done();
    same('demande envoyée', sent.at(-1), ['POST', '/v1beta/models/gemini-nano-banana-2.1:generateContent', 'cle-test', { contents: [{ parts: [{ text: 'Un phare breton au crépuscule' }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '3:2' } } }]);
    verify('image dans la réponse :', await p.locator(`${last} .visual.image img`).getAttribute('src').then((s) => /^data:image\/(png|webp);base64,/.test(s)), '| le modèle ne reçoit pas l\'image :', !said.includes('base64'));

    // Conversation rouverte : tout est encore là. Copie : ni repère ni description technique.
    await p.evaluate(() => { window.copied = null; navigator.clipboard.write = async (items) => { window.copied = await (await items[0].getType('text/plain')).text(); }; });
    await p.locator('.msg.assistant .actions .copy').nth(0).click(); await p.waitForFunction(() => window.copied);
    verify('copie : le graphique en tableau :', await p.evaluate(() => window.copied.includes('| 5.2 | 610\u00a0ms | 590\u00a0ms |') && !window.copied.includes('```')));
    await p.reload(); await p.waitForSelector('#model option', { state: 'attached' });
    const conv = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations[0]);
    same('visuels gardés avec les réponses', conv.messages.filter((m) => m.visuals).map((m) => Object.values(m.visuals)[0].kind), ['excerpt', 'excerpt', 'capture', 'image']);

    // Réglage décoché : plus d'outils ni de consigne.
    await opt.bringToFront(); await opt.click('text=Personnalisation'); await opt.uncheck('#visuals');
    await p.bringToFront(); await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).visuals === false; });
    await ask('Encore', 'Oui.'); await p.waitForFunction(() => [...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.textContent.includes('Oui.'));
    verify('réglage décoché : outils et consigne retirés :', !offered.includes('show_excerpt') && !system.includes('```graphique'), '| les images restent, elles ont leur réglage :', offered.includes('generate_image'));
    same('erreurs de page', errors, []);
  } finally { await ctx.close(); server.close(); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
