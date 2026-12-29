// « /clear » : la conversation est vidée (écran, modèle, stockage), « Annuler » la remet, une réponse en cours est arrêtée,
// un autre panneau suit, et une réunion reste attachée : elle est relue avec la question suivante.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const calls = [];
let slow = false;
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `Réponse ${calls.length}` } }] })}\n\n`);
    if (!slow) res.end('data: [DONE]\n\n');
  });
});
const sent = () => JSON.stringify(calls.at(-1).messages.filter((m) => m.role !== 'system'));

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('clear'), { channel: 'chromium', headless: true, viewport: { width: 380, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'] });
  ctx.setDefaultTimeout(15000);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const now = Date.now();
  await sw.evaluate(({ base, now }) => {
    const past = (id, title, contexts, extra) => ({ id, mode: 'global', title, updatedAt: now, pageKeys: [], ...(contexts ? { contexts } : {}), ...extra,
      messages: [{ role: 'user', text: `Question ${id}`, api: `ANCIEN_${id}` }, { role: 'assistant', text: `Ancienne réponse ${id}` }] });
    const meet = (id, text) => ({ id, title: `Point ${id}`, startedAt: now - 3600000, durationSec: 60, status: 'done', segments: [{ t: 0, speaker: 'Camille', text }] });
    return chrome.storage.local.set({
      settings: { provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock' } },
      recMeetings: [meet('m1', 'TRANSCRIPTION_1'), meet('m2', 'TRANSCRIPTION_2')],
      conversations: [
        past('c1', 'Point m1', [{ kind: 'event', ref: 'e1', title: 'Point m1', start: now - 3600000, end: now - 1800000, people: ['Paul'] }, { kind: 'meeting', ref: 'm1', title: 'Point m1' }], { untrusted: 'une page' }),
        past('reunion-m2', 'Réunion : Point m2'), past('c3', 'Question c3'), past('c4', 'Titre choisi')],
    });
  }, { base: `http://127.0.0.1:${server.address().port}/v1`, now });
  const open = async (id) => {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?conv=${id}`);
    await p.waitForSelector('.msg.assistant'); await p.waitForSelector('#model option', { state: 'attached' });
    return p;
  };
  const stored = (id) => sw.evaluate(async (i) => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === i), id);
  const clear = async (p, text = '/clear ') => { await p.fill('#input', text); await p.press('#input', 'Enter'); await p.waitForSelector('.clear-sep'); };
  const ask = async (p, text) => { await p.fill('#input', text); await p.press('#input', 'Enter'); await p.waitForSelector('.msg.assistant:not(.live) .actions'); };
  const saved = async (id, n) => { for (let i = 0; i < 100 && (await stored(id)).messages.length !== n; i++) await new Promise((r) => setTimeout(r, 50)); return stored(id); };

  // Réunion : échanges effacés, réunion gardée et relue.
  const p = await open('c1');
  const twin = await open('c1');
  await p.bringToFront();
  await p.click('#input'); await p.keyboard.type('/cle'); await p.waitForSelector('#popup .item');
  verify('proposée dans la liste', (await p.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent))).includes('/clear'));
  await p.keyboard.press('Enter'); same('   choisie, pas encore lancée', await p.inputValue('#input'), '/clear ');
  await p.keyboard.press('Enter'); await p.waitForSelector('.clear-sep');
  verify('écran vidé, sans appel au modèle', (await p.$$('.msg')).length === 1 && (await p.inputValue('#input')) === '' && calls.length === 0);
  verify('réunion toujours affichée', (await p.textContent('#context')).includes('Point m1'));
  let c = await saved('c1', 1);
  verify('stockage : échanges partis, titre et réunion gardés', !JSON.stringify(c).includes('ANCIEN') && c.title === 'Point m1' && c.contexts.length === 2 && c.untrusted === undefined);
  await twin.waitForSelector('.clear-sep');
  verify('autre panneau : vidé aussi, sans « Annuler »', (await twin.$$('.msg')).length === 1 && !(await twin.$('.clear-sep .link')));
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 800 }); verify(`${w} px : rien ne déborde`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.clear-sep').scrollWidth <= document.querySelector('.clear-sep').clientWidth && document.querySelector('.clear-sep').offsetHeight < 40)); await p.screenshot({ path: shot(`clear-${w}.png`) }); }

  await p.click('.clear-sep .link'); await p.waitForFunction(() => document.querySelectorAll('.msg').length === 2);
  c = await saved('c1', 2);
  verify('annuler : tout revient', c.messages[0].api === 'ANCIEN_c1' && c.untrusted === 'une page' && !c.reread);
  await twin.waitForFunction(() => !document.querySelector('.clear-sep') && document.querySelectorAll('.msg').length === 2);

  await clear(p); await ask(p, 'Qui parlait ?');
  verify('question suivante : transcription relue, rien d’avant', /TRANSCRIPTION_1/.test(sent()) && /Qui parlait/.test(sent()) && !/ANCIEN|Ancienne|Conversation vidée|Imprègne-toi/.test(sent()));
  verify('   « Annuler » retiré', !(await p.$('.clear-sep .link')));
  c = await saved('c1', 3); verify('   relue une seule fois', c.reread === undefined);

  // « Discuter de cette réunion » : la transcription n'était qu'une pièce jointe.
  const d = await open('reunion-m2');
  await clear(d, '/clear Que retenir ?');
  same('texte après la commande : rendu à la saisie', await d.inputValue('#input'), 'Que retenir ?');
  verify('   réunion rattachée', (await d.textContent('#context')).includes('Point m2'));
  await d.press('#input', 'Enter'); await d.waitForSelector('.msg.assistant:not(.live) .actions');
  verify('   et relue', /TRANSCRIPTION_2/.test(sent()) && !/ANCIEN/.test(sent()));

  // Titres : tiré de la première question, il part ; choisi, il reste.
  const t = await open('c3'); await clear(t); same('titre automatique effacé', (await saved('c3', 1)).title, '');
  const u = await open('c4'); await clear(u); same('titre choisi gardé', (await saved('c4', 1)).title, 'Titre choisi');

  // Échange supprimé juste avant : ⌘Z ne le ramène pas dans la conversation vidée.
  await ask(t, 'À supprimer'); await t.hover('.msg.user'); await t.click('.msg.user .q-del'); await t.waitForFunction(() => !document.querySelector('.msg.user'));
  await ask(t, 'Autre question'); await clear(t); await t.waitForFunction(() => document.querySelectorAll('.msg').length === 1);
  await t.press('#input', 'Control+z'); await t.waitForTimeout(300);
  verify('échange supprimé avant : pas de retour par Ctrl+Z', (await t.$$('.msg')).length === 1 && (await saved('c3', 1)).messages.length === 1);

  // Pendant une réponse : arrêtée, et elle ne revient pas.
  slow = true;
  await u.fill('#input', 'Longue question'); await u.press('#input', 'Enter');
  await u.waitForFunction(() => /Réponse \d/.test(document.querySelector('#messages').textContent));
  await u.fill('#input', '/clear '); await u.press('#input', 'Enter');
  await u.waitForFunction(() => document.querySelectorAll('.msg').length === 1 && document.querySelector('.clear-sep'));
  await u.waitForTimeout(800);
  c = await saved('c4', 1);
  verify('réponse en cours : arrêtée, tout est vidé', c.messages.length === 1 && !!c.messages[0].cleared && (await u.$$('.msg')).length === 1 && (await u.inputValue('#input')) === '');
  slow = false; await ask(u, 'Nouvelle question');
  verify('   la suite marche', /Nouvelle question/.test(sent()) && !/Longue question/.test(sent()));
  same('erreurs de page', errors, []);
  await ctx.close(); server.closeAllConnections(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
