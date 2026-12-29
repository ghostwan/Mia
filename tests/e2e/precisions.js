// Précisions envoyées pendant que Mia travaille : affichées « en attente », données au modèle à l'étape suivante
// (après les résultats d'outils), sinon envoyées comme message suivant ; après un arrêt, elles reviennent dans la saisie.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');

const requests = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url !== '/v1/chat/completions') return res.end('x');
    const j = JSON.parse(body); requests.push(j);
    const first = j.messages.findLast((m) => m.role === 'user' && !/^Précision/.test(m.content))?.content || '';
    const last = j.messages.at(-1);
    await wait(1500); // le temps de taper une précision
    if (/outil/.test(first) && last.role !== 'tool' && !j.messages.some((m) => m.role === 'tool')) {
      return sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'list_tabs', arguments: '{}' } }] } }] }]);
    }
    return sse(res, [{ choices: [{ delta: { content: `Réponse ${requests.length}` } }] }]);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('precisions'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } } }), base);
  const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${win}`);
  await p.waitForSelector('#model option', { state: 'attached' });
  await p.click('#mode button[data-mode="global"]');
  const idle = () => p.waitForFunction(() => !document.querySelector('.msg.live') && !document.querySelector('#btn-send.stop'), null, { timeout: 20000 });

  // 1. Pendant un appel d'outil : la précision est donnée au modèle juste après les résultats.
  await p.fill('#input', 'Cherche avec un outil les onglets ouverts');
  await p.press('#input', 'Enter');
  await p.waitForSelector('#btn-send.stop');
  check(`invite de la saisie (${await p.getAttribute('#input', 'placeholder')}) :`, /Préciser/.test(await p.getAttribute('#input', 'placeholder')));
  await p.fill('#input', 'seulement ceux de GitHub');
  await p.press('#input', 'Enter');
  check('affichée en attente :', await p.isVisible('.msg.user.queued'));
  check('saisie vidée :', (await p.inputValue('#input')) === '');
  await p.screenshot({ path: shot('precision-queued.png') });
  await idle();
  const second = requests[1];
  const idx = second.messages.findIndex((m) => m.role === 'user' && /seulement ceux de GitHub/.test(m.content));
  check('requête 2 : précision après le résultat d\'outil :', idx > 0 && second.messages[idx - 1].role === 'tool');
  check('une seule réponse, pas de message suivant :', requests.length === 2);
  const bubbles = await p.$$eval('.msg', (ns) => ns.map((n) => `${n.className}:${n.textContent.slice(0, 30)}`));
  check(`fil : question, précision, réponse (${bubbles.length}) :`, bubbles.length === 3 && /precision/.test(bubbles[1]) && /assistant/.test(bubbles[2]));
  const stored = (await sw.evaluate(() => chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })))).conversations[0];
  check('précision enregistrée dans la conversation :', stored.messages.some((m) => m.precision && m.text === 'seulement ceux de GitHub'));

  // 2. Réponse sans outil : la précision part comme message suivant, automatiquement.
  requests.length = 0;
  await p.fill('#input', 'Résume ma journée');
  await p.press('#input', 'Enter');
  await p.waitForSelector('#btn-send.stop');
  await p.fill('#input', 'en trois points');
  await p.press('#input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 3, null, { timeout: 20000 });
  await idle();
  check(`message suivant envoyé (${requests.length} requêtes) :`, requests.length === 2 && requests[1].messages.at(-1).content.includes('en trois points'));

  // 3. Stop : la précision non lue revient dans la saisie, rien n'est envoyé.
  requests.length = 0;
  await p.fill('#input', 'Une longue question');
  await p.press('#input', 'Enter');
  await p.waitForSelector('#btn-send.stop');
  await p.fill('#input', 'oublie ça');
  await p.press('#input', 'Enter');
  await p.click('#btn-send');
  await idle();
  await p.waitForTimeout(300);
  check(`après arrêt : précision dans la saisie (${await p.inputValue('#input')}) :`, (await p.inputValue('#input')) === 'oublie ça' && !(await p.$('.msg.queued')));
  check('invite habituelle revenue :', !/Préciser/.test(await p.getAttribute('#input', 'placeholder')));

  check('erreurs de page :', !errors.length || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
