// Tableau d'une réponse à remplir : statut, cellules, clavier, brouillon gardé et signalé, report au propre.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');

const TABLE = ['**Tests Home iOS**, à finir pour le 8 janvier', '', '| # | Test | iOS | Statut | Remarques |', '|---|---|---|---|---|', '| 1 | Login | | ☐ | |', '| 2 | Geofencing | > 27 | ☐ | |', '| 3 | [Timeline](https://doc.test/t) | | ☐ | Avec une NSC |'].join('\n');
const requests = [];
let gate = Promise.resolve();
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Bien noté.' } }] })}\n\n`);
    await gate;
    res.end('data: [DONE]\n\n');
  });
});
const check = (label, ok) => { console.log(label, !!ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('chat-table'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  // Conversation d'avant cette fonction : ni `filled` ni `ticks`.
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [
    { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, model: { custom: 'mock' } },
    [{ id: 'a', mode: 'global', title: 'Migration', pageKeys: [], updatedAt: Date.now(), messages: [{ role: 'user', text: 'Tableau ?' }, { role: 'assistant', text: TABLE }] }]]);
  const errors = [];
  const openPage = async () => {
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await page.waitForSelector('#model option', { state: 'attached' });
    await page.click('#btn-history'); await page.click('#history-list .conv:not(.conv-pin):has-text("Migration")'); await page.waitForSelector('.msg.assistant td');
    return page;
  };
  const p = await openPage();
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await p.waitForTimeout(30); } return false; };
  const conv = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === 'a'));
  const row = async (n) => (await conv()).messages[1].text.split('\n')[3 + n];
  const cell = (n, c, page = p) => page.locator('.msg.assistant').first().locator('tbody tr').nth(n - 1).locator('td').nth(c);
  const status = (n) => cell(n, 3).locator('.cell-status');
  const done = (n) => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
  const lastUser = () => { const c = requests.at(-1).messages.at(-1).content; return typeof c === 'string' ? c : JSON.stringify(c); };
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  check('avant toute saisie : pas de « Reporter… »', !(await p.locator('.table-report').count()));
  await status(1).click();
  check('statut : un clic, OK', (await status(1).textContent()) === 'OK' && await until(async () => (await row(1)) === '| 1 | Login |  | ☑ |  |'));
  await status(2).focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  check('   au clavier, deux fois : KO', (await status(2).textContent()) === 'KO');
  await cell(2, 4).click();
  await p.keyboard.type('marche pas | bg');
  await p.screenshot({ path: shot('chat-table-edit-380.png') });
  await p.keyboard.press('Enter');
  check('cellule : Entrée garde', (await cell(2, 4).textContent()) === 'marche pas | bg' && await until(async () => (await row(2)) === '| 2 | Geofencing | > 27 | ☒ | marche pas \\| bg |'));
  await cell(1, 4).click(); await p.keyboard.type('zut'); await p.keyboard.press('Escape');
  check('   Échap annule', (await cell(1, 4).textContent()) === '' && !(await conv()).messages[1].text.includes('zut'));
  await cell(1, 2).click(); await p.keyboard.type('26'); await p.keyboard.press('Tab');
  check('   Tab : cellule suivante, statut sauté', (await cell(1, 2).textContent()) === '26' && await cell(1, 4).locator('textarea').evaluate((t) => t === document.activeElement));
  await p.keyboard.type('nickel'); await p.click('#input');
  check('   un clic ailleurs garde', await until(async () => (await row(1)) === '| 1 | Login | 26 | ☑ | nickel |'));
  const [tab] = await Promise.all([ctx.waitForEvent('page'), cell(3, 1).locator('a').click()]);
  await tab.close();
  check('   un lien s’ouvre, sans saisie', !(await p.locator('td textarea').count()));
  check('rien envoyé pendant la saisie', requests.length === 0);
  check('380 px : rien ne déborde', await fits());

  // Avancement de l'épingle.
  await p.locator('.msg.assistant').first().hover();
  await p.locator('.msg.assistant .pin').first().click();
  check('épingle : avancement et KO', (await p.textContent('.pin-state')) === '2 sur 3, 1 KO');

  // Second panneau : ce qu'on y remplit arrive ici.
  const q = await openPage();
  await cell(3, 2, q).click(); await q.keyboard.type('27.1'); await q.keyboard.press('Enter');
  check('rempli dans un autre panneau : repris ici', await until(async () => (await cell(3, 2).textContent()) === '27.1'));
  await q.close(); await p.bringToFront();

  // Une réponse qui se termine n'interrompt pas la saisie.
  let open; gate = new Promise((r) => { open = r; });
  await p.fill('#input', 'Que reste-t-il ?'); await p.press('#input', 'Enter');
  await p.waitForSelector('.msg.live'); await until(async () => requests.length === 1);
  const note = lastUser();
  check('message suivant : lignes changées, en entier', note.includes('Colonnes : # | Test | iOS | Statut | Remarques') && note.includes('- 2 | Geofencing | > 27 | ☒ | marche pas \\| bg (changé : Statut, Remarques)') && note.includes('- 3 | ') && note.includes('27.1'));
  await cell(3, 4).click(); await p.keyboard.type(' ou NSD');
  open(); await done(2);
  check('réponse finie : saisie toujours ouverte', (await cell(3, 4).locator('textarea').inputValue()) === 'Avec une NSC ou NSD');
  await p.keyboard.type('.'); await p.keyboard.press('Enter');
  check('   et gardée', await until(async () => (await row(3)).endsWith('| Avec une NSC ou NSD. |')));

  // Report : demande pré-remplie, rien ne part au clic ; le tableau joint est celui de l'envoi.
  const n = requests.length;
  await p.locator('.table-report').click();
  check('« Reporter… » : saisie pré-remplie, puce, rien envoyé', (await p.inputValue('#input')) === 'Reporte ce tableau dans ' && (await p.textContent('#chips')).includes('Tableau à reporter') && requests.length === n);
  await status(3).click();
  check('380 px : rien ne déborde avec la puce', await fits());
  await p.screenshot({ path: shot('chat-table-380.png') });
  await p.click('#input'); await p.keyboard.press('End'); await p.keyboard.type('https://wiki.test/page'); await p.keyboard.press('Enter');
  await done(3);
  const sent = lastUser();
  check('envoi : consigne, tableau à jour et destination', requests.length === n + 1 && sent.includes('n\'écris qu\'après son accord') && sent.includes('| ☑ | Avec une NSC ou NSD. |') && sent.includes('https://wiki.test/page'));
  check('   message affiché sans le tableau', (await p.locator('.msg.user .bubble').last().textContent()) === 'Reporte ce tableau dans https://wiki.test/page' && !(await p.textContent('#chips')).includes('Tableau'));
  await p.fill('#input', 'Merci'); await p.press('#input', 'Enter'); await done(4);
  check('signalé une seule fois', !lastUser().includes('Tableau'));

  // Supprimer une ligne : corbeille au survol, annulable, signalée au message suivant.
  const rows = () => p.locator('.msg.assistant').first().locator('tbody tr').count();
  const text = async () => (await conv()).messages[1].text;
  const del = p.locator('.msg.assistant').first().locator('.row-del');
  check('corbeille cachée hors du tableau', !(await del.isVisible()));
  await cell(3, 1).hover(); const other = (await del.boundingBox()).y;
  await cell(2, 1).hover(); const box = await del.boundingBox();
  check('corbeille au bord de la ligne survolée, dans le panneau', box.x >= 0 && box.y < other && await fits());
  await p.screenshot({ path: shot('chat-table-row-380.png') });
  const unmarked = await text();
  await status(3).click(); // changement pas encore signalé, sous la ligne supprimée : il la suit
  await until(async () => (await text()) !== unmarked); // l'enregistrement du clic suit de peu : l'attendre avant de noter le texte
  const marked = await text();
  await cell(2, 1).hover(); await del.click();
  check('ligne supprimée, les autres intactes', (await rows()) === 2 && await until(async () => (await text()) === marked.split('\n').toSpliced(5, 1).join('\n')));
  await p.screenshot({ path: shot('chat-table-row-undo-380.png') });
  await p.click('#fix-note button');
  check('« Annuler » la remet à sa place', (await rows()) === 3 && await until(async () => (await text()) === marked) && !(await p.isVisible('#fix-note')));
  await cell(2, 1).hover(); await del.click();
  await cell(1, 1).hover(); await del.click();
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z');
  check('Ctrl+Z, deux fois : tout est revenu', (await rows()) === 3 && await until(async () => (await text()) === marked));
  await cell(2, 4).click(); await p.keyboard.type(' (à revoir)'); await del.click();
  check('suppression pendant une saisie', (await rows()) === 2);
  await p.fill('#input', 'Et là ?'); await p.press('#input', 'Enter'); await done(5);
  const gone = lastUser();
  check('message suivant : ligne supprimée, et la bonne ligne pour la cellule changée', /supprimées[\s\S]*- 2 \| Geofencing/.test(gone) && gone.includes('- 3 | ') && gone.includes('(changé : Statut)') && !gone.includes('annulée'));
  await p.click('#messages', { position: { x: 5, y: 5 } }); await p.keyboard.press('Control+z');
  check('annulée après l’envoi : ligne revenue', (await rows()) === 3);
  await p.fill('#input', 'Et maintenant ?'); await p.press('#input', 'Enter'); await done(6);
  check('   et Mia l’apprend', lastUser().includes('suppression annulée'));

  await p.reload(); await p.waitForSelector('#model option', { state: 'attached' });
  await p.click('#btn-history'); await p.click('#history-list .conv:not(.conv-pin)'); await p.waitForSelector('.msg.assistant td');
  check('après rechargement : tout est gardé, « Reporter… » compris', (await cell(1, 4).textContent()) === 'nickel' && (await p.locator('.table-report').count()) === 1);
  await p.setViewportSize({ width: 900, height: 700 });
  await p.locator('.msg.assistant').first().scrollIntoViewIfNeeded();
  await p.screenshot({ path: shot('chat-table-900.png') });
  check('aucune erreur de page', !errors.length); if (errors.length) console.error(errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
