// Corriger directement le texte d'une réponse : clic et frappe, mise en forme et liens gardés, lexique appris sans rien
// demander, Ctrl+Z (texte et lexique), signalé à Mia au message suivant, édition qui survit à la fin d'une réponse.
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same } = require('../lib');
const http = require('http');

const REPLY = '## Daily de Mael\n\nVu avec **Mael**, estimations pour OmniPlus Security, voir [Mael](https://doc.test/Mael) lundi\nSuite.\n\n- Un point\n- [ ] Relancer Mael\n\n| Qui | Quoi |\n|---|---|\n| Mael | MR |';
const requests = [];
const sorts = []; // appels de tri d'une correction
let verdict = () => '{"lexique":[1]}'; // ce que le modèle répond au tri (null : erreur)
let gate = Promise.resolve();
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const sort = JSON.parse(body);
    if (String(sort.messages[0].content).includes('a corrigé à la main')) {
      sorts.push(sort.messages[1].content);
      const content = await verdict();
      if (content === null) { res.writeHead(400); return res.end('{}'); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
    }
    requests.push(sort);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Noté.' } }] })}\n\n`);
    await gate;
    res.end('data: [DONE]\n\n');
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('chat-edit'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [
    { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, model: { custom: 'mock' } },
    [{ id: 'a', mode: 'global', title: 'Daily', pageKeys: [], updatedAt: Date.now(), messages: [{ role: 'user', text: 'Daily ?' }, { role: 'assistant', text: REPLY }] }]]);
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  await p.click('#btn-history'); await p.click('#history-list .conv:not(.conv-pin):has-text("Daily")'); await p.waitForSelector('.msg.assistant h2');
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const text = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === 'a').messages[1].text);
  const becomes = (want) => until(async () => (await text()) === want);
  const lexicon = () => sw.evaluate(async () => ((await chrome.storage.local.get('settings')).settings.transcription?.lexicon?.entries || []).map((e) => `${e.term}<${e.variants}`).join());
  const learned = (want) => until(async () => (await lexicon()) === want);
  // Rectangle d'un mot affiché (n-ième occurrence), pour cliquer dedans comme à la souris.
  const at = (word, n = 0) => p.evaluate(([w, k]) => {
    const walker = document.createTreeWalker(document.querySelector('.msg.assistant .body'), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) for (let i = node.data.indexOf(w); i >= 0; i = node.data.indexOf(w, i + 1)) {
      if (k--) continue;
      const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + w.length);
      node.parentElement.scrollIntoView({ block: 'center' });
      const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    return null;
  }, [word, n]);
  const dbl = async (word, n) => { const { x, y } = await at(word, n); await p.mouse.dblclick(x, y); await p.waitForSelector('.text-edit'); };
  const click = async (word, n) => { const { x, y } = await at(word, n); await p.mouse.click(x, y); await p.waitForSelector('.text-edit'); };

  // Mot en gras : double-clic, frappe, Entrée ; l'adresse du lien et les autres « Mael » ne bougent pas.
  await dbl('Mael', 1);
  await p.waitForSelector('#quote-bar:not([hidden])');
  same('sélection : mise en forme et « Citer »', await p.$$eval('#quote-bar:not([hidden]) button', (b) => b.filter((x) => x.checkVisibility()).map((x) => x.textContent || x.ariaLabel.split(' ')[0]).join()), 'Gras,Italique,Souligné,Couleur,Citer');
  await p.keyboard.type('Maelle');
  await p.screenshot({ path: shot('chat-edit-380.png') });
  await p.keyboard.press('Enter');
  const FIXED = REPLY.replace('**Mael**', '**Maelle**');
  verify('mot en gras corrigé, lui seul', await becomes(FIXED));
  verify('lexique appris sans rien demander', await learned('Maelle<Mael'), /Retenu pour vos transcriptions : « Mael » → « Maelle »/.test(await p.textContent('#fix-note')), !(await p.locator('#fix-note button').count()));
  verify('380 px : rien ne déborde', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({ path: shot('chat-edit-note-380.png') });

  // Ctrl+Z : le texte et le lexique.
  await p.keyboard.press('Control+z');
  verify('Ctrl+Z : texte rendu', await becomes(REPLY)); verify('   et lexique oublié', await learned(''));

  // Pendant la frappe, Ctrl+Z annule la frappe ; Échap annule tout.
  await dbl('OmniPlus'); await p.keyboard.type('Zut'); await p.keyboard.press('Control+z');
  verify('Ctrl+Z en cours de frappe : la frappe seule', (await p.textContent('.text-edit')).includes('OmniPlus') || (await p.textContent('.text-edit')).includes('Zu'));
  await p.keyboard.type('Rien'); await p.keyboard.press('Escape');
  verify('Échap : rien ne change', (await text()) === REPLY, (await p.textContent('.msg.assistant p')).includes('OmniPlus Security'));

  // Expression sélectionnée en entier : retenue en entier, signe compris.
  await click('OmniPlus');
  await p.evaluate(() => {
    const n = [...document.querySelector('.text-edit').childNodes].find((x) => x.data?.includes('OmniPlus Security'));
    const i = n.data.indexOf('OmniPlus Security'); window.getSelection().setBaseAndExtent(n, i, n, i + 17);
  });
  await p.keyboard.type('Home + Security'); await p.keyboard.press('Enter');
  verify('expression entière : texte et lexique', await becomes(REPLY.replace('OmniPlus Security', 'Home + Security')), await learned('Home + Security<OmniPlus Security'));
  await p.keyboard.press('Control+z'); await becomes(REPLY); await learned('');

  // Une date : seul le texte change. Un clic ailleurs garde.
  await dbl('lundi'); await p.keyboard.type('mardi'); await p.click('#input');
  const DAY = REPLY.replace('lundi', 'mardi');
  verify('date : texte changé, clic ailleurs garde', await becomes(DAY)); await p.waitForTimeout(100); same('   lexique intact', await lexicon(), '');
  await p.keyboard.type('brouillon'); await p.keyboard.press('Control+z');
  verify('Ctrl+Z dans la saisie après y avoir tapé : la saisie d’abord', (await text()) === DAY); await p.fill('#input', '');

  // Curseur dans un mot, espaces, tâche d'une liste, texte collé sur plusieurs lignes.
  await click('Un point'); await p.keyboard.press('End'); await p.keyboard.type(' de plus | ici'); await p.keyboard.press('Enter');
  const LIST = DAY.replace('- Un point', '- Un point de plus | ici');
  verify('ajout en fin de ligne', await becomes(LIST), JSON.stringify((await text()).split('\n').slice(5, 7)));
  await dbl('Relancer'); await p.keyboard.type('Appeler'); await p.keyboard.press('Enter');
  const TASK = LIST.replace('Relancer', 'Appeler');
  verify('élément à cocher', await becomes(TASK));
  await p.locator('li.task input').click();
  verify('   sa case marche toujours', await becomes(TASK.replace('[ ]', '[x]')));
  await p.click('.msg.assistant h2'); await p.keyboard.press('Control+z');
  verify('Ctrl+Z après une case cochée : le texte seul', await becomes(LIST.replace('[ ]', '[x]')));
  await p.keyboard.press('Escape');
  const NOW = LIST.replace('[ ]', '[x]');

  // Mise en forme cassée : refusée, texte rendu.
  await dbl('OmniPlus'); await p.keyboard.type('**gras**'); await p.keyboard.press('Enter');
  verify('mise en forme changée : refusé et dit', await until(() => p.isVisible('#banner')), (await text()) === NOW, (await p.textContent('.msg.assistant p')).includes('OmniPlus Security'));

  // Lien : il s'ouvre toujours.
  const [tab] = await Promise.all([ctx.waitForEvent('page'), p.locator('.msg.assistant a').click()]); await tab.close();
  verify('un lien s’ouvre, sans édition', !(await p.locator('.text-edit').count()));

  // La correction part avec le message suivant ; une réponse qui finit n'interrompt pas l'édition.
  let open; gate = new Promise((r) => { open = r; });
  await p.fill('#input', 'Suite ?'); await p.press('#input', 'Enter');
  await until(() => requests.length === 1);
  const sent = JSON.stringify(requests[0].messages.at(-1).content);
  verify('signalé à Mia', sent.includes('« lundi » corrigé en « mardi »'), !sent.includes('Appeler'), !sent.includes('Maelle'));
  await p.waitForSelector('.msg.live .body:has-text("Noté.")'); // le fil descend au premier texte : pas pendant le clic
  await dbl('OmniPlus'); await p.keyboard.type('Omni');
  open(); await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  await p.keyboard.type('Play'); await p.keyboard.press('Enter');
  verify('édition gardée quand une réponse se termine', await becomes(NOW.replace('OmniPlus', 'OmniPlay')), await learned('OmniPlay<OmniPlus'), (await text()).split('\n')[2]);

  // Tri par le modèle, réunion à l'appui : contresens → précision de la réunion, pas le lexique ; Ctrl+Z la retire.
  await sw.evaluate(async () => {
    const { conversations } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }));
    conversations.push({ id: 'b', mode: 'global', title: 'Rétro', pageKeys: [], updatedAt: Date.now() + 1000, contexts: [{ kind: 'meeting', ref: 'mtg-7', title: 'Rétro' }],
      messages: [{ role: 'user', text: 'Parlons-en' }, { role: 'assistant', text: 'Le bug est sur Android selon Lina.' }] });
    await chrome.storage.local.set({ conversations, recMeetings: [{ id: 'mtg-7', title: 'Rétro', startedAt: Date.now(), status: 'done', segments: [{ t: 0, speaker: 'Lina', text: 'Sur Android ça marche, le bug est ailleurs.' }] }] });
  });
  const notes = () => sw.evaluate(async () => ((await chrome.storage.local.get('recMeetings')).recMeetings[0].notes || []).map((n) => n.text).join());
  const back = async () => { await p.locator('.msg.assistant p').first().waitFor(); await p.waitForFunction(() => document.querySelector('.msg.assistant p').textContent.includes('Android')); };
  await p.click('#btn-history'); await p.click('#history-list .conv:not(.conv-pin):has-text("Rétro")'); await back();
  const lex = await lexicon();
  verdict = () => '{"lexique":[],"precision":"Le bug est sur iOS, pas sur Android.","reunion":"mtg-7"}';
  await dbl('Android'); await p.keyboard.type('iOS'); await p.keyboard.press('Enter');
  verify('contresens : précision de la réunion, lexique intact', await until(async () => (await notes()) === 'Le bug est sur iOS, pas sur Android.'), (await lexicon()) === lex, sorts.at(-1).includes('le bug est ailleurs'));
  verify('   ancien refus effacé', await p.isHidden('#banner'));
  await until(async () => /Précision ajoutée à « Rétro »/.test(await p.textContent('#fix-note')));
  verify('380 px : rien ne déborde', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({ path: shot('chat-edit-precision-380.png') });
  await p.keyboard.press('Control+z'); await back();
  verify('   Ctrl+Z la retire', await until(async () => (await notes()) === ''));
  // Modèle en échec : rien de retenu, la correction reste.
  verdict = () => null;
  await dbl('Android'); await p.keyboard.type('iOS'); await p.keyboard.press('Enter');
  verify('modèle en échec : dit, rien de retenu', await until(async () => /pas répondu/.test(await p.textContent('#fix-note'))), (await lexicon()) === lex, (await notes()) === '');
  // Pleine page : la note garde la largeur de la saisie, sans traverser l'écran.
  await p.setViewportSize({ width: 1400, height: 700 });
  verify('pleine page : note alignée sur la saisie', await p.evaluate(() => {
    const [note, foot] = ['#fix-note', 'footer'].map((s) => document.querySelector(s).getBoundingClientRect());
    return note.width > 0 && Math.abs(note.left - foot.left) <= 4 && Math.abs(note.right - foot.right) <= 4;
  }));
  await p.screenshot({ path: shot('chat-edit-large.png') });
  await p.setViewportSize({ width: 380, height: 700 });
  await p.keyboard.press('Control+z'); await back();
  // Ctrl+Z pendant le tri : rien n'est retenu ensuite.
  let answer; verdict = () => new Promise((r) => { answer = () => r('{"lexique":[1]}'); });
  await dbl('Android'); await p.keyboard.type('iOS'); await p.keyboard.press('Enter');
  await until(() => !!answer); await p.keyboard.press('Control+z'); await back(); answer(); await p.waitForTimeout(300);
  verify('Ctrl+Z pendant le tri : rien de retenu', (await lexicon()) === lex, await p.isHidden('#fix-note'));
  // Faute évidente : sans appel. Réglage décoché : jamais d'appel.
  const n = sorts.length;
  await dbl('selon'); await p.keyboard.type('selon'); await p.keyboard.press('Enter');
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, sortFixes: false } }); });
  await dbl('Lina'); await p.keyboard.type('Linaya'); await p.keyboard.press('Enter');
  verify('réglage décoché : d’après la forme, sans appel', await until(async () => (await lexicon()).includes('Linaya<Lina')), sorts.length === n);
  verify('aucune erreur de page', !errors.length, errors.join());
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
