// Mettre en forme un passage d'une réponse : gras, italique, souligné, couleur ; gardé dans le Markdown, annulable, signalé à Mia
// (« ne reporte pas les parties en rouge »), copié sans balises.
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same } = require('../lib');
const http = require('http');

const REPLY = '## Point projet\n\nVu avec **Paul Martin**, voir [la spec](https://doc.test/a_b) lundi\nSuite du `code` ici.\n\n- Budget validé\n  - Budget validé\n- [ ] Relancer Paul\n\n1. Budget validé\n\n> Note interne\n\n| Qui | Quoi |\n|---|---|\n| Paul | MR |';
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Noté.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('chat-format'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [
    { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, model: { custom: 'mock' } },
    [{ id: 'a', mode: 'global', title: 'Point', pageKeys: [], updatedAt: Date.now(), messages: [{ role: 'user', text: 'Point ?' }, { role: 'assistant', text: REPLY }] }]]);
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  await p.click('#btn-history'); await p.click('#history-list .conv:not(.conv-pin):has-text("Point")'); await p.waitForSelector('.msg.assistant h2');

  // Fonctions pures, sur le rendu réel.
  const pure = await p.evaluate(async (src) => {
    const { formatShown, shownText, marksAt, coloredPassages } = await import('/sidepanel/format.js');
    const { markdownToStorage } = await import('/lib/tools.js');
    const f = (text, word, mark, value = true, n = 0) => {
      const s = shownText(text); let i = -1; while (n-- >= 0) i = s.indexOf(word, i + 1);
      return formatShown(text, i, i + word.length, mark, value);
    };
    const red = f(src, 'Budget validé', 'color', 'red', 1);
    const many = f(src, 'lundiSuite du code ici.Budget', 'color', 'red');
    const link = f(src, 'avec Paul Martin, voir la', 'u');
    return {
      sub: red, many, link, linkBack: link && f(link, 'avec Paul Martin, voir la', 'u', ''),
      half: f(src, 'Martin', 'b', ''), word: f('Un mot', 'o', 'b'), inWord: f('anticonstitution', 'constit', 'i'), nest: f(f('un deux trois', 'deux', 'i'), 'un deux trois', 'b'),
      recolor: f(f('un deux trois', 'un deux', 'color', 'red'), 'deux trois', 'color', 'blue'), clear: f(red, 'Budget validé', 'color', '', 1) === src,
      spaces: f('un deux trois', ' deux ', 'b'), visual: f('Voir ![Titre](mia-visuel:ab1) ici', 'Voir', 'b'), url: f('Voir https://a.test/x_y ici', 'Voir https://a.test/x_y', 'b'),
      cell: marksAt(src, shownText(src).indexOf('MR'), shownText(src).indexOf('MR') + 2),
      passages: coloredPassages(many), storage: markdownToStorage('<span color="red">a <u>b</u></span>'),
    };
  }, REPLY);
  same('sous-point : lui seul, pas ses homonymes', pure.sub, REPLY.replace('  - Budget validé', '  - <span color="red">Budget validé</span>'));
  same('plusieurs lignes et un code en ligne', pure.many, REPLY.replace(' lundi\nSuite du `code` ici.', ' <span color="red">lundi</span>\n<span color="red">Suite du `code` ici.</span>').replace('- Budget validé', '- <span color="red">Budget</span> validé'));
  same('moitié d’un lien : il n’est pas coupé', pure.link, REPLY.replace('avec **Paul Martin**, voir [la spec]', '<u>avec **Paul Martin**, voir </u>[<u>la</u> spec]'));
  same('   et retour', pure.linkBack, REPLY);
  same('la moitié d’un gras retirée', pure.half, REPLY.replace('**Paul Martin**', '**Paul** Martin'));
  same('au milieu d’un mot', [pure.word, pure.inWord].join('|'), 'Un m**o**t|anti<i>constit</i>ution');
  same('gras autour d’italique', pure.nest, '**un _deux_ trois**');
  same('une couleur remplace l’autre', pure.recolor, '<span color="red">un</span> <span color="blue">deux trois</span>');
  verify('couleur retirée : texte d’origine', pure.clear);
  same('espaces des bords hors du gras', pure.spaces, 'un **deux** trois');
  same('repère de visuel : refusé plutôt que perdu', pure.visual, null);
  same('adresse nue : toujours un lien', pure.url, '<b>Voir https://a.test/x_y</b> ici');
  verify('tableau : pas de mise en forme', pure.cell.empty, pure.cell.locked);
  same('passages en rouge relevés', pure.passages.map((x) => `${x.color}:${x.text}`).join('|'), 'rouge:lundi|rouge:Suite du code ici.|rouge:Budget');
  same('Confluence : couleur et souligné', pure.storage, '<p><span style="color: #c92a2a;">a <u>b</u></span></p>');

  // À la souris et au clavier.
  const text = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === 'a').messages[1].text);
  const becomes = async (want) => { for (let i = 0; i < 100; i++) { if ((await text()) === want) return true; await p.waitForTimeout(30); } console.log(await text()); return false; };
  const dbl = async (word) => {
    const at = await p.evaluate((w) => {
      const walker = document.createTreeWalker(document.querySelector('.msg.assistant .body'), NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = n.data.indexOf(w); if (i < 0) continue;
        n.parentElement.scrollIntoView({ block: 'center' });
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length);
        const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
    }, word);
    await p.mouse.dblclick(at.x, at.y); await p.waitForSelector('#quote-bar:not([hidden])');
  };
  await dbl('lundi');
  await p.click('#quote-bar [aria-label^="Gras"]');
  const BOLD = REPLY.replace('lundi', '**lundi**');
  verify('gras au clic', await becomes(BOLD), await p.isVisible('#quote-bar [aria-label^="Gras"][aria-pressed="true"]'));
  await p.keyboard.press('Control+u');
  verify('sélection gardée : souligné au clavier', await becomes(REPLY.replace('lundi', '<u>**lundi**</u>')));
  await p.keyboard.press('Control+z'); verify('Ctrl+Z : le souligné seul', await becomes(BOLD));
  await p.keyboard.press('Control+z'); verify('   puis le gras', await becomes(REPLY));
  // Une correction en cours est gardée avant la mise en forme.
  await dbl('Relancer'); await p.keyboard.type('Appeler'); await dbl('Appeler');
  await p.keyboard.press('Control+i');
  const CALL = REPLY.replace('Relancer', '_Appeler_');
  verify('correction puis italique, dans la foulée', await becomes(CALL));
  await dbl('interne'); await p.click('#quote-bar [aria-label^="Couleur"]');
  verify('380 px : palette dans la fenêtre', await p.$eval('#quote-bar', (b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), await p.locator('#quote-bar .swatch').count() === 6);
  await p.click('#quote-bar .swatch[data-color="red"]');
  const RED = CALL.replace('interne', '<span color="red">interne</span>');
  verify('rouge au clic, gardé', await becomes(RED));
  await p.screenshot({ path: shot('chat-format-380.png') });
  // Mia l'apprend au message suivant : passages en entier.
  await p.fill('#input', 'Publie sans les parties en rouge'); await p.press('#input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  const sent = JSON.stringify(requests.at(-1).messages.at(-1).content);
  verify('signalé à Mia', sent.includes('- en rouge : « interne »'), sent.includes('« Appeler » mis en italique'), !sent.includes('lundi'), sent.includes('Publie sans les parties en rouge'));
  verify('case cochée puis annulation : la case reste', await (async () => {
    await p.locator('.msg.assistant li.task input').first().click(); await becomes(RED.replace('[ ]', '[x]'));
    await p.click('.msg.assistant h2'); await p.keyboard.press('Control+z'); return becomes(CALL.replace('[ ]', '[x]'));
  })());
  await p.keyboard.press('Escape');
  await p.emulateMedia({ colorScheme: 'dark' }); await p.setViewportSize({ width: 470, height: 700 });
  await dbl('Budget'); await p.click('#quote-bar [aria-label^="Couleur"]'); await p.click('#quote-bar .swatch[data-color="blue"]');
  await p.waitForSelector('.body [data-color="blue"]');
  same('thème sombre : couleur éclaircie', await p.$eval('.body [data-color="blue"]', (n) => getComputedStyle(n).color), 'rgb(116, 192, 252)');
  await p.screenshot({ path: shot('chat-format-470-dark.png') });
  same('aucune erreur de page', errors.join(' | '), '');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
