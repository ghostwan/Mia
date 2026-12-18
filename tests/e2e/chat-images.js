// Images dans les réponses du modèle : jamais chargées d'office (bouton « Afficher l'image » + lien), chargées
// au clic sans référent, puis gardées affichées pour la session ; copie et publication sans bouton.
const http = require('node:http');
const zlib = require('node:zlib');
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');

// PNG 240×140 (dégradé).
const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const W = 240, H = 140;
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
const raw = Buffer.concat(Array.from({ length: H }, (_, y) => Buffer.from([0, ...Array.from({ length: W }, (_, x) => [x, 120, y + 100]).flat()])));
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);

const photoHits = [];
let base;
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
  if (req.url.startsWith('/photo.png')) { photoHits.push(req.headers.referer || ''); res.setHeader('content-type', 'image/png'); return res.end(PNG); }
  if (req.url === '/v1/chat/completions') {
    req.resume();
    return req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const text = `Voici la photo : ![Tour Eiffel](${base}/photo.png?q=secret) et ![](${base}/absente.png).`;
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`);
    });
  }
  res.writeHead(404); res.end();
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-images'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    await sw.evaluate((url) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${url}/v1` }, model: { custom: 'mock' } }, panelMode: 'global' }), base);
    const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
    await panel.setViewportSize({ width: 380, height: 760 });
    await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    await panel.fill('#input', 'Montre une photo'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1);
    await panel.waitForTimeout(300);
    check('bouton et lien, aucune image chargée', (await panel.$$('.msg.assistant .img-show')).length === 2 && (await panel.$$('.msg.assistant .md-img-view')).length === 0 && photoHits.length === 0);
    check('lien libellé (texte alternatif, sinon site)', JSON.stringify(await panel.$$eval('.msg.assistant .md-img a', (a) => a.map((x) => x.textContent))) === '["Tour Eiffel","127.0.0.1"]');
    await panel.screenshot({ path: shot('chat-images-avant-380.png') });
    await panel.click('.msg.assistant .img-show >> nth=0');
    await panel.waitForFunction(() => document.querySelector('.md-img-view')?.complete && document.querySelector('.md-img-view').naturalWidth > 0);
    check('au clic : image chargée, sans référent', photoHits.length === 1 && photoHits[0] === '');
    check('image dans la largeur du panneau', await panel.$eval('.md-img-view', (i) => i.getBoundingClientRect().right <= document.documentElement.clientWidth));
    await panel.click('.msg.assistant .img-show');
    await panel.waitForSelector('.md-img-error');
    check('image absente : message', (await panel.textContent('.md-img-error')) === 'Image indisponible');
    await panel.screenshot({ path: shot('chat-images-380.png') });
    // Nouvel affichage de la conversation (nouveau message) : l'image déjà demandée reste affichée.
    await panel.fill('#input', 'Encore'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
    check('image gardée après un nouveau message', (await panel.$$('.msg.assistant >> nth=0 >> .md-img-view')).length === 1);
    // Copie et publication : un lien, ni bouton ni image chargée par la page publiée.
    const out = await panel.evaluate(async () => {
      const md = await import(chrome.runtime.getURL('lib/markdown.js'));
      const tools = await import(chrome.runtime.getURL('lib/tools.js'));
      const text = '![Photo](https://ex.com/p.png)';
      return { clip: md.clipboardHtml(text), storage: tools.markdownToStorage(text) };
    });
    check(`copie : lien sans bouton (${out.clip})`, !out.clip.includes('button') && out.clip.includes('href="https://ex.com/p.png"'));
    check(`publication : lien seul (${out.storage})`, out.storage.includes('<a href="https://ex.com/p.png">Photo</a>') && !/button|<img/.test(out.storage));
    check('erreurs de page', errors.length === 0 || errors);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
