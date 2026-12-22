// Publication automatique du compte rendu, retirée : un ancien réglage ou une ancienne demande n'accorde plus rien, le
// brouillon attend toujours « Oui, publier ».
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
  // Réglages : l'ancien choix s'affiche « Me demander ».
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${ID}/options/options.html#transcription`);
  await o.waitForFunction(() => document.getElementById('publish-after').value);
  console.log('ancien réglage « auto » : on demande', (await o.inputValue('#publish-after')) === 'ask', '| choix retiré', !(await o.$('#publish-after option[value="auto"]')));
  await o.close();

  // Demande laissée en attente par une ancienne version : le brouillon attend l'accord de l'utilisateur.
  await sw.evaluate(async (wid) => chrome.storage.session.set({ pending: { id: 'p1', mode: 'global', autoSend: true, fresh: true, crMeeting: 'm1', crAutoApprove: true, windowId: wid,
    newConv: { id: 'conv-auto', title: 'Réunion : Rétro' }, text: 'Rédige et publie le compte rendu.', attachments: [{ kind: 'text', name: 'Transcription – Rétro.txt', text: 'On décide X.' }] } }), wid);
  await panel.waitForSelector('.cr-validate', { timeout: 25000 });
  await panel.waitForTimeout(500);
  console.log('brouillon : carte « Oui, publier », rien envoyé d\'office', requests.length === 1);
  await panel.click('.cr-validate .primary');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 2, null, { timeout: 25000 });
  console.log('après accord : publication demandée', requests.length === 2);
  console.log('erreurs de page:', errors.length ? errors : 'aucune');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
