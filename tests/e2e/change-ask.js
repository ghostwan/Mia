// Question sur une nouveauté (à l'essai) : clic sur une ligne → panneau ouvert, conversation neuve, question envoyée au modèle
// avec les passages du guide ; sélection de texte et interrupteur coupé : rien.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, shot, verify } = require('../lib');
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
  const convs = () => sw.evaluate(async () => Object.values(await chrome.storage.local.get(null)).flat().filter((c) => /^Nouveauté : /.test(c?.title || '')));
  const until = async (fn) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await p.waitForTimeout(75); } throw new Error(`Délai dépassé : ${fn}`); };
  const second = p.locator('.askable', { hasText: 'Minuteur pour mesurer' }).first();
  await second.click({ position: { x: 60, y: 10 } });
  await until(() => asked.some((b) => b.includes('Minuteur pour mesurer')));
  const sent = asked.find((b) => b.includes('Minuteur pour mesurer'));
  verify('question envoyée au modèle', sent.includes('quoi correspond ce changement'), '| avec le guide', sent.includes('Guide de Mia (extraits)'));
  await until(async () => (await convs()).some((c) => c.title.includes('Minuteur') && c.messages.length > 1));
  const conv = (await convs()).find((c) => c.title.includes('Minuteur'));
  verify('conversation à part', conv.messages[0].text.startsWith('À quoi correspond ce changement ?'), '| réponse', conv.messages.at(-1).text.includes('Voici ce que'));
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
