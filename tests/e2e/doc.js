// Document Mia : une réponse devient un document, écrit à la main et par Mia (outil edit_document) ; versions, annulation, échanges.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const http = require('http');

const DOC = ['## Plan de migration', 'Passer les écrans de l’application à Compose, sans bloquer les livraisons en cours.', '', '### Étapes', '- [x] Audit des écrans', '- [ ] Pilote sur les réglages', '- [ ] Généralisation', '',
  '### Calendrier', '| Lot | Début | État |', '|---|---|---|', '| Audit | 5 janvier | ☑ |', '| Pilote | 19 janvier | ☐ |', '', '### Contexte', ...Array.from({ length: 7 }, (_, i) => `Paragraphe ${i + 1} : ${'les équipes livrent toutes les deux semaines. '.repeat(3)}\n`)].join('\n');
const requests = []; let hold = null;
const last = (r) => { const c = r.messages.at(-1).content; return typeof c === 'string' ? c : JSON.stringify(c); };
const call = (args) => ({ tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name: 'edit_document', arguments: JSON.stringify(args) } }] });
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'mock' }] }));
    const r = JSON.parse(body); requests.push(r);
    const said = last(r); const tool = r.messages.at(-1).role === 'tool';
    const delta = tool ? { content: /^Erreur/.test(said) ? 'Raté.' : 'J’ai ajouté les risques avant le calendrier.' }
      : said.includes('Ajoute les risques') ? call({ summary: 'Ajout des risques', edits: [{ find: '### Calendrier', replace: '### Risques\n- Charge de l’équipe\n\n### Calendrier' }] })
        : said.includes('Pourquoi') ? { content: `Parce que ${'les réglages sont simples et peu utilisés. '.repeat(40)}` }
          : said.includes('Une note') ? { content: 'Note à garder.' } : { content: DOC };
    if (hold && tool) await hold;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('doc'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, sortFixes: false });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const start = async () => { await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' }); };
  const until = async (fn) => { for (let i = 0; i < 150; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const saved = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.[0]);
  const docText = async () => (await saved()).messages[1].text;
  const ask = async (t) => { await p.fill('#input', t); await p.press('#input', 'Enter'); };
  const idle = () => p.waitForFunction(() => !document.querySelector('.msg.live') && !document.querySelector('#btn-send.stop'));
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#messages').scrollWidth <= document.querySelector('#messages').clientWidth);

  await start();
  await ask('Fais-moi un plan'); await p.waitForSelector('.msg.assistant h2'); await idle();
  verify('décochée par défaut : aucun bouton', !(await p.locator('.to-doc').count()) && !requests[0].tools?.some((t) => t.function.name === 'edit_document'));

  // Réglage coché dans les options.
  const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${ID}/options/options.html#functions/exp-trial`);
  await opt.locator('#exp-trial').waitFor(); await opt.locator('#exp-trial').check();
  await until(() => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.experimental?.docs === true));
  await opt.close();
  await start(); await p.click('#btn-history'); await p.locator('#history-list .conv').first().click();
  await p.locator('.to-doc').click();
  await p.waitForSelector('.doc-view .doc-page');
  verify('le document prend la place du fil', !(await p.locator('.msg.user').first().isVisible()) && await p.locator('#doc-bar .t').textContent() === 'Plan de migration');
  verify('en haut du document', await p.evaluate(() => document.querySelector('#messages').scrollTop) === 0);
  verify('rien ne déborde', await fits());
  verify('invite de saisie', /changement dans le document/.test(await p.getAttribute('#input', 'placeholder')));
  await until(async () => (await saved()).messages[1].doc);

  // Tout ce qu'une réponse sait faire.
  await p.locator('.doc-page li', { hasText: 'Pilote' }).locator('input').check();
  verify('case cochée, gardée', await until(async () => (await docText()).includes('- [x] Pilote')));
  await p.locator('.doc-page p', { hasText: 'Passer les écrans' }).click(); await p.keyboard.press('End'); await p.keyboard.type(' Vite.');
  await p.keyboard.press('Enter');
  verify('phrase corrigée sur place', await until(async () => /en cours\. ?Vite\.|Vite\./.test(await docText())));

  // Mise en forme d'un passage : visible, gardée, et transmise dans le document.
  await p.locator('.doc-page p', { hasText: 'Passer les écrans' }).evaluate((n) => { const r = document.createRange(); r.setStart(n.firstChild, 0); r.setEnd(n.firstChild, 6); const x = getSelection(); x.removeAllRanges(); x.addRange(r); });
  await p.locator('#quote-bar').waitFor({ state: 'attached' }); await p.keyboard.press('Control+b');
  verify('gras dans le document', await until(async () => (await docText()).includes('**Passer** les écrans')));
  await p.evaluate(() => getSelection().removeAllRanges());

  // Écrire entre deux blocs, puis à la fin.
  await p.locator('.doc-ins button').nth(4).click();
  await p.locator('.doc-area').fill('- [ ] Bilan'); await p.keyboard.press('Control+Enter');
  verify('puce ajoutée à la suite de la liste', await until(async () => (await docText()).includes('- [ ] Généralisation\n- [ ] Bilan\n')), await docText());
  await p.locator('.doc-more').click(); await p.locator('.doc-area').fill('Écrit par moi.'); await p.screenshot({ path: shot('doc-write-380.png') });
  await p.locator('.doc-write .primary').click();
  verify('texte ajouté à la fin', await until(async () => (await docText()).endsWith('Écrit par moi.')));

  // Mia modifie le document.
  await p.evaluate(() => { document.querySelector('#messages').scrollTop = 0; });
  let free; hold = new Promise((r) => { free = r; });
  await ask('Ajoute les risques');
  await p.waitForSelector('.doc-page .doc-new');
  verify('changement visible pendant que Mia travaille', (await p.locator('.doc-page h3').allTextContents()).includes('Risques') && await p.locator('.msg.live').isVisible());
  free(); hold = null; await idle();
  const sent = requests.find((r) => last(r).includes('Ajoute les risques'));
  verify('Mia reçoit le document à jour, une seule fois', last(sent).includes('Écrit par moi.') && last(sent).includes('- [x] Pilote') && !JSON.stringify(sent.messages.slice(1, -1)).includes('Audit des écrans'), last(sent).slice(0, 300));
  same('seuls les passages changés sont surlignés', await p.locator('.doc-page .doc-new').allTextContents(), ['Risques', 'Charge de l’équipe']);
  verify('une ligne de réponse en bas, le document au-dessus', await p.locator('.doc-reply').isVisible() && (await p.locator('.doc-reply').boundingBox()).height < 80 && await p.locator('.doc-page .doc-new').first().isVisible());
  verify('rien ne déborde après la réponse', await fits());
  await p.screenshot({ path: shot('doc-380.png') });
  await p.setViewportSize({ width: 470, height: 760 }); await p.screenshot({ path: shot('doc-470.png') }); await p.setViewportSize({ width: 380, height: 760 });
  verify('gardé avec sa version précédente', await until(async () => { const m = (await saved()).messages; return m[1].text.includes('### Risques') && m[1].doc.versions.at(-1).label === 'Ajout des risques' && m.length === 4; }));

  // Annuler, puis redemander.
  await p.click('.doc-undo');
  verify('« Annuler » : document d’avant', await until(async () => !(await docText()).includes('Risques')) && !(await p.locator('.doc-undo').count()));
  await ask('Ajoute les risques'); await p.waitForSelector('.doc-undo'); await idle();

  // Question : réponse complète en bas, document intact.
  const before = await docText();
  await ask('Pourquoi les réglages ?'); await p.waitForFunction(() => /Parce que/.test(document.querySelector('.doc-reply')?.textContent)); await idle();
  const box = await p.locator('.doc-reply').boundingBox();
  verify('réponse longue limitée en hauteur, document intact', box.height < 340 && await docText() === before && !(await p.locator('.doc-new').count()));
  await p.screenshot({ path: shot('doc-answer-380.png') });
  await p.click('.doc-close'); verify('réponse masquée', !(await p.locator('.doc-reply').count()));

  // Conversation, et ajout d'une réponse.
  same('bouton vers la conversation', await p.textContent('.doc-switch'), 'Conversation');
  await p.click('.doc-switch');
  verify('échanges visibles', await p.locator('.msg.user').first().isVisible() && !(await p.locator('.doc-ins').count()));
  await ask('Une note'); await p.waitForFunction(() => /Note à garder/.test(document.querySelector('#messages').textContent)); await idle();
  await p.locator('.msg.assistant', { hasText: 'Note à garder' }).last().locator('.to-doc').click();
  verify('réponse ajoutée au document', await until(async () => (await docText()).endsWith('Note à garder.')) && await p.locator('.doc-page').isVisible());

  // Tout le document en écriture libre ; abandon, puis gardé au fil de la frappe.
  await p.click('.doc-pen'); await p.locator('.doc-area.whole').fill('brouillon'); await until(async () => (await docText()) === 'brouillon');
  await p.click('#doc-bar [aria-label="Abandonner"]');
  verify('abandon : texte d’avant', await until(async () => (await docText()).endsWith('Note à garder.')));
  await p.click('.doc-pen'); await p.locator('.doc-area.whole').fill('## Réécrit\nPar moi.'); await p.screenshot({ path: shot('doc-pen-380.png') });
  await p.click('.doc-done');
  verify('écriture libre gardée', await until(async () => (await docText()) === '## Réécrit\nPar moi.') && await p.locator('#doc-bar .t').first().textContent() === 'Réécrit');

  // Versions, rechargement.
  await start(); await p.click('#btn-history');
  verify('historique : le document est annoncé', /^Document · Réécrit/.test(await p.locator('.conv-src').first().textContent()));
  await p.locator('#history-list .conv').first().click(); await p.waitForSelector('.doc-page');
  await p.click('.doc-versions'); await p.screenshot({ path: shot('doc-versions-380.png') });
  await p.locator('.doc-list .pin-go').first().click();
  verify('version reprise', await until(async () => (await docText()).endsWith('Note à garder.')));
  await p.click('.doc-versions'); await p.click('.doc-off-btn');
  verify('redevient une simple réponse', await until(async () => !(await saved()).messages[1].doc) && await p.locator('#doc-bar').isHidden() && await p.locator('.msg.user').first().isVisible());
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
