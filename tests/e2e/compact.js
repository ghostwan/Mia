// /compact : la conversation est résumée ; seuls le résumé et la suite sont ensuite envoyés au modèle.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    const j = JSON.parse(body); requests.push(j);
    const last = j.messages[j.messages.length - 1].content;
    const txt = typeof last === 'string' ? last : last[0].text;
    const reply = /<conversation>/.test(txt) ? '- Objectif : tester **RESUME_X**' : `Réponse ${requests.length}`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
const check = (label, ok) => console.log(label, ok);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    viewport: { width: 420, height: 800 },
  });
  try {
    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, usage: { meter: true } } }), base);
    const errors = [];
    const panel = await ctx.newPage();
    panel.on('pageerror', (e) => errors.push(e.message));
    await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    const ask = async (text, n) => {
      await panel.fill('#input', text); await panel.keyboard.press('Enter');
      if (text.startsWith('/')) { await panel.waitForTimeout(200); if ((await panel.inputValue('#input')).trim()) await panel.keyboard.press('Enter'); }
      await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant .actions, .msg.compact-sep').length === k, n);
    };

    await panel.type('#input', '/comp'); await panel.waitForSelector('#popup .item');
    check('/compact proposé dans les suggestions :', (await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent))).includes('/compact'));
    await panel.fill('#input', '');
    await ask('Bonjour AVANT_1', 1);
    await ask('Encore AVANT_2', 2);
    await ask('/compact', 3);
    const sumReq = requests[requests.length - 1];
    check('résumé demandé avec toute la conversation :', /AVANT_1[\s\S]*AVANT_2/.test(sumReq.messages[0].content) && !sumReq.tools?.length);
    check('séparateur « Conversation compactée » daté :', /^Conversation compactée\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}Voir le résumé$/.test(await panel.$eval('.compact-sep summary', (e) => e.textContent)));
    check('anciens échanges grisés :', await panel.$$eval('.msg.compacted', (e) => e.length) === 4);
    await panel.click('.compact-sep summary');
    check('résumé lisible en dépliant :', /RESUME_X/.test(await panel.$eval('.compact-sep .body', (e) => e.textContent)));

    await ask('Suite APRES', 4);
    const sent = JSON.stringify(requests[requests.length - 1].messages.slice(1));
    check('ensuite : résumé + suite envoyés, pas les anciens échanges :', /RESUME_X/.test(sent) && /APRES/.test(sent) && !/AVANT_1/.test(sent));
    const stored = (await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))))).conversations || null;
    if (stored) check('résumé enregistré dans la conversation :', JSON.stringify(stored).includes('"compact":true'));

    // Bouton de la fenêtre de la jauge : compacte directement, sans passer par la saisie.
    await panel.click('#ctx-meter'); await panel.waitForSelector('#ctx-pop:not([hidden])');
    await panel.click('#ctx-pop button:text("Compacter la conversation")');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.compact-sep').length === 2);
    check('bouton de la jauge : second compactage, saisie vide :', (await panel.inputValue('#input')) === '' && /RESUME_X[\s\S]*APRES/.test(requests[requests.length - 1].messages[0].content));
    check('   tous les échanges restent affichés, grisés avant le dernier résumé :', await panel.$$eval('.msg.compacted', (e) => e.length) === 7 && /AVANT_1/.test(await panel.textContent('#messages')));
    await panel.click('#ctx-meter'); await panel.waitForSelector('#ctx-pop:not([hidden])');
    for (const w of [380, 470]) { await panel.setViewportSize({ width: w, height: 800 }); await panel.waitForTimeout(150); await panel.screenshot({ path: shot(`compact-${w}.png`) }); }
    check('   rien de neuf à compacter : bouton absent :', !(await panel.isVisible('#ctx-pop button:text("Compacter la conversation")')));
    await panel.screenshot({ path: shot('compact.png') });
    check('erreurs de page :', errors.length === 0 || errors);
  } catch (e) {
    console.log('ECHEC', e.message.split('\n')[0], requests.length);
    console.log(await ctx.pages().at(-1).$eval('body', (b) => [...b.querySelectorAll('.msg')].map((m) => m.className + ': ' + m.textContent.slice(0, 120)).join('\n')).catch((x) => x.message));
  } finally {
    await ctx.close(); server.close();
  }
})();
