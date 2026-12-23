// Tempo (Data Center) : lecture de la feuille de temps et remplissage avec validation, via un faux serveur.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, shot, verify, same } = require('../lib');

const call = (name, args) => [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c' + Date.now(), function: { name, arguments: JSON.stringify(args) } }] } }] }];
const sse = (res, chunks) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const writes = [];

const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c); req.on('end', () => {
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = req.url;
    if (u.startsWith('/jira/rest/tempo-core/2/user/schedule')) return json({ days: [
      { date: '2026-11-23', requiredSeconds: 0, type: 'NON_WORKING_DAY' },
      { date: '2026-11-24', requiredSeconds: 25200, type: 'WORKING_DAY' },
      { date: '2026-11-25', requiredSeconds: 25200, type: 'WORKING_DAY' },
      { date: '2026-11-26', requiredSeconds: 25200, type: 'WORKING_DAY' },
    ] });
    if (u.startsWith('/jira/rest/tempo-timesheets/4/worklogs') && req.method === 'GET') return json([{ started: '2026-11-24', timeSpentSeconds: 25200 }]);
    if (u === '/jira/rest/api/2/myself') return json({ key: 'erwan', name: 'erwan' });
    if (u.startsWith('/jira/rest/api/2/issue/')) return json({ id: '10001' });
    if (u === '/jira/rest/tempo-timesheets/4/worklogs' && req.method === 'POST') { writes.push(JSON.parse(body)); return json({ tempoWorklogId: writes.length }, 200); }
    if (u === '/v1/chat/completions') {
      const msgs = JSON.parse(body).messages; const last = msgs.at(-1);
      if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: `OK. ${last.content.slice(0, 40)}` } }] }]);
      const txt = [...msgs].reverse().find((m) => m.role === 'user')?.content || '';
      const t = typeof txt === 'string' ? txt : JSON.stringify(txt);
      if (/remplis|saisis/i.test(t)) return sse(res, call('tempo_fill_timesheet', { recap: '25/11 : 7 h sur PROJ-1\n26/11 : 7 h sur PROJ-1\n(24/11 déjà saisi ; 23/11 non ouvré)', entries: [{ date: '2026-11-25' }, { date: '2026-11-26' }] }));
      if (/lis|feuille/i.test(t)) return sse(res, call('tempo_timesheet_read', { from: '2026-11-23', to: '2026-11-26' }));
      return sse(res, [{ choices: [{ delta: { content: 'Rien à faire.' } }] }]);
    }
    if (u === '/v1/models') return json({ data: [{ id: 'mock-1' }] });
    json({}, 404);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('tempo'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((base) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: base + '/v1' }, model: { custom: 'mock-1' }, services: { jira: { baseUrl: base + '/jira' }, tempo: { enabled: true, hoursPerDay: 7, defaultIssue: 'PROJ-1', comment: 'Dev' } } } }), b);
  await new Promise((r) => setTimeout(r, 400));
  const errors = []; const panel = await ctx.newPage();
  panel.on('pageerror', (e) => errors.push(e.message)); panel.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await panel.waitForSelector('#model option', { state: 'attached' });

  // 1. Lecture
  await panel.fill('#input', 'Lis ma feuille de temps de la semaine'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions');
  same('1. lecture : le modèle a vu la feuille', await panel.$eval('.msg.assistant .body', (e) => e.textContent), /^OK\. lun\. 23\/11 2026-11-23 : requis 0 h/); same('   étape', await panel.$$eval('.steps div', (e) => e.map((x) => x.textContent)), ['› Tempo : feuille de temps du 2026-11-23 au 2026-11-26']);

  // 2. Remplissage : carte de validation, puis écriture
  await panel.fill('#input', 'Remplis ma feuille de temps'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm');
  verify('2. carte', (await panel.$eval('.confirm strong', (e) => e.textContent)) === 'Saisir 14 h dans Tempo, sur 2 jours ?', '| récapitulatif', /^2026-11-25 : 7 h sur PROJ-1 — Dev\n2026-11-26 :/.test(await panel.$eval('.confirm textarea', (e) => e.value)), '| rien écrit avant validation', writes.length === 0);
  await panel.screenshot({ path: shot('tempo-confirm.png') });
  await panel.click('.confirm .primary');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  same('   écrit', writes.map((w) => `${w.started}:${w.timeSpentSeconds}s→${w.originTaskId} "${w.comment}" worker=${w.worker}`), ['2026-11-25:25200s→10001 "Dev" worker=erwan', '2026-11-26:25200s→10001 "Dev" worker=erwan']);

  // 3. Annulation : rien écrit
  const n = writes.length;
  await panel.fill('#input', 'Saisis encore'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm'); await panel.click('.confirm-bar button:not(.primary)');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 3);
  verify('3. après annulation : rien écrit', writes.length === n);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
