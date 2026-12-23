// Joindre un PDF au chat : texte extrait dans Mia et envoyé au modèle ; PDF généré par Chromium (polices CID,
// table ToUnicode, flux compressés), deux pages, ~3 Mo avec une image ; PDF abîmé refusé avec un message clair.
const { chromium } = require('playwright'); const http = require('http'); const path = require('path'); const fs = require('fs');
const { EXT, FIX, tmp, shot, verify, same } = require('../lib');
const requests = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') { requests.push(JSON.parse(body)); return sse(res, [{ choices: [{ delta: { content: 'Lu.' } }] }]); }
    res.end('x');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const dir = tmp('pdf');
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  // PDF de ~3 Mo : du texte sur deux pages et une grande image de bruit (incompressible).
  const gen = await ctx.newPage();
  const noise = await gen.evaluate(() => { const c = document.createElement('canvas'); c.width = 1000; c.height = 800; const g = c.getContext('2d'); const d = g.createImageData(1000, 800); for (let i = 0; i < d.data.length; i++) d.data[i] = Math.random() * 256; g.putImageData(d, 0, 0); return c.toDataURL('image/png'); });
  await gen.setContent(`<h1>Compte rendu — réunion d'équipe</h1><p>Décision : livrer la version 2.0 vendredi, validée à 95 %. PDF_MARKER</p><img src="${noise}" style="width:600px"><p style="page-break-before:always">Deuxième page : configuration fine.</p>`);
  const pdfPath = path.join(dir, 'compte-rendu.pdf'); await gen.pdf({ path: pdfPath }); await gen.close();
  verify('PDF de test volumineux', fs.statSync(pdfPath).size > 2e6);
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } } }), base);
  const errors = [];
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const t0 = Date.now();
  await panel.setInputFiles('#file', [pdfPath, path.join(FIX, 'bin.pdf')]);
  await panel.waitForSelector('#chips .chip');
  same('PDF joint', await panel.$$eval('#chips .label', (e) => e.map((x) => x.textContent)), ['compte-rendu.pdf']); same('   illisible signalé', await panel.textContent('#banner'), /^Non joint : bin\.pdf \(fichier PDF illisible\)/); verify('   lu rapidement', Date.now() - t0 < 10000);
  await panel.screenshot({ path: shot('shot-chat-pdf.png') });
  await panel.fill('#input', 'Résume ce document'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions');
  const sent = JSON.stringify(requests.at(-1).messages.at(-1).content);
  verify('texte envoyé au modèle:', sent.includes('PDF_MARKER'), '| accents:', sent.includes('réunion d\'équipe'), '| ligature dépliée:', sent.includes('configuration fine'), '| pages:', sent.includes('[Page 2]'));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
