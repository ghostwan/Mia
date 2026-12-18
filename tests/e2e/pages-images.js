// Images des pages générées : téléchargées une fois après validation, réduites et intégrées ; références mia-img:N
// pour la retouche ; contenu externe en direct seulement sur demande (carte avec rappel du risque, bouton de la visionneuse).
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');
const zlib = require('zlib');

// PNG uni de w × h (non compressible à l'identique : bruit léger) pour vérifier la réduction.
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3; raw[i] = (x * 7 + y) & 255; raw[i + 1] = 90; raw[i + 2] = (y * 3) & 255; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const BIG = png(2400, 1600);
// Cadre isolé de la visionneuse, une fois chargé.
async function sandboxFrame(page) {
  for (let i = 0; i < 50; i++) { const f = page.frames().find((x) => x.url().includes('sandbox.html')); if (f) return f; await page.waitForTimeout(100); }
  throw new Error('cadre isolé absent');
}
const hits = [];
const requests = [];
let script = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const call = (name, args) => [{ choices: [{ delta: { tool_calls: [{ index: 0, id: `c-${name}-${requests.length}`, function: { name, arguments: JSON.stringify(args) } }] } }] }];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url.startsWith('/img/')) {
      hits.push({ url: req.url, cookie: req.headers.cookie || '', referer: req.headers.referer || '' });
      if (req.url.startsWith('/img/big.png')) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(BIG); }
      res.writeHead(404); return res.end();
    }
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url !== '/v1/chat/completions') return res.end('x');
    const j = JSON.parse(body); requests.push(j);
    const last = j.messages.at(-1);
    if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: `OK. ${last.content}` } }] }]);
    const step = script.shift();
    return sse(res, step ? call(step.name, typeof step.args === 'function' ? step.args() : step.args) : [{ choices: [{ delta: { content: 'rien' } }] }]);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('pages-images'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } } }), base);
  const pages = async () => (await sw.evaluate(() => chrome.storage.local.get('pages'))).pages || [];
  const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push('panel ' + e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${win}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const ask = async (text) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); };
  const answered = (n) => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live)').length >= k, n, { timeout: 20000 });

  // 1. Page avec images distantes : carte listant les adresses, téléchargement une fois, réduction, cadre gris si échec.
  const html1 = `<!doctype html><html><body><h1>Émissions</h1><img id="a" src="${base}/img/big.png?x=1"><div id="b" style="width:50px;height:50px;background:url('${base}/img/missing.png')"></div></body></html>`;
  script = [{ name: 'create_web_page', args: { title: 'Émissions', html: html1 } }];
  await ask('Fais une page des émissions avec photos');
  await panel.waitForSelector('.confirm');
  const card = await panel.$eval('.confirm', (c) => ({ title: c.querySelector('strong').textContent, note: c.querySelector('.note').textContent, fields: [...c.querySelectorAll('textarea, input')].map((f) => f.value) }));
  check(`carte : ${card.title} :`, /2 images/.test(card.title) && card.fields.some((v) => v.includes('/img/big.png?x=1') && v.includes('/img/missing.png')));
  check('   rien téléchargé avant validation :', hits.length === 0);
  await panel.screenshot({ path: shot('pages-images-card.png') });
  await panel.click('.confirm .primary');
  await answered(1);
  let p1 = (await pages())[0];
  check('image intégrée (webp) :', /<img id="a" src="data:image\/webp;base64,/.test(p1?.html || ''));
  check('image manquante → cadre gris :', /url\('data:image\/svg\+xml;base64,/.test(p1?.html || ''));
  check('plus aucune adresse distante :', !p1.html.includes(`${base}/img/`));
  check(`téléchargement sans cookie ni référent (${hits.length} requêtes) :`, hits.length === 2 && hits.every((h) => !h.cookie && !h.referer));
  check('compte rendu au modèle :', /Images intégrées : 1\/2/.test(await panel.textContent('.msg.assistant:not(.live) .body')));
  const viewer1 = (await ctx.pages()).find((p) => p.url().includes(`viewer.html?id=${p1.id}`));
  if (viewer1) {
    await viewer1.waitForFunction(() => document.title === 'Émissions');
    const f1 = await sandboxFrame(viewer1);
    const frame = () => f1;
    await frame().waitForSelector('#a');
    await viewer1.waitForTimeout(300);
    const dims = await frame().$eval('#a', (i) => [i.naturalWidth, i.naturalHeight]);
    check(`image affichée et réduite (${dims.join('×')}) :`, dims[0] === 1200 && dims[1] === 800);
    check('bouton « Contenu externe : bloqué » :', (await viewer1.textContent('#external')) === 'Contenu externe : bloqué');
  } else check('visionneuse ouverte :', false);

  // 2. Retouche : le modèle voit mia-img:N, pas les données ; elles sont remises à l'enregistrement, sans nouveau téléchargement.
  hits.length = 0;
  script = [{ name: 'read_web_page', args: { id: p1.id } }];
  await ask('Montre-moi le code');
  await answered(2);
  const read = requests.at(-1).messages.at(-1).content;
  check('lecture : mia-img:0, sans base64 :', read.includes('src="mia-img:0"') && !read.includes('base64'));
  script = [{ name: 'update_web_page', args: { id: p1.id, html: '<!doctype html><html><body><h1>Émissions (v2)</h1><img id="a" src="mia-img:0"></body></html>' } }];
  await ask('Change le titre');
  await answered(3);
  const p1b = (await pages()).find((p) => p.id === p1.id);
  check('retouche : image conservée, sans carte ni téléchargement :', p1b.html.includes('Émissions (v2)') && p1b.html.includes(p1.html.match(/data:image\/webp;base64,[^"]+/)[0]) && hits.length === 0);

  // 3. Une page sans contenu externe ne charge rien du réseau, même si son HTML le demande.
  const leaky = { id: 'leaky-0000-4000-8000-000000000000', title: 'Fuite', html: `<!doctype html><html><body><img id="x" src="${base}/img/big.png?leak=secret"></body></html>`, createdAt: Date.now(), updatedAt: Date.now(), state: [] };
  await sw.evaluate((p) => chrome.storage.local.get('pages').then(({ pages = [] }) => chrome.storage.local.set({ pages: [p, ...pages] })), leaky);
  hits.length = 0;
  const v = await ctx.newPage(); v.on('pageerror', (e) => errors.push('viewer ' + e.message));
  v.on('dialog', (d) => { console.log('   rappel du risque :', /adresse IP/.test(d.message())); d.accept(); });
  await v.goto(`chrome-extension://${id}/viewer/viewer.html?id=${leaky.id}`);
  await v.waitForFunction(() => document.title === 'Fuite');
  let vframe = await sandboxFrame(v);
  const vf = () => vframe;
  await vf().waitForSelector('#x'); await v.waitForTimeout(800);
  check('page bloquée : image distante non chargée, serveur non contacté :', (await vf().$eval('#x', (i) => i.naturalWidth)) === 0 && hits.length === 0);

  // 4. Bouton de la visionneuse : rappel du risque, puis la page charge l'image en direct.
  await v.click('#external');
  await v.waitForFunction(() => document.getElementById('external').textContent === 'Contenu externe : autorisé');
  vframe = await sandboxFrame(v);
  await vf().waitForSelector('#x'); await vf().waitForFunction(() => document.getElementById('x').naturalWidth > 0, null, { timeout: 5000 }).catch(() => {});
  check('contenu externe autorisé : image chargée en direct :', (await vf().$eval('#x', (i) => i.naturalWidth)) === 2400 && (await pages()).find((p) => p.id === leaky.id).external === true);
  await v.screenshot({ path: shot('pages-images-external.png') });

  // 5. Contenu externe demandé au modèle : carte avec rappel du risque et sites contactés.
  script = [{ name: 'create_web_page', args: { title: 'Météo en direct', external_content: true, html: `<!doctype html><html><body><script src="https://cdn.example.com/chart.js"></script><img src="${base}/img/big.png"></body></html>` } }];
  await ask('Une page météo qui se met à jour, contenu externe autorisé');
  await panel.waitForSelector('.confirm');
  const card2 = await panel.$eval('.confirm', (c) => ({ title: c.querySelector('strong').textContent, note: c.querySelector('.note').textContent, fields: [...c.querySelectorAll('textarea, input')].map((f) => f.value) }));
  check(`carte : ${card2.title} :`, /contenu externe/.test(card2.title) && /adresse IP/.test(card2.note) && card2.fields.some((x) => x.includes('cdn.example.com') && x.includes('127.0.0.1')));
  await panel.click('.confirm .primary');
  await panel.waitForFunction(() => [...document.querySelectorAll('.msg.assistant:not(.live)')].some((m) => m.textContent.includes('Contenu externe chargé en direct')), null, { timeout: 20000 });
  const meteo = (await pages()).find((p) => p.title === 'Météo en direct');
  check('page en contenu externe, images non intégrées :', meteo?.external === true && meteo.html.includes(`${base}/img/big.png`));
  await panel.screenshot({ path: shot('pages-images-panel.png') });

  // 6. Galerie : badge « Contenu externe ».
  const g = await ctx.newPage(); g.on('pageerror', (e) => errors.push('gallery ' + e.message));
  await g.goto(`chrome-extension://${id}/viewer/pages.html`);
  await g.waitForSelector('.card');
  check('galerie : badge sur les 2 pages externes :', (await g.$$('.card .ext')).length === 2);

  check('erreurs de page :', !errors.length || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
