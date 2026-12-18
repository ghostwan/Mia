// Publication automatique du compte rendu (réglage « publier à la fin de chaque transcription ») : la demande confiée au
// chat porte l'accord d'avance ; un brouillon montré dans le chat est validé d'office, sans carte « Oui, publier ».
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');
const http = require('http');
const requests = [];
const draft = `Compte rendu de la réunion.\n${'Décision importante prise pendant la réunion. '.repeat(20)}`;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: requests.length === 1 ? draft : 'Publié : https://exemple.atlassian.net/wiki/spaces/EQ/pages/999/CR' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.statusCode = 404; res.end('nope');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('publish-auto'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const settings = { provider: 'custom', custom: { baseUrl: base + '/v1' }, model: { custom: 'mock-1' }, features: { services: true },
    services: { confluence: { enabled: true, baseUrl: base + '/wiki', meetings: base + '/wiki/spaces/EQ/pages/123/CR' } }, publish: { auto: true } };
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  const errors = [];
  const rec = await ctx.newPage();
  await rec.goto(`chrome-extension://${ID}/record/recorder.html`);
  const wid = await rec.evaluate(async () => (await chrome.windows.getCurrent()).id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const asked = await rec.evaluate(async (s) => {
    const { publishRequest } = await import(chrome.runtime.getURL('lib/publish.js'));
    const m = { id: 'm1', title: 'Rétro', startedAt: Date.UTC(2026, 10, 25, 9) };
    return { auto: publishRequest('confluence', m, s, { auto: true }), normal: publishRequest('confluence', m, s) };
  }, settings);
  console.log('consigne auto : sans brouillon ni validation', /sans me montrer de brouillon ni me demander de validation/.test(asked.auto), '| consigne normale inchangée', /carte de validation/.test(asked.normal) && !/publication automatique/.test(asked.normal));

  await sw.evaluate(async ([wid, text]) => chrome.storage.session.set({ pending: { id: 'p1', mode: 'global', autoSend: true, fresh: true, crMeeting: 'm1', crAutoApprove: true, windowId: wid,
    newConv: { id: 'conv-auto', title: 'Réunion : Rétro' }, text, attachments: [{ kind: 'text', name: 'Transcription – Rétro.txt', text: 'On décide X.' }] } }), [wid, asked.auto]);
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 2, null, { timeout: 25000 });
  const second = requests[1]?.messages.filter((m) => m.role === 'user').at(-1).content;
  const secondText = typeof second === 'string' ? second : (second || []).map((p) => p.text || '').join('\n');
  console.log('brouillon validé d\'office : 2e demande = validation', /je valide ce compte rendu/.test(secondText), '| aucune carte « Oui, publier »', !(await panel.$('.cr-validate')));
  const conv = await sw.evaluate(async () => (await chrome.storage.local.get('conversations')).conversations.find((c) => c.id === 'conv-auto'));
  console.log('conversation marquée crAutoApprove', conv?.crAutoApprove === true);
  console.log('erreurs de page:', errors.length ? errors : 'aucune');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
