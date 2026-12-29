// Discuter d'une transcription précise : bouton « Discuter de cette réunion » de l'enregistreur (nouvelle conversation,
// transcription jointe, rien d'envoyé) et réunions proposées dans le menu @ du panneau.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, todayAgo, withTodayAgo, verify } = require('../lib');
const http = require('http');
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse.' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.statusCode = 404; res.end('nope');
  });
});
const lastUser = () => {
  const last = requests.at(-1).messages.filter((m) => m.role === 'user').at(-1).content;
  return typeof last === 'string' ? last : last.map((p) => p.text || '').join('\n');
};
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('discuss'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw);
  await sw.evaluate((b) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' },
      transcription: { lexicon: { enabled: true, entries: [{ term: 'Kubernetes', variants: ['cube air net'] }] } } },
    recMeetings: [
      { id: 'm1', title: 'Rétro sprint', startedAt: todayAgo(7200000), status: 'done', durationSec: 600, segments: [{ t: 0, speaker: 'Alice', text: 'On migre sur cube air net, MARQUEUR_RETRO.' }] },
      { id: 'm2', title: 'Point budget', startedAt: todayAgo(3600000), status: 'done', durationSec: 300, segments: [{ t: 0, speaker: 'Bob', text: 'MARQUEUR_BUDGET validé.' }] },
      { id: 'm3', title: 'En cours', startedAt: todayAgo(600000), status: 'recording', segments: [] },
    ],
  }), base);
  const errors = [];
  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(`rec: ${e.message}`));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html`);
  const wid = await rec.evaluate(async () => (await chrome.windows.getCurrent()).id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(`panel: ${e.message}`));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });

  // Enregistreur : réunion sans compte rendu → bouton « Discuter de cette réunion », pas de « Conversation du compte rendu ».
  await rec.bringToFront();
  await rec.click('#meetings .meeting[data-id="m1"]');
  await rec.waitForSelector('#view-publish button.discuss');
  verify('bouton « Discuter » présent', !!(await rec.$('#view-publish button.discuss')), '| pas de conversation de CR', !(await rec.$('#view-publish button:has-text("Conversation du compte rendu")')));
  for (const w of [380, 470]) {
    await rec.setViewportSize({ width: w, height: 900 });
    await rec.locator('#view').screenshot({ path: shot(`discuss-meeting-${w}.png`) });
    verify(`${w} px : pas de débordement`, !(await rec.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  }
  await rec.setViewportSize({ width: 1000, height: 900 });
  const sent = requests.length;
  await rec.click('#view-publish button.discuss');
  await panel.waitForFunction(() => [...document.querySelectorAll('#chips .chip .label')].some((x) => x.textContent.startsWith('Transcription – Rétro sprint')));
  verify('panneau : transcription jointe, saisie vide, rien envoyé', (await panel.inputValue('#input')) === '' && requests.length === sent && !(await panel.$('.msg.user')));
  await panel.fill('#input', 'Quelles décisions ?'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions', { timeout: 20000 });
  const t1 = lastUser();
  verify('envoyé : transcription', t1.includes('MARQUEUR_RETRO'), '| corrigée par le lexique', t1.includes('Kubernetes'), '| identifiant', t1.includes('(id m1)'));
  const conv = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.messages?.length));
  verify('conversation titrée', conv?.title === 'Réunion : Rétro sprint');

  // Deuxième clic : la discussion précédente est rouverte (comme le chat d'un onglet), sans nouvelle transcription jointe.
  await panel.click('#btn-new');
  await rec.bringToFront();
  await rec.click('#meetings .meeting[data-id="m2"]'); await rec.waitForSelector('#view-publish button.discuss');
  await rec.click('#meetings .meeting[data-id="m1"]');
  await rec.waitForSelector('#view-publish button.discuss:has-text("Reprendre la discussion")');
  await rec.click('#view-publish button.discuss');
  await panel.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Quelles décisions ?')));
  verify('discussion rouverte : même conversation', conv?.id === 'reunion-m1', '| pas de nouvelle pièce jointe', (await panel.$$('#chips .chip')).length === 0);
  const convCount = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.filter((c) => c.id.startsWith('reunion-m1')).length);
  verify('une seule conversation pour la réunion', convCount === 1);
  await panel.bringToFront();

  // Menu @ du panneau : réunions transcrites proposées (pas celle en cours), jointes à l'envoi.
  await panel.click('#btn-new');
  await panel.fill('#input', ''); await panel.type('#input', '@budg');
  await panel.waitForSelector('#popup .item');
  const items = await panel.$$eval('#popup .item', (e) => e.map((x) => x.textContent));
  verify('menu @ : réunion proposée', items.some((t) => t.includes('Point budget') && t.includes('Réunion enregistrée')), '| réunion en cours absente', !items.some((t) => t.includes('En cours')));
  await panel.click('#popup .item:has-text("Point budget")');
  verify('puce de la réunion', JSON.stringify(await panel.$$eval('#chips .chip .label', (e) => e.map((x) => x.textContent))) === '["Réunion « Point budget »"]');
  await panel.type('#input', 'Résume');
  await panel.press('#input', 'Enter');
  await panel.waitForFunction((n) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === n, 1, { timeout: 20000 });
  const t2 = lastUser();
  verify('mention envoyée : transcription', t2.includes('MARQUEUR_BUDGET'), '| identifiant', t2.includes('(id m2)'), '| pas l\'autre réunion', !t2.includes('MARQUEUR_RETRO'));

  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
