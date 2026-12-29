const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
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
  same('identifiant fixe', id, ID);
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-2' } } }), base);

  const errors = [];
  const watch = (p, name) => { p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(`${name} console: ${m.text()}`); }); };

  const a = await ctx.newPage(); watch(a, 'a'); await a.goto(base + '/a');
  const b = await ctx.newPage(); watch(b, 'b'); await b.goto(base + '/b');

  const panel = await ctx.newPage(); watch(panel, 'panel');
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  verify('model selected:', (await panel.$eval('#model', (s) => s.value)) === 'mock-2', 'banner hidden:', await panel.$eval('#banner', (e) => e.hidden));
  await panel.screenshot({ path: shot('shot-empty.png') });

  // @mention
  await panel.fill('#input', ''); await panel.type('#input', 'Compare @Alp');
  await panel.waitForSelector('#popup .item');
  same('@ : onglet proposé', await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent)), ['Hôtel Alpha']);
  await panel.keyboard.press('Enter');
  await panel.type('#input', ' @Beta'); await panel.waitForSelector('#popup .item'); await panel.keyboard.press('Enter');
  same('puces', await panel.$$eval('#chips .chip .label', (e) => e.map((x) => x.textContent)), ['Hôtel Alpha', 'Hôtel Beta']); same('   saisie nettoyée', await panel.inputValue('#input'), 'Compare ');
  await panel.type('#input', 'les deux hôtels');
  await panel.keyboard.press('Enter');
  await panel.waitForSelector('.msg.assistant .actions');
  const sent = requests[requests.length - 1].body;
  const u = sent.messages[sent.messages.length - 1].content;
  verify('model:', sent.model === 'mock-2', '| has ALPHA:', u.includes('ALPHA_MARKER'), '| has BETA:', u.includes('BETA_MARKER'), '| sans en-tête Origin:', !requests[requests.length - 1].headers.origin);
  same('question après le contexte', u.slice(-60), /<\/onglet>\n\nCompare les deux hôtels$/);
  same('réponse mise en forme', await panel.$eval('.msg.assistant .body', (e) => e.innerHTML), /^<h2>Réponse<\/h2><p>Voici <strong>un test<\/strong> avec <code>code<\/code>\.<\/p>.*<table>.*<ul><li data-item="\d+">un<ul><li data-item="\d+">deux<\/li><\/ul><\/li><\/ul>.*<span>kotlin<\/span>/s);
  same('note', await panel.$eval('.msg.assistant .note', (e) => e.textContent).catch(() => null), /Mémorisé : L'utilisateur est développeur Android/);
  same('souvenir enregistré', (await sw.evaluate(() => chrome.storage.local.get('memories'))).memories.map((m) => m.text), ["L'utilisateur est développeur Android"]);
  await panel.screenshot({ path: shot('shot-chat.png') });

  // follow-up + skill with all tabs
  await panel.type('#input', '/comp'); await panel.waitForSelector('#popup .item'); await panel.keyboard.press('Enter');
  same('skill choisi', await panel.inputValue('#input'), '/comparer ');
  await panel.keyboard.press('Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant .actions').length === 2);
  const s2 = requests[requests.length - 1].body;
  verify('2nd req messages:', s2.messages.length === 4, '| system has memory:', s2.messages[0].content.includes('développeur Android'), '| page jointe:', s2.messages[s2.messages.length - 1].content.startsWith('<onglet id=') && s2.messages[s2.messages.length - 1].content.includes('ALPHA_MARKER'));
  verify('une conversation enregistrée', (await sw.evaluate(() => chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })))).conversations.length === 1);

  // selection bubble on page a
  await a.bringToFront();
  await a.setViewportSize({ width: 900, height: 700 });
  await a.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await a.focus('#ta'); await a.evaluate(() => document.getElementById('ta').select());
  await a.keyboard.press('Shift+End');
  await a.waitForTimeout(400);
  // closed shadow root: click by coordinates
  const pos = await a.evaluate(() => { const h = document.querySelector('mia-selection'); return h ? true : false; });
  verify('bubble host present:', pos);
  await a.screenshot({ path: shot('shot-bubble.png') });
  await a.locator('mia-selection').evaluate(() => 0).catch(() => {});
  // find the bubble via elementFromPoint scanning
  const pt = await a.evaluate(() => { for (let y = 0; y < innerHeight; y += 6) for (let x = 0; x < innerWidth; x += 6) { if (document.elementFromPoint(x, y)?.tagName === 'MIA-SELECTION') return { x: x + 8, y: y + 8 }; } return null; });
  verify('bulle de sélection affichée', !!pt);
  await a.mouse.click(pt.x, pt.y);
  await a.waitForTimeout(200);
  await a.screenshot({ path: shot('shot-menu.png') });
  // click "Reformuler" = 4th item (each ~31px)
  const menuTop = await a.evaluate(() => { for (let y = 0; y < innerHeight; y += 2) for (let x = 0; x < innerWidth; x += 20) { if (document.elementFromPoint(x, y)?.tagName === 'MIA-SELECTION') return { x, y }; } });
  await a.mouse.click(menuTop.x + 40, menuTop.y + 4 + 31 * 3 + 15);
  await a.waitForTimeout(1200);
  await a.screenshot({ path: shot('shot-card.png') });
  verify('menu de la bulle affiché', !!menuTop);
  await ctx.storageState; 
  global.__a = a;
  // Click "Remplacer": rightmost button of the card; locate by scanning bottom-right of host area
  const card = await a.evaluate(() => { let maxX = 0, maxY = 0; for (let y = 0; y < innerHeight; y += 4) for (let x = 0; x < innerWidth; x += 4) { if (document.elementFromPoint(x, y)?.tagName === 'MIA-SELECTION') { maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); } } return { maxX, maxY }; });
  await a.mouse.click(card.maxX - 30, card.maxY - 18);
  await a.waitForTimeout(300);
  same('texte remplacé dans la page', await a.inputValue('#ta'), 'TEXTE REFORMULÉ');

  const opt = await ctx.newPage(); watch(opt, 'options');
  await opt.setViewportSize({ width: 900, height: 1400 });
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  await opt.waitForTimeout(500);
  await opt.click('#test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('test-result').textContent));
  same('test des réglages', await opt.textContent('#test-result'), /^✓ 2 modèle\(s\) disponibles — mock-2 répond/);
  same('souvenir listé', await opt.$$eval('#memories li', (e) => e.map((x) => x.textContent)), ["L'utilisateur est développeur AndroidModifierOublier"]);
  verify('fournisseur GitHub Copilot sans la CLI retiré:', !(await opt.$('input[name=provider][value=copilot]')) && !(await opt.$('#exp-copilot-api')));
  await opt.screenshot({ path: shot('shot-options.png'), fullPage: true });
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
