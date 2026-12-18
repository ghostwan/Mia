const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');
const http = require('http');
const path = require('path');
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }, { id: 'mock-2' }] })); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(body); requests.push({ headers: req.headers, body: j });
      const last = j.messages[j.messages.length - 1].content;
      const txt = typeof last === 'string' ? last : last[0].text;
      let reply = '## Réponse\n\nVoici **un test** avec `code`.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- un\n  - deux\n\n```kotlin\nval x = 1\n```\n<memoire>L\'utilisateur est développeur Android</memoire>';
      if (/Réponds uniquement avec le texte réécrit/.test(txt)) reply = 'TEXTE REFORMULÉ';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const chunks = reply.match(/[\s\S]{1,7}/g);
      let i = 0;
      const t = setInterval(() => {
        if (i < chunks.length) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[i++] } }] })}\n\n`);
        else { res.write('data: [DONE]\n\n'); res.end(); clearInterval(t); }
      }, 5);
      return;
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (req.url.startsWith('/a')) return res.end('<title>Hôtel Alpha</title><main><h1>Hôtel Alpha</h1><p>' + 'Chambre à 120 euros la nuit avec petit déjeuner ALPHA_MARKER. '.repeat(30) + '</p><textarea id="ta" style="width:400px;height:80px">Bonjour ceci est un texte a reformuler</textarea></main>');
    return res.end('<title>Hôtel Beta</title><main><h1>Hôtel Beta</h1><p>' + 'Chambre à 95 euros sans petit déjeuner BETA_MARKER. '.repeat(30) + '</p></main>');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    viewport: { width: 420, height: 800 },
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  console.log('ext id', id);
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-2' } } }), base);

  const errors = [];
  const watch = (p, name) => { p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); }); };

  const a = await ctx.newPage(); watch(a, 'a'); await a.goto(base + '/a');
  const b = await ctx.newPage(); watch(b, 'b'); await b.goto(base + '/b');

  const panel = await ctx.newPage(); watch(panel, 'panel');
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  console.log('model selected:', await panel.$eval('#model', (s) => s.value), 'banner hidden:', await panel.$eval('#banner', (e) => e.hidden));
  await panel.screenshot({ path: shot('shot-empty.png') });

  // @mention
  await panel.fill('#input', ''); await panel.type('#input', 'Compare @Alp');
  await panel.waitForSelector('#popup .item');
  console.log('popup items:', await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent)));
  await panel.keyboard.press('Enter');
  await panel.type('#input', ' @Beta'); await panel.waitForSelector('#popup .item'); await panel.keyboard.press('Enter');
  console.log('chips:', await panel.$$eval('#chips .chip .label', (e) => e.map((x) => x.textContent)), '| input:', JSON.stringify(await panel.inputValue('#input')));
  await panel.type('#input', 'les deux hôtels');
  await panel.keyboard.press('Enter');
  await panel.waitForSelector('.msg.assistant .actions');
  const sent = requests[requests.length - 1].body;
  const u = sent.messages[sent.messages.length - 1].content;
  console.log('model:', sent.model, '| has ALPHA:', u.includes('ALPHA_MARKER'), '| has BETA:', u.includes('BETA_MARKER'), '| origin header:', requests[requests.length - 1].headers.origin);
  console.log('user tail:', JSON.stringify(u.slice(-60)));
  console.log('assistant html:', (await panel.$eval('.msg.assistant .body', (e) => e.innerHTML)).slice(0, 700));
  console.log('note:', await panel.$eval('.msg.assistant .note', (e) => e.textContent).catch(() => null));
  console.log('memories:', JSON.stringify(await sw.evaluate(() => chrome.storage.local.get('memories'))));
  await panel.screenshot({ path: shot('shot-chat.png') });

  // follow-up + skill with all tabs
  await panel.type('#input', '/comp'); await panel.waitForSelector('#popup .item'); await panel.keyboard.press('Enter');
  console.log('after skill pick:', JSON.stringify(await panel.inputValue('#input')));
  await panel.keyboard.press('Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant .actions').length === 2);
  const s2 = requests[requests.length - 1].body;
  console.log('2nd req messages:', s2.messages.length, '| system has memory:', s2.messages[0].content.includes('développeur Android'), '| last:', JSON.stringify(s2.messages[s2.messages.length - 1].content.slice(0, 200)));
  console.log('conversations saved:', (await sw.evaluate(() => chrome.storage.local.get('conversations'))).conversations.length);

  // selection bubble on page a
  await a.bringToFront();
  await a.setViewportSize({ width: 900, height: 700 });
  await a.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await a.focus('#ta'); await a.evaluate(() => document.getElementById('ta').select());
  await a.keyboard.press('Shift+End');
  await a.waitForTimeout(400);
  // closed shadow root: click by coordinates
  const pos = await a.evaluate(() => { const h = document.querySelector('mia-selection'); return h ? true : false; });
  console.log('bubble host present:', pos);
  await a.screenshot({ path: shot('shot-bubble.png') });
  await a.locator('mia-selection').evaluate(() => 0).catch(() => {});
  // find the bubble via elementFromPoint scanning
  const pt = await a.evaluate(() => { for (let y = 0; y < innerHeight; y += 6) for (let x = 0; x < innerWidth; x += 6) { if (document.elementFromPoint(x, y)?.tagName === 'MIA-SELECTION') return { x: x + 8, y: y + 8 }; } return null; });
  console.log('bubble at', pt);
  await a.mouse.click(pt.x, pt.y);
  await a.waitForTimeout(200);
  await a.screenshot({ path: shot('shot-menu.png') });
  // click "Reformuler" = 4th item (each ~31px)
  const menuTop = await a.evaluate(() => { for (let y = 0; y < innerHeight; y += 2) for (let x = 0; x < innerWidth; x += 20) { if (document.elementFromPoint(x, y)?.tagName === 'MIA-SELECTION') return { x, y }; } });
  await a.mouse.click(menuTop.x + 40, menuTop.y + 4 + 31 * 3 + 15);
  await a.waitForTimeout(1200);
  await a.screenshot({ path: shot('shot-card.png') });
  console.log('MENU', menuTop);
  await ctx.storageState; 
  global.__a = a;
  // Click "Remplacer": rightmost button of the card; locate by scanning bottom-right of host area
  const card = await a.evaluate(() => { let maxX = 0, maxY = 0; for (let y = 0; y < innerHeight; y += 4) for (let x = 0; x < innerWidth; x += 4) { if (document.elementFromPoint(x, y)?.tagName === 'MIA-SELECTION') { maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); } } return { maxX, maxY }; });
  await a.mouse.click(card.maxX - 30, card.maxY - 18);
  await a.waitForTimeout(300);
  console.log('textarea after replace:', JSON.stringify(await a.inputValue('#ta')));

  const opt = await ctx.newPage(); watch(opt, 'options');
  await opt.setViewportSize({ width: 900, height: 1400 });
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  await opt.waitForTimeout(500);
  await opt.click('#test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('test-result').textContent));
  console.log('test result:', await opt.textContent('#test-result'));
  console.log('memories listed:', await opt.$$eval('#memories li', (e) => e.map((x) => x.textContent)));
  console.log('fournisseur GitHub Copilot sans la CLI retiré:', !(await opt.$('input[name=provider][value=copilot]')) && !(await opt.$('#exp-copilot-api')));
  await opt.screenshot({ path: shot('shot-options.png'), fullPage: true });
  console.log('ERRORS:', errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
