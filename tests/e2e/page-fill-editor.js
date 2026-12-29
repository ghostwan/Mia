// Écrire dans un éditeur riche (Teams, Outlook…) : il tient son propre texte, et l'envoi part de là, pas de la page.
// Le collage y est pris ; un éditeur qui refuse tout est signalé et l'envoi à vide bloqué ; la carte montre le message.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const results = [];
let script = [];
// `riche` : le texte inséré s'affiche sans être retenu, comme CKEditor quand la sélection lui échappe ; seul le collage compte.
const PAGE = `<title>Discussion</title>
<div><div id="riche" contenteditable="true" role="textbox" aria-label="Message riche" style="min-height:30px"></div><button onclick="envoi('riche', this)">Envoyer</button></div>
<div><div id="simple" contenteditable="true" role="textbox" aria-label="Message simple" style="min-height:30px"></div><button onclick="envoi('simple')">Publier</button></div>
<div><div id="sourd" contenteditable="true" role="textbox" aria-label="Message sourd" style="min-height:30px"></div><button onclick="envoi('sourd')">Répondre</button></div>
<div role="textbox" aria-label="Enveloppe"><div contenteditable="true" id="dedans" style="min-height:30px"></div></div><p id="out"></p>
<script>
let retenu = '';
const riche = document.getElementById('riche'), sourd = document.getElementById('sourd');
riche.addEventListener('paste', (e) => { e.preventDefault(); const t = e.clipboardData.getData('text/plain'); setTimeout(() => { retenu = t; riche.innerText = t; }, 120); });
sourd.addEventListener('paste', (e) => e.preventDefault());
function envoi(id) { document.getElementById('out').textContent += '[' + id + ':' + (id === 'riche' ? retenu : document.getElementById(id).innerText) + ']'; }
</script>`;
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock-1"}]}'); }
    if (req.url === '/v1/chat/completions') {
      const last = JSON.parse(body).messages.at(-1);
      if (last.role === 'tool') results.push(last.content);
      const s = script.shift();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = s ? { tool_calls: [].concat(s).map((c, index) => ({ index, id: `c${Math.random().toString(36).slice(2)}`, function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : { content: 'Fait.' };
      return res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    }
    res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(PAGE);
  });
});
(async () => {
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('page-fill-editor'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock-1' }, experimental: { pageActions: true } }, panelMode: 'global' }), base);
  const page = await ctx.newPage(); await page.goto(`${base}/discussion`);
  const [{ id: tab_id }] = await sw.evaluate(() => chrome.tabs.query({ url: '*://127.0.0.1/*' }));
  const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.setViewportSize({ width: 380, height: 800 });
  panel.setDefaultTimeout(10000);
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  let n = 0;
  const send = async (t) => { n += 1; await panel.fill('#input', t); await panel.press('#input', 'Enter'); };
  const done = () => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
  // Carte affichée : son message ; réponse finie sans carte : null.
  const card = () => panel.waitForFunction((k) => {
    const c = document.querySelector('.confirm');
    if (c) return { text: c.querySelector('textarea')?.value ?? '', note: c.querySelector('.note').textContent };
    return document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k ? { none: true } : false;
  }, n).then((h) => h.jsonValue());
  const act = (name, args) => ({ name, args: { tab_id, ...args } });

  script = [act('page_elements', {})];
  await send('Liste'); await done();
  const list = results.at(-1);
  const ref = (label) => (list.match(new RegExp(`\\[(\\d+)\\][^\\n]*${label}`)) || [])[1];
  const text = 'Bonjour à tous,\nPoint demain à 10 h.';

  // Saisie et envoi demandés ensemble : la carte de l'envoi, préparée avant la saisie, montre le texte saisi entre-temps.
  script = [[act('page_fill', { ref: ref('Message riche'), value: text }), act('page_click', { ref: ref('Envoyer') })]];
  await send('Envoie');
  let c = await card();
  verify('carte d’envoi : le message qui va partir', c.text === text, c);
  verify('380 px : carte sans débordement', await panel.$eval('.confirm', (e) => e.scrollWidth <= e.clientWidth + 1));
  await panel.screenshot({ path: shot('page-fill-editor-carte.png') });
  await panel.click('.confirm .pilot'); await done();
  verify('éditeur riche : le message part entier', (await page.textContent('#out')) === `[riche:${text}]`, await page.textContent('#out'));

  script = [act('page_fill', { ref: ref('Message riche'), value: 'Second message' }), act('page_click', { ref: ref('Envoyer') })];
  await send('Encore');
  c = await card();
  verify('mode auto : saisie sans carte, envoi encore validé avec le message', /en pause/.test(c.note) && c.text === 'Second message', c);
  await panel.click('.confirm .primary'); await done();
  verify('second message parti, à la place du premier', (await page.textContent('#out')).endsWith('[riche:Second message]'), await page.textContent('#out'));

  script = [act('page_fill', { ref: ref('Message simple'), value: 'Un' }), act('page_fill', { ref: ref('Message simple'), value: 'Deux' }), act('page_fill', { ref: ref('Enveloppe'), value: 'Trois' })];
  await send('Simple'); await done();
  verify('zone sans gestion du collage : texte inséré, puis remplacé', (await page.innerText('#simple')).trim() === 'Deux', results.slice(-3));
  verify('enveloppe d’une zone de saisie : texte dans la vraie zone', (await page.innerText('#dedans')).trim() === 'Trois', results.at(-1));

  script = [act('page_fill', { ref: ref('Message sourd'), value: 'Perdu' }), act('page_click', { ref: ref('Répondre') })];
  await send('Sourd');
  c = await card();
  verify('texte refusé par l’éditeur : dit au modèle, avec quoi faire', results.some((r) => /^Erreur.*n'a pas pris le texte.*toujours vide.*coller/.test(r)), results.slice(-2));
  verify('envoi à vide : ni carte ni clic', c.none && /zone de saisie est vide/.test(results.at(-1)) && !/sourd/.test(await page.textContent('#out')), results.at(-1));

  // L'utilisateur colle lui-même : l'envoi redevient possible. Message changé pendant que la carte attend : rien ne part.
  await page.evaluate(() => { document.getElementById('sourd').textContent = 'Collé à la main'; });
  script = [act('page_click', { ref: ref('Répondre') })];
  await send('Envoie maintenant');
  c = await card();
  verify('texte collé par l’utilisateur : carte avec ce texte', c.text === 'Collé à la main', c);
  await page.evaluate(() => { document.getElementById('sourd').textContent = 'Autre chose'; });
  await panel.click('.confirm .primary'); await done();
  verify('message changé depuis la carte : rien n’est envoyé', /a changé depuis la validation/.test(results.at(-1)) && !/sourd/.test(await page.textContent('#out')), results.at(-1));
  verify('aucune erreur de page', !errors.length, errors.join(' '));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
