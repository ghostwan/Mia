// Réponses épinglées : épingler, y aller et revenir, continuer le fil, avancement des cases, historique, désépingler.
const { chromium } = require('playwright');
const { EXT, tmp, shot, waitFor } = require('../lib');
const http = require('http');

const LIST = "Voici les tests **iOS** de la page de suivi.\n\n**Tests de l'application, à faire avant la fin de la semaine**\n- [ ] Login\n- [x] Notifications\n- [ ] Réglages";
const LONG = Array.from({ length: 40 }, (_, i) => `Ligne ${i + 1} d'une réponse.`).join('\n\n');
const requests = [];
let gate = Promise.resolve();
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse courte.' } }] })}\n\n`);
    await gate;
    res.end('data: [DONE]\n\n');
  });
});
const check = (label, ok) => { console.log(label, !!ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('pins'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  // Conversations d'avant : aucun champ `pinned`.
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [
    { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, model: { custom: 'mock' } },
    [{ id: 'a', mode: 'global', title: 'Migration', pageKeys: [], updatedAt: Date.now(), messages: [{ role: 'user', text: 'Tests ?' }, { role: 'assistant', text: LIST }, { role: 'user', text: 'Long' }, { role: 'assistant', text: LONG }] },
      { id: 'b', mode: 'global', title: 'Autre sujet', pageKeys: [], updatedAt: Date.now() - 1000, messages: [{ role: 'user', text: 'Salut' }, { role: 'assistant', text: 'Bonjour.' }] }]]);
  const errors = [];
  const openPage = async () => {
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await page.waitForSelector('#model option', { state: 'attached' });
    return page;
  };
  const openConv = async (page, title) => { await page.click('#btn-history'); await page.click(`#history-list .conv:not(.conv-pin):has-text("${title}")`); await page.waitForSelector('.msg.assistant .actions'); };
  const p = await openPage();
  const conv = (cid) => sw.evaluate(async (c) => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((x) => x.id === c), cid);
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const top = () => p.$eval('#messages', (m) => m.scrollTop);
  const atEnd = () => p.$eval('#messages', (m) => m.scrollHeight - m.scrollTop - m.clientHeight < 5);
  const seen = (n) => p.evaluate((i) => { const m = document.getElementById('messages').getBoundingClientRect(); const r = document.querySelectorAll('.msg.assistant')[i].getBoundingClientRect(); return r.top >= m.top && r.top < m.bottom; }, n);
  const pinOf = (n, page = p) => page.locator('.msg.assistant').nth(n).locator('.actions > .pin');
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.pin-row')].every((r) => r.getBoundingClientRect().height < 40 && r.scrollWidth <= r.clientWidth));

  await openConv(p, 'Migration');
  check('sans épingle : pas de ligne', await p.locator('#pins').isHidden());
  await pinOf(0).scrollIntoViewIfNeeded();
  const y = () => p.locator('.msg.assistant').first().evaluate((n) => Math.round(n.getBoundingClientRect().top));
  await p.locator('.msg.assistant').first().hover();
  const y0 = await y();
  await pinOf(0).click();
  await p.waitForSelector('#pins:not([hidden])');
  check('épingler ne déplace pas la lecture', Math.abs(await y() - y0) <= 1);
  check('ligne : intertitre et avancement', (await p.textContent('#pins .t')) === "Tests de l'application, à faire avant la fin de la semaine" && (await p.textContent('.pin-state')) === '1 sur 3');
  check('gardée avec la conversation', await until(async () => (await conv('a')).messages[1].pinned > 0));
  check('   place dans l’historique inchangée', (await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.map((c) => c.id).join())) === 'a,b');
  check('bouton enfoncé', (await pinOf(0).getAttribute('aria-pressed')) === 'true');

  // Aller et revenir : au milieu du fil, puis à la fin.
  await p.$eval('#messages', (m) => { m.scrollTop = 600; });
  await p.click('#pins .pin-go');
  check('un clic mène à la réponse', await seen(0) && await top() < 300);
  check('380 px : une ligne, rien ne déborde', await fits());
  await p.screenshot({ path: shot('pins-380.png') });
  await p.click('#pins >> text=Revenir');
  check('« Revenir » ramène au même endroit', Math.abs(await top() - 600) <= 1 && !(await p.locator('#pins >> text=Revenir').count()));

  // Continuer le fil ; une réponse qui se termine ne coupe pas la relecture d'une épingle.
  let open; gate = new Promise((r) => { open = r; });
  await p.fill('#input', 'Suite'); await p.press('#input', 'Enter');
  await p.waitForSelector('.msg.live');
  await until(atEnd);
  await p.click('#pins .pin-go');
  open(); await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 3);
  check('réponse finie pendant la relecture : la lecture ne bouge pas', await seen(0));
  check('   épingle gardée après la réponse', await until(async () => { const c = await conv('a'); return c.messages.length === 6 && c.messages[1].pinned > 0; }));
  check('   rien de l’épingle envoyé au modèle', !JSON.stringify(requests).includes('pinned'));
  await p.click('#pins >> text=Revenir');
  check('   retour en fin de fil', await until(atEnd));

  // Cases : avancement, puis proposition de désépingler.
  await p.click('#pins .pin-go');
  const box = p.locator('.msg.assistant').first().locator('li.task > input');
  await box.nth(0).click();
  check('avancement suivi', (await p.textContent('.pin-state')) === '2 sur 3');
  await box.nth(2).click();
  check('tout coché : « Terminé », désépingler proposé', (await p.textContent('.pin-state')) === 'Terminé' && await p.locator('#pins >> text=Désépingler').isVisible() && await fits());
  await p.screenshot({ path: shot('pins-done-380.png') });

  // Un second panneau, ouvert sur la même conversation : l'épingle retirée là-bas ne revient pas d'ici.
  const q = await openPage(); await openConv(q, 'Migration');
  await q.waitForSelector('#pins:not([hidden])');
  await pinOf(2, q).click();
  await p.waitForFunction(() => document.querySelector('#pins .pin-go .t')?.textContent === '2 réponses épinglées');
  await p.bringToFront();
  await p.click('#pins .pin-go');
  check('plusieurs épingles : liste dépliée', (await p.locator('.pin-list .pin-row').count()) === 2 && await fits());
  await p.setViewportSize({ width: 470, height: 700 });
  check('470 px : rien ne déborde', await fits());
  await p.screenshot({ path: shot('pins-list-470.png') });
  await p.locator('.pin-list .pin-go').first().click();
  check('   choix : la liste se replie', !(await p.locator('.pin-list').count()));
  await q.bringToFront(); await pinOf(2, q).click();
  await waitFor(q, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === 'a').messages.filter((m) => m.pinned).length === 1);
  await q.close(); await p.bringToFront();
  await p.waitForFunction(() => document.querySelectorAll('#pins .pin-state').length === 1);
  await p.fill('#input', 'Encore'); await p.press('#input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 4);
  check('épingle retirée ailleurs : ne revient pas', await until(async () => { const c = await conv('a'); return c.messages.length === 8 && !c.messages[5].pinned && c.messages[1].pinned > 0; }));

  // Historique : depuis une autre conversation.
  await openConv(p, 'Autre sujet');
  check('autre conversation : pas de ligne', await p.locator('#pins').isHidden());
  await p.click('#btn-history');
  const pinRow = p.locator('#history-list .conv-pin');
  check('historique : réponse en tête, avec sa conversation', (await pinRow.count()) === 1 && (await pinRow.locator('.conv-src').textContent()) === 'Terminé · Migration');
  await p.screenshot({ path: shot('pins-history-470.png') });
  await p.fill('#history-filter', 'bonjour');
  check('   filtre : épingle et intertitre masqués', await pinRow.isHidden() && await p.locator('.conv-sep').first().isHidden() && await p.locator('.conv-sep').last().isVisible());
  await p.fill('#history-filter', 'reglages');
  check('   filtre sur le texte de la réponse', await pinRow.isVisible());
  await pinRow.click();
  await p.waitForSelector('#pins:not([hidden])');
  check('   ouvre la conversation sur la réponse', await until(() => seen(0)));

  await p.click('#pins >> text=Désépingler');
  check('désépingler : ligne retirée, réponse intacte', await p.locator('#pins').isHidden() && await until(async () => { const m = (await conv('a')).messages[1]; return !('pinned' in m) && m.text.includes('- [x] Login'); }));
  check('aucune erreur de page', !errors.length); if (errors.length) console.error(errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
