// Échange supprimé : corbeille au survol de la question, la question et sa réponse partent, « Annuler » et Ctrl+Z les remettent,
// le modèle ne les relit plus, un second panneau suit, et une conversation vidée quitte l'historique.
const { chromium } = require('playwright');
const { EXT, ID, FIX, tmp, shot, verify, same } = require('../lib');
const http = require('http');
const fs = require('fs');
const path = require('path');

const requests = [];
let gate = Promise.resolve();
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Nouvelle réponse.' } }] })}\n\n`);
    await gate;
    res.end('data: [DONE]\n\n');
  });
});
const LONG = `Peux-tu relire ce passage et me dire ce qui cloche ? ${'Il est assez long pour remplir toute la largeur de la bulle. '.repeat(3)}`.trim();
const TALK = [{ role: 'user', text: 'Capitale du Pérou ?' }, { role: 'assistant', text: 'Lima.' },
  { role: 'user', text: LONG }, { role: 'assistant', text: 'Hors sujet : parlons plutôt de **cuisine**.', pinned: 5 },
  { role: 'user', text: 'Et celle du Chili ?' }, { role: 'assistant', text: 'Santiago.\n\n- [ ] Vérifier la carte' }];

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('chat-delete'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  // Conversations d'avant : rien de nouveau à y lire.
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [
    { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, model: { custom: 'mock' } },
    [{ id: 'a', mode: 'global', title: 'Capitales', pageKeys: [], updatedAt: Date.now() - 2000, messages: TALK },
      { id: 'b', mode: 'global', title: 'Autre sujet', pageKeys: [], updatedAt: Date.now() - 1000, messages: [{ role: 'user', text: 'Salut' }, { role: 'assistant', text: 'Bonjour.' }] }]]);
  const errors = [];
  const openPage = async () => {
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await page.waitForSelector('#model option', { state: 'attached' });
    return page;
  };
  const openConv = async (page, title) => { await page.click('#btn-history'); await page.click(`#history-list .conv:not(.conv-pin):has-text("${title}")`); await page.waitForSelector('.msg.assistant .actions'); };
  const p = await openPage();
  const stored = (id) => sw.evaluate(async (c) => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((x) => x.id === c), id);
  const texts = async (id) => (await stored(id))?.messages.map((m) => m.text);
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const kept = (id, want) => until(async () => JSON.stringify(await texts(id)) === JSON.stringify(want));
  const shown = (page = p) => page.$$eval('#messages > .msg', (l) => l.map((n) => (n.querySelector('.bubble, .body')?.textContent || '').slice(0, 12)));
  const ask = (t, page = p) => page.locator('.msg.user', { hasText: t });
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const all = TALK.map((m) => m.text); const less = all.filter((_, i) => i !== 2 && i !== 3);
  const remove = async (t) => { await ask(t).hover(); await ask(t).locator('.q-del').click(); };

  // Ctrl+Z hors de la saisie : dans la saisie, il annule d'abord ce qu'on vient d'y écrire.
  const undo = async () => { await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Control+z'); };
  await openConv(p, 'Capitales');
  await p.mouse.move(370, 690);
  const del = ask('relire').locator('.q-del');
  verify('corbeille cachée tant que la question n’est pas survolée', (await del.evaluate((b) => getComputedStyle(b).opacity)) === '0');
  const wide = await ask('relire').locator('.bubble').boundingBox();
  await ask('relire').hover();
  const b = await del.boundingBox(); const bubble = await ask('relire').locator('.bubble').boundingBox();
  verify('au survol : à gauche de la bulle, dans le panneau', (await del.evaluate((x) => getComputedStyle(x).opacity)) === '1' && b.x >= 0 && b.x + b.width <= bubble.x && await fits(), JSON.stringify({ b, bubble }));
  verify('   la bulle garde sa largeur', Math.abs(bubble.width - wide.width) < 1 && bubble.width > 300);
  same('   annoncée', await del.getAttribute('title'), 'Supprimer cette question et sa réponse');
  await del.hover();
  same('corbeille visée : la question et sa réponse s’estompent, pas les autres', await p.$$eval('#messages > .msg', (l) => l.map((n) => n.classList.contains('going'))), [false, false, true, true, false, false]);
  await p.screenshot({ path: shot('chat-delete-380.png') });

  await del.click();
  verify('question et réponse supprimées, le reste intact', await kept('a', less));
  same('   à l’écran aussi', (await shown()).length, 4);
  verify('   épingle partie avec la réponse', await p.locator('#pins').isHidden());
  same('   place dans l’historique inchangée', (await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.map((c) => c.id).join())), 'a,b');
  same('   annoncé, avec « Annuler »', await p.textContent('#fix-note span'), 'Question et réponse supprimées');
  verify('   rien ne déborde', await fits());
  await p.screenshot({ path: shot('chat-delete-undo-380.png') });
  await p.click('#fix-note button');
  verify('« Annuler » les remet à leur place', await kept('a', all) && (await shown()).length === 6);
  verify('   épingle revenue', await p.locator('#pins').isVisible() && (await stored('a')).messages[3].pinned === 5);

  await remove('relire'); await kept('a', less);
  await p.keyboard.press('Control+z');
  verify('Ctrl+Z les remet aussi', await kept('a', all));

  // Case cochée dans une réponse plus bas, puis échange supprimé : la coche suit sa réponse.
  await p.locator('.msg.assistant li.task > input').check();
  const ticked = all.map((t) => t.replace('- [ ]', '- [x]')); const tickedLess = ticked.filter((_, i) => i !== 2 && i !== 3);
  await kept('a', ticked);
  await remove('relire'); await kept('a', tickedLess);
  same('coche recalée sur sa réponse', (await stored('a')).ticks?.map((t) => t.index), [3]);

  // Un second panneau, ouvert sur la même conversation : il suit, et son enregistrement ne ramène rien.
  await p.click('#fix-note button'); await kept('a', ticked);
  const q = await openPage(); await openConv(q, 'Capitales');
  await remove('relire'); await kept('a', tickedLess);
  verify('second panneau : échange parti là aussi', await until(async () => (await shown(q)).length === 4));
  await p.keyboard.press('Control+z'); await kept('a', ticked);
  verify('   et revenu avec l’annulation', await until(async () => (await shown(q)).length === 6));
  await remove('relire'); await kept('a', tickedLess);
  await until(async () => (await shown(q)).length === 4);
  await q.close();

  // Le modèle ne relit plus l'échange ; pendant sa réponse, aucune corbeille.
  let open; gate = new Promise((r) => { open = r; });
  await p.fill('#input', 'Et du Brésil ?'); await p.press('#input', 'Enter');
  await p.waitForSelector('.msg.live');
  verify('réponse en cours : pas de corbeille', !(await p.locator('.q-del').count()));
  await undo();
  verify('   ni d’annulation avant la fin', /dès que Mia a fini/.test(await p.textContent('#fix-note span')) && (await shown()).filter((t) => t.startsWith('Peux-tu')).length === 0);
  open(); await p.waitForFunction(() => !document.querySelector('.msg.live') && document.querySelectorAll('.msg.assistant .actions').length === 3);
  const sent = JSON.stringify(requests.at(-1).messages);
  verify('échange supprimé : plus envoyé au modèle', sent.includes('Capitale du Pérou') && sent.includes('Chili') && !sent.includes('relire') && !sent.includes('cuisine'));
  verify('   la case cochée lui est signalée', sent.includes('[x] Vérifier la carte'));
  verify('   corbeilles de retour, une par question', (await p.locator('.q-del').count()) === 3);
  await kept('a', [...tickedLess, 'Et du Brésil ?', 'Nouvelle réponse.']);
  await undo();
  verify('annulation après coup : l’échange reprend sa place', await kept('a', [...ticked, 'Et du Brésil ?', 'Nouvelle réponse.']));

  // Conversation vidée : elle quitte l'historique ; « Annuler » la ramène.
  await openConv(p, 'Autre sujet');
  await remove('Salut');
  verify('dernier échange supprimé : conversation vide, plus dans l’historique', await until(async () => !(await stored('b'))) && !(await p.locator('#messages > .msg').count()));
  await p.click('#fix-note button');
  verify('   « Annuler » la ramène', await kept('b', ['Salut', 'Bonjour.']) && (await shown()).length === 2);

  await p.setViewportSize({ width: 470, height: 700 });
  await openConv(p, 'Capitales');
  await ask('relire').hover();
  const b2 = await ask('relire').locator('.q-del').boundingBox(); const bubble2 = await ask('relire').locator('.bubble').boundingBox();
  verify('470 px : corbeille à gauche de la bulle, rien ne déborde', b2.x >= 0 && b2.x + b2.width <= bubble2.x && await fits());
  await p.screenshot({ path: shot('chat-delete-470.png') });
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();

  // Copilot CLI : sa session garde tout ce qu'elle a lu. Après une suppression, Mia en ouvre une autre, qui reçoit l'historique restant.
  const profile = tmp('chat-delete-cli');
  const launcher = path.join(tmp('launcher-delete'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('home-delete')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const cli = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 } });
  let [sw2] = cli.serviceWorkers(); if (!sw2) sw2 = await cli.waitForEvent('serviceworker');
  await sw2.evaluate(() => chrome.storage.local.set({ settings: { provider: 'copilot-cli' } }));
  const c = await cli.newPage(); c.on('pageerror', (e) => errors.push(e.message));
  await c.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await c.waitForSelector('#model option', { state: 'attached' });
  const say = async (t, n) => {
    await c.fill('#input', t); await c.press('#input', 'Enter');
    await c.waitForFunction((k) => !document.querySelector('.msg.live') && document.querySelectorAll('.msg.assistant .actions').length === k, n, { timeout: 25000 });
    return c.locator('.msg.assistant .body').last().textContent();
  };
  verify('CLI : première question, session neuve', /Consignes: true\. Historique: false/.test(await say('Première', 1)));
  verify('   deuxième : même session, rien à lui redonner', /Consignes: false\. Historique: false/.test(await say('Deuxième', 2)));
  await c.locator('.msg.user', { hasText: 'Première' }).hover();
  await c.locator('.msg.user', { hasText: 'Première' }).locator('.q-del').click();
  await c.waitForFunction(() => document.querySelectorAll('#messages > .msg').length === 2);
  verify('   après une suppression : nouvelle session, qui reçoit l’historique restant', /Consignes: true\. Historique: true/.test(await say('Troisième', 2)));
  verify('aucune erreur de page (CLI)', !errors.length, errors);
  await cli.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
