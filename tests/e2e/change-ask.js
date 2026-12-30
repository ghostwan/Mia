// Question sur une nouveauté (à l'essai) : clic sur une ligne → conversation où elle est accrochée, passages du guide
// envoyés au modèle ; second clic → la même ; sélection de texte et interrupteur coupé : rien.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const asked = [];
const srv = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (!req.url.includes('/chat/completions')) return res.end('{"data":[]}');
    asked.push(body);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Voici ce que ça change.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => { srv.listen(0, '127.0.0.1', r); });
  const ctx = await chromium.launchPersistentContext(tmp('change-ask'), { channel: 'chromium', headless: true, viewport: { width: 900, height: 800 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const open = async (trial) => {
    await sw.evaluate(([port, on]) => chrome.storage.local.set({ settings: { experimental: { trial: on }, provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${port}/v1` }, model: { custom: 'm' } } }), [srv.address().port, trial]);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${ID}/changelog/changelog.html`);
    await p.waitForSelector('.release li');
    return p;
  };
  const off = await open(false);
  await off.waitForTimeout(300);
  verify('coupé : lignes ordinaires', await off.locator('.askable').count() === 0);
  await off.close();

  const p = await open(true);
  await p.waitForSelector('.askable .ask');
  // Sélectionner un passage à la souris n'envoie rien.
  const box = await p.locator('.askable', { hasText: 'Conversation temporaire' }).first().boundingBox();
  await p.mouse.move(box.x + 30, box.y + 12); await p.mouse.down(); await p.mouse.move(box.x + 200, box.y + 12, { steps: 5 }); await p.mouse.up();
  const selected = await p.evaluate(() => getSelection().toString());
  await p.waitForTimeout(500);
  verify('passage sélectionné : rien n’est envoyé', selected.length > 3, '|', !asked.length);
  await p.evaluate(() => getSelection().removeAllRanges());
  const second = p.locator('.askable', { hasText: 'Minuteur pour mesurer' }).first();
  const [chat] = await Promise.all([ctx.waitForEvent('page'), second.click({ position: { x: 60, y: 10 } })]);
  chat.on('pageerror', (e) => errors.push(e.message));
  await chat.waitForFunction(() => document.querySelector('.msg.assistant:not(.live) .body')?.textContent.includes('Voici ce que'), null, { timeout: 20000 });
  const sent = asked.find((b) => b.includes('Minuteur pour mesurer')) || '';
  verify('le modèle reçoit la nouveauté', sent.includes('2.5.0'), '| et le guide', sent.includes('Guide de Mia (extraits'));
  same('question affichée', await chat.locator('.msg.user').count(), 1);
  same('sujet accroché en haut du fil', await chat.locator('#context .t').innerText(), 'Minuteur pour mesurer le temps passé sur un ticket.');
  await chat.setViewportSize({ width: 380, height: 700 });
  await chat.screenshot({ path: shot('change-ask-chat.png') });
  // Même ligne : la conversation déjà ouverte, sans nouvelle question.
  const tabs = ctx.pages().length; const questions = asked.length;
  await p.bringToFront(); await second.click({ position: { x: 60, y: 10 } });
  await chat.waitForFunction(() => document.visibilityState === 'visible');
  await p.waitForTimeout(500);
  verify('second clic : conversation reprise', ctx.pages().length === tabs, '| sans nouvelle question', asked.length === questions);
  await p.bringToFront();
  await p.mouse.move(0, 0); await second.hover();
  await p.screenshot({ path: shot('change-ask.png') });
  for (const width of [470, 380]) {
    await p.setViewportSize({ width, height: 800 });
    verify(`${width} px : rien ne déborde`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: shot(`change-ask-${width}.png`) });
  }
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
