// Citer un passage d'une réponse de Mia : barre à la sélection (Citer, Supprimer, Corriger…), puces au-dessus
// de la saisie, passages joints au message envoyé (numérotés s'il y en a plusieurs) ; rien n'est envoyé au clic.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');

const REPLY = '## CR 30/11\n\nParticipants : Erwan, Nadiya, Sergei.\n\nLes noms sont approximatifs dans la transcription.';
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: REPLY } }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-quote'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  await p.fill('#input', 'Fais le CR'); await p.press('#input', 'Enter');
  await p.waitForSelector('.msg.assistant:not(.live) .actions');

  // Sélectionne un passage d'une réponse (comme à la souris), puis relâche.
  const select = (needle) => p.evaluate((n) => {
    const body = [...document.querySelectorAll('.msg.assistant .body')].at(-1);
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const i = node.textContent.indexOf(n);
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + n.length);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      document.getElementById('messages').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return true;
    }
    return false;
  }, needle);

  check('rien à la sélection d’un message de l’utilisateur :', await p.evaluate(() => {
    const r = document.createRange(); r.selectNodeContents(document.querySelector('.msg.user'));
    window.getSelection().removeAllRanges(); window.getSelection().addRange(r);
    document.getElementById('messages').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return new Promise((ok) => setTimeout(() => ok(document.getElementById('quote-bar').hidden), 50));
  }));
  await select('Les noms sont approximatifs');
  await p.waitForSelector('#quote-bar:not([hidden])');
  check('barre affichée : Citer, Supprimer, Corriger… :', (await p.$$eval('#quote-bar button', (b) => b.map((x) => x.textContent))).join() === 'Citer,Supprimer,Corriger…');
  check('380 px : barre dans la fenêtre :', await p.$eval('#quote-bar', (b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
  await p.screenshot({ path: shot('chat-quote-bar.png') });
  await p.click('#quote-bar button:has-text("Supprimer")');
  check('Supprimer : puce, barre masquée, rien envoyé :', (await p.textContent('#chips')).includes('Supprimer · « Les noms sont approximatifs »') && await p.isHidden('#quote-bar') && requests.length === 1);

  await select('Nadiya');
  await p.waitForSelector('#quote-bar:not([hidden])');
  await p.click('#quote-bar button:has-text("Corriger")');
  check('Corriger… : 2e passage numéroté, saisie préparée :', (await p.inputValue('#input')) === '[2] ' && (await p.textContent('#chips')).includes('[2] Corriger · « Nadiya »'));
  await p.screenshot({ path: shot('chat-quote-chips.png') });
  await p.type('#input', 'Nadia');
  await p.press('#input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  const sent = requests.at(-1).messages.filter((m) => m.role === 'user').at(-1).content;
  const text = typeof sent === 'string' ? sent : sent.map((x) => x.text || '').join('');
  check('envoyé : correction puis passages numérotés :', /\[2\] Nadia\s+Passages de ta réponse :\n\[1\] « Les noms sont approximatifs » → à supprimer\n\[2\] « Nadiya » → à corriger/.test(text));
  check('puces retirées après l’envoi :', !(await p.textContent('#chips')).includes('Corriger'));
  // Désactivée dans les réglages : plus de barre.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, quoteBar: false } }); });
  await p.waitForFunction(() => true); await p.waitForTimeout(300);
  await select('Nadiya'); await p.waitForTimeout(100);
  check('réglage décoché : pas de barre :', await p.isHidden('#quote-bar'));
  check(`aucune erreur de page (${errors.join(' | ')}) :`, !errors.length);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
