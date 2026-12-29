// Cases à cocher d'une réponse : cliquables une fois la réponse finie, gardées dans la conversation, signalées à Mia
// avec le message suivant (une seule fois), rien n'étant envoyé au clic. Conversation d'avant (sans `ticks`) comprise.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');

const REPLY = ['Avant la mise en production :', '', '```md', '- [ ] exemple dans du code', '```', '', '- [ ] Relire la **PR** avec [la doc](https://doc.test/a)', '- [x] Lancer les tests',
  '  - [ ] Tests sur un appareil Android un peu ancien, pour vérifier que rien ne déborde', '', '> 1. [ ] Prévenir l’équipe', '', '1. [ ] Taguer'].join('\n');
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: REPLY } }] })}\n\n`);
    await gate;
    res.end('data: [DONE]\n\n');
  });
});
let open; let gate = new Promise((r) => { open = r; });
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-tasks'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [
    { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } },
    [{ id: 'recent', mode: 'global', title: 'Récente', pageKeys: [], messages: [{ role: 'user', text: 'Salut' }, { role: 'assistant', text: 'Salut.' }], updatedAt: Date.now() },
      { id: 'vieux', mode: 'global', title: 'Ancienne liste', pageKeys: [], messages: [{ role: 'user', text: 'Liste' }, { role: 'assistant', text: '- [ ] Farine\n- [ ] Œufs' }], updatedAt: Date.now() - 1000 }]]);
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const send = async (text) => { const n = requests.length; await p.fill('#input', text); await p.press('#input', 'Enter'); while (requests.length === n) await p.waitForTimeout(20); };
  const done = (n) => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
  const boxes = (n = 0) => p.locator('.msg.assistant').nth(n).locator('li.task > input');
  const stored = (find) => sw.evaluate(async (t) => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.title === t), find);
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const lastUser = () => JSON.stringify(requests.at(-1).messages.at(-1).content);

  await send('Que vérifier ?');
  await p.waitForSelector('.msg.live li.task');
  check('réponse en cours : cases figées', await p.$$eval('.msg.live li.task > input', (l) => l.length > 0 && l.every((b) => b.disabled)));
  open(); await done(1);
  check('réponse finie : 5 cases actives (pas celle du bloc de code)', (await boxes().count()) === 5 && await boxes().evaluateAll((l) => l.every((b) => !b.disabled)));
  check('   nom accessible sans balises', (await boxes().nth(0).getAttribute('aria-label')) === 'Relire la PR avec la doc');

  await boxes().nth(0).click(); await boxes().nth(1).click(); await boxes().nth(3).click(); await boxes().nth(4).click(); await boxes().nth(4).click();
  const want = REPLY.replace('[ ] Relire', '[x] Relire').replace('[x] Lancer', '[ ] Lancer').replace('[ ] Prévenir', '[x] Prévenir');
  check('texte gardé : bonnes lignes, code intact', await until(async () => (await stored('Que vérifier ?')).messages[1].text === want && (await stored('Que vérifier ?')).ticks.length === 3));
  check('rien envoyé au clic', requests.length === 1);
  check('réponse retouchée datée, avec l\'empreinte de son texte d\'origine (fusion par réponse)', await until(async () => { const m = (await stored('Que vérifier ?')).messages[1]; return m.editedAt > 0 && /^\d+:/.test(m.origin); }));
  check('ligne barrée, sous-tâche non cochée intacte', await p.$$eval('li.task > .task-text', (l) => l.map((x) => getComputedStyle(x).textDecorationLine).join() === 'line-through,none,none,line-through,none'));
  await p.locator('.msg.assistant').screenshot({ path: shot('chat-tasks-380.png') });

  // Rechargement : l'état et ce qui reste à signaler sont gardés.
  await p.reload(); await p.waitForSelector('#model option', { state: 'attached' });
  const openConv = async (title) => { await p.click('#btn-history'); await p.click(`#history-list .conv:has-text("${title}")`); await p.waitForSelector('.msg.assistant li.task'); };
  await openConv('Que vérifier ?');
  check('après rechargement : cases gardées', await boxes().evaluateAll((l) => l.map((b) => +b.checked).join('') === '10010'));

  await send('Que me reste-t-il ?'); await done(2);
  check('message suivant : cases changées signalées', lastUser().includes('- [x] Relire la **PR**') && lastUser().includes('- [ ] Lancer les tests') && lastUser().includes('- [x] Prévenir') && !lastUser().includes('Taguer'));
  check('   absentes du message affiché', (await p.locator('.msg.user').last().textContent()).trim() === 'Que me reste-t-il ?');
  check('   historique du modèle inchangé', requests.at(-1).messages.find((m) => m.role === 'assistant').content === REPLY);
  await send('Et ensuite ?'); await done(3);
  check('signalées une seule fois', !lastUser().includes('Cases que'));
  check('   date de retouche gardée après les messages suivants', await until(async () => (await stored('Que vérifier ?')).messages[1].editedAt > 0));

  // Régénérer : la case de la réponse remplacée n'est plus signalée.
  await boxes(2).nth(4).click();
  const n = requests.length;
  await p.click('.msg.assistant:last-child button[title="Régénérer"]');
  await until(() => requests.length > n); await done(3);
  await send('Suite'); await done(4);
  check('réponse régénérée : rien à signaler', !lastUser().includes('Cases que'));

  // Conversation d'avant cette fonction.
  await openConv('Ancienne liste');
  await boxes().nth(1).click();
  check('conversation existante : case gardée', await until(async () => (await stored('Ancienne liste')).messages[1].text === '- [ ] Farine\n- [x] Œufs'));
  const order = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.map((c) => c.title).join());
  check('   place dans l’historique inchangée', order === 'Que vérifier ?,Récente,Ancienne liste');

  await p.setViewportSize({ width: 470, height: 700 });
  check('rien ne déborde', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check('aucune erreur de page', !errors.length); if (errors.length) console.error(errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
