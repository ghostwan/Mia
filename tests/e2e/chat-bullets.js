// Puces d'une réponse : corbeille au survol, « Annuler », ⌘Z, sous-points, cases ; un compte rendu se publie sans la puce retirée.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const http = require('http');

const DRAFT = ['### Points d’attention', '- Code à reprendre sans passation, et maladie en milieu de sprint.', '- Reviews : le volume de code dépasse la capacité de relecture, ce qui retarde les mises en production.',
  '  - Deux relecteurs seulement', '- Vélocité insuffisante sur des sujets simples.', '', '### Actions', '- [ ] Mieux renseigner les tickets', '- [ ] Faire le point sur la passation', '',
  '### Étapes', '1. Affiner', '2. Estimer', '3. Livrer', '', `Conclusion : ${'le prochain sprint est plus court. '.repeat(12).trim()}`].join('\n');
const requests = []; const pages = []; let publish = '';
const said = (r) => JSON.stringify(r.messages.at(-1).content);
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'mock' }] }));
    if (req.url === '/v1/chat/completions') {
      const r = JSON.parse(body); requests.push(r);
      const delta = r.messages.at(-1).role === 'tool' ? { content: 'Publié.' }
        : said(r).includes('je valide ce compte rendu') ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'confluence_create_page', arguments: JSON.stringify({ space: 'EQ', parent_id: '123', title: 'CR Rétro', content: publish }) } }] }
          : { content: DRAFT };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    }
    if (req.method === 'POST' && req.url === '/wiki/rest/api/content') { pages.push(JSON.parse(body)); return res.end(JSON.stringify({ id: '999', title: 'CR Rétro', _links: {} })); }
    res.statusCode = 404; res.end('{}');
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-bullets'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, features: { services: true },
    services: { confluence: { enabled: true, baseUrl: `${base}/wiki`, meetings: `${base}/wiki/spaces/EQ/pages/123/CR` } } });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const wid = await p.evaluate(async () => (await chrome.windows.getCurrent()).id);
  const ask = async (n) => {
    await sw.evaluate(([w, k]) => chrome.storage.session.set({ pending: { id: `p${k}`, mode: 'global', autoSend: true, fresh: true, crMeeting: `m${k}`, windowId: w,
      newConv: { id: `c${k}`, title: 'Réunion' }, text: 'Rédige puis publie sous la page parente 123, avec le titre « CR Rétro ».' } }), [wid, n]);
  };
  const text = (id) => sw.evaluate(async (i) => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.find((c) => c.id === i)?.messages[1]?.text, id);
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const saved = (id, want) => until(async () => (await text(id)) === want);
  const without = (...cut) => DRAFT.split('\n').filter((l) => !cut.some((c) => l.includes(c))).join('\n');
  const li = (t) => p.locator('.msg.assistant .body li', { hasText: t }).last();
  const del = p.locator('.msg.assistant .row-del').first();
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const remove = async (t, x = 60) => {
    await li(t).hover({ position: { x, y: 8 } });
    const b = await del.boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 }); // comme à la main : la corbeille reste jusqu'au clic
    await p.mouse.down(); await p.mouse.up();
  };

  // Pas de page ouverte à l'arrivée d'une demande dans un onglet : on la dépose, puis on ouvre le panneau de cette fenêtre.
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await p.waitForSelector('#model option', { state: 'attached' });
  await ask(1);
  await p.waitForSelector('.cr-validate', { timeout: 25000 });
  await saved('c1', DRAFT);

  await li('Vélocité').hover();
  const box = await del.boundingBox(); const line = await li('Vélocité').boundingBox();
  verify('corbeille au bout de la puce survolée, dans le panneau', box.x >= line.x + line.width && box.x + box.width <= 380 && Math.abs(box.y + box.height / 2 - line.y - 11) < 6 && await fits(), JSON.stringify({ box, line }));
  await p.screenshot({ path: shot('chat-bullets-380.png') });
  await li('Mieux renseigner').hover();
  const check = await li('Mieux renseigner').locator('input').boundingBox(); const b2 = await del.boundingBox(); const task = await li('Mieux renseigner').boundingBox();
  verify('liste à cocher : corbeille à l’opposé de la case, même colonne', b2.x >= task.x + task.width && b2.x === box.x && check.x >= 0, JSON.stringify({ check, b2 }));
  await p.screenshot({ path: shot('chat-bullets-task-380.png') });

  await remove('Vélocité');
  verify('puce supprimée, le reste intact', await saved('c1', without('Vélocité')) && !(await li('Vélocité').count()));
  verify('la carte « Oui, publier » reste', await p.isVisible('.cr-validate'));
  await p.screenshot({ path: shot('chat-bullets-undo-380.png') });
  await p.click('#fix-note button');
  verify('« Annuler » la remet', await saved('c1', DRAFT));

  await li('Faire le point').locator('input').check();
  const ticked = DRAFT.replace('- [ ] Faire', '- [x] Faire');
  await saved('c1', ticked);
  await p.locator('.msg.assistant .body li', { hasText: 'Reviews' }).first().hover({ position: { x: 60, y: 8 } });
  verify('sous-points annoncés', (await del.getAttribute('title')) === 'Supprimer cette puce et ses sous-points');
  await del.click();
  verify('supprimée avec ses sous-points', await saved('c1', ticked.split('\n').filter((l) => !/Reviews|relecteurs/.test(l)).join('\n')));
  await remove('Estimer');
  verify('liste numérotée resserrée', await until(async () => /1\. Affiner\n2\. Livrer/.test(await text('c1'))));
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z');
  verify('Ctrl+Z deux fois : tout est revenu', await saved('c1', ticked));

  // Suppression pendant une correction : la correction d'une autre puce est gardée.
  await li('Livrer').click(); await p.keyboard.press('End'); await p.keyboard.type(' vite');
  await remove('Vélocité');
  const final = ticked.replace('3. Livrer', '3. Livrer vite').split('\n').filter((l) => !l.includes('Vélocité')).join('\n');
  verify('suppression pendant une correction', await saved('c1', final));

  // Publier : Mia apprend la suppression, et le texte sans la puce passe sans seconde carte.
  publish = final;
  await p.click('.cr-validate .primary');
  await until(() => pages.length);
  const sent = said(requests.find((r) => said(r).includes('je valide')));
  verify('Mia sait ce qui a été retiré', /Puces que l'utilisateur a supprimées[^]*- Vélocité insuffisante/.test(sent) && !sent.includes('Lignes que') && !sent.includes('annulée'), sent);
  verify('   et la case cochée, à sa nouvelle ligne', sent.includes('- [x] Faire le point sur la passation'));
  verify('publié sans seconde carte, sans la puce', pages.length === 1 && !JSON.stringify(pages[0]).includes('Vélocité'));

  // Si le modèle remet la puce, une carte revient.
  await p.waitForFunction(() => !document.querySelector('.msg.live'));
  await ask(2);
  await p.waitForFunction(() => document.querySelector('.cr-validate') && document.querySelectorAll('.msg.user').length === 1, null, { timeout: 25000 });
  await saved('c2', DRAFT);
  await remove('Vélocité'); await saved('c2', without('Vélocité'));
  publish = DRAFT;
  await p.click('.cr-validate .primary');
  await p.waitForSelector('.confirm:not(.cr-validate)');
  verify('puce remise par le modèle : carte, rien publié', /pas tout à fait le brouillon/.test(await p.textContent('.confirm')) && pages.length === 1);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
