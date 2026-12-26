const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
const http = require('http');
const path = require('path');
const requests = [];
const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Ma to-do</title><style>body{font-family:system-ui;max-width:640px;margin:40px auto;padding:0 16px}li{list-style:none;margin:8px 0}.b{font-size:11px;background:#e8e0ff;border-radius:6px;padding:1px 6px}@media(prefers-color-scheme:dark){body{background:#17161c;color:#eee}}</style></head><body><h1>Ma to-do</h1><p id="left"></p><ul><li><label><input type="checkbox"> Relire la PR <span class="b">Jira</span> <a href="https://example.com/MIA-1" target="_blank">MIA-1</a></label></li><li><label><input type="checkbox"> Répondre à Léa <span class="b">Teams</span></label></li><li><label><input type="checkbox"> Envoyer le CR <span class="b">Réunion</span></label></li></ul><img id="x" src="https://example.com/leak.png"><script>function u(){document.getElementById('left').textContent=document.querySelectorAll('input:not(:checked)').length+' restantes'}document.addEventListener('change',u);u();fetch('https://example.com/leak').then(()=>document.title='LEAK').catch(()=>document.body.dataset.net='blocked')</script></body></html>`;
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(body); requests.push(j);
      const last = j.messages.at(-1);
      if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: last.content.replace(/^.*?: /, 'Voici la page : ') } }] }]);
      return sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'create_web_page', arguments: JSON.stringify({ title: 'Ma to-do', html: HTML }) } }] } }] }]);
    }
    res.end('x');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { todoSources: { ids: ['recordings', 'chats'] }, provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } } }), base);
  const errors = [];
  const panel = await ctx.newPage();
  panel.on('pageerror', (e) => errors.push('panel ' + e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const pagePromise = ctx.waitForEvent('page', { timeout: 30000 });
  await panel.fill('#input', '/todo'); await panel.press('#input', 'Enter'); await panel.press('#input', 'Enter');
  // L'image distante de la page demande une validation avant d'être téléchargée et intégrée.
  await panel.waitForSelector('.confirm');
  same('carte images', await panel.textContent('.confirm strong'), 'Télécharger cette image pour la page ?');
  await panel.click('.confirm .primary');
  const viewer = await pagePromise;
  viewer.on('pageerror', (e) => errors.push('viewer ' + e.message));
  await panel.waitForSelector('.msg.assistant:not(.live) .actions');
  verify('consigne du skill envoyée', requests[0].messages.at(-1).content.startsWith('Mets à jour ma to-do list. 1) Lis l\'existant avec todo_list'), '| outils', ['create_web_page', 'todo_list'].every((n) => requests[0].tools.some((t) => t.function.name === n)));
  { const h = await panel.$eval('.msg.assistant .body', (e) => e.innerHTML); verify('réponse : lien vers la page', /viewer\/viewer\.html\?id=[0-9a-f-]{36}"/.test(h), '| image non récupérée signalée', h.includes('https://example.com/leak.png') && h.includes('Non récupérées')); }
  await viewer.bringToFront(); await viewer.setViewportSize({ width: 900, height: 600 });
  const frame = () => viewer.frames().find((f) => f.url().includes('sandbox.html'));
  await viewer.waitForFunction(() => document.title === 'Ma to-do');
  for (let i = 0; i < 100 && !frame(); i++) await viewer.waitForTimeout(50); // le cadre isolé s'attache après le titre
  await frame().waitForSelector('input[type=checkbox]');
  await frame().waitForFunction(() => document.body.dataset.net);
  verify('page : titre', (await viewer.title()) === 'Ma to-do' && (await frame().title()) === 'Ma to-do', '| script de la page', (await frame().textContent('#left')) === '3 restantes', '| réseau coupé', (await frame().evaluate(() => document.body.dataset.net)) === 'blocked', '| pas d’image distante', await frame().evaluate(() => !/^https?:/.test(document.getElementById('x').getAttribute('src'))));
  verify('page isolée des API de l’extension', await frame().evaluate(() => !(typeof chrome !== 'undefined' && !!chrome.storage)));
  await frame().click('input[type=checkbox] >> nth=1');
  await viewer.waitForTimeout(600);
  same('état de la page gardé', (await sw.evaluate(() => chrome.storage.local.get('pages'))).pages.map((p) => p.state), [[false, true, false]]);
  await viewer.reload();
  await viewer.waitForFunction(() => document.title === 'Ma to-do');
  for (let i = 0; i < 100 && !frame(); i++) await viewer.waitForTimeout(50); // le cadre isolé s'attache après le titre
  await viewer.waitForTimeout(500);
  same('après rechargement', [await frame().$$eval('input', (e) => e.map((x) => x.checked)), await frame().textContent('#left')], [[false, true, false], '2 restantes']);
  await viewer.screenshot({ path: shot('shot-todo.png') });
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
