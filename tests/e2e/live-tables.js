// Tableaux des réponses : tri par en-tête (dates, nombres, texte), filtre, export CSV, saisie et suppression sur un tableau
// trié, état gardé quand le fil est redessiné, petit tableau et réglage décoché laissés tranquilles ; 380 et 470 px.
const http = require('node:http');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

const TABLE = ['Tickets ouverts du sprint', '', '| Ticket | Titre | Porteur | Coût | Échéance | Vu |', '|---|---|---|---|---|---|',
  '| PROJ-10 | Paiement : écran de validation à revoir | Léa | 1 200 € | 02/02/2026 | ☐ |', '| PROJ-9 | Connexion lente | Paul | 900 € | 15/01/2026 | ☑ |',
  '| PROJ-101 | Crash au lancement | Léa | 3,5 k€ | 01/03/2025 | ☐ |', '| PROJ-2 | Libellés | — | — | 20/12/2025 | ☐ |', '', 'Fin.'].join('\n');
const SMALL = ['| A | B |', '|---|---|', '| 2 | x |', '| 1 | y |'].join('\n');
let base, turns = [], asked = '';
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    asked = JSON.parse(raw || '{"messages":[{}]}').messages.at(-1).content;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: turns.shift() ?? 'Entendu.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('live-tables'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    // Réglages d'avant : pas de champ liveTables.
    await sw.evaluate((url) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${url}/v1` }, model: { custom: 'mock' } }, panelMode: 'global' }), base);
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 900 });
    await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await p.waitForSelector('#model option', { state: 'attached' });
    const ask = async (text, ...then) => { const n = await p.locator('.msg.assistant:not(.live) .actions').count(); turns = then; await p.fill('#input', text); await p.press('#input', 'Enter'); await p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n + 1); };
    await ask('Les tickets ?', TABLE);
    const first = p.locator('.msg.assistant').first();
    const keys = () => first.locator('tbody tr:not([hidden]) td:first-child').allInnerTexts();
    const head = (name) => first.locator('th', { hasText: name });
    same('ordre de la réponse au départ', await keys(), ['PROJ-10', 'PROJ-9', 'PROJ-101', 'PROJ-2']);
    await head('Ticket').click(); same('texte avec numéros', await keys(), ['PROJ-2', 'PROJ-9', 'PROJ-10', 'PROJ-101']);
    await head('Coût').click(); same('montants, vide à la fin', await keys(), ['PROJ-9', 'PROJ-10', 'PROJ-101', 'PROJ-2']);
    await head('Coût').click(); same('sens inverse, vide toujours à la fin', await keys(), ['PROJ-101', 'PROJ-10', 'PROJ-9', 'PROJ-2']);
    await head('Coût').click(); same('troisième clic : ordre de la réponse', await keys(), ['PROJ-10', 'PROJ-9', 'PROJ-101', 'PROJ-2']);
    await head('Échéance').focus(); await p.keyboard.press('Enter');
    same('dates, au clavier', [await keys(), await head('Échéance').getAttribute('aria-sort')], [['PROJ-101', 'PROJ-2', 'PROJ-9', 'PROJ-10'], 'ascending']);

    // Saisie et suppression sur le tableau trié : la bonne ligne de la réponse.
    await first.locator('tbody tr').nth(1).locator('td').nth(2).click(); await p.keyboard.type('Zoé'); await p.keyboard.press('Enter');
    const text = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.[0].messages[1].text);
    await waitFor(p, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.[0].messages[1].text.includes('Zoé'));
    verify('saisie dans la bonne ligne :', /\| PROJ-2 \| Libellés \|\s*(— ?)?Zoé/.test(await text()), await text());
    same('« Reporter… » une seule fois', await first.locator('.table-report').count(), 1);
    await first.locator('tbody tr').nth(0).locator('td').nth(0).hover(); await first.locator('.row-del').click();
    await waitFor(p, async () => !(await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.[0].messages[1].text.includes('PROJ-101'));
    same('suppression de la bonne ligne', (await text()).match(/PROJ-\d+/g), ['PROJ-10', 'PROJ-9', 'PROJ-2']);
    same('trois lignes restantes : plus d\'outils', await first.locator('.table-bar').count(), 0);
    await p.locator('#fix-note button').first().click(); await first.locator('.table-bar').waitFor();
    same('annulée : tri retrouvé', await keys(), ['PROJ-101', 'PROJ-2', 'PROJ-9', 'PROJ-10']);

    // Filtre, puis export de ce qui est affiché.
    await first.locator('[title="Filtrer les lignes"]').click(); await p.keyboard.type('lea');
    same('filtre sans accent', [await keys(), await first.locator('.tb-count').innerText()], [['PROJ-101', 'PROJ-10'], '2 sur 4']);
    await p.screenshot({ path: shot('tables-380.png') });
    const [file] = await Promise.all([p.waitForEvent('download'), first.locator('[title^="Exporter en CSV"]').click()]);
    same('CSV des lignes affichées', [file.suggestedFilename(), fs.readFileSync(await file.path(), 'utf8')], ['tickets-ouverts-du-sprint.csv', '\uFEFFTicket;Titre;Porteur;Coût;Échéance;Vu\r\nPROJ-101;Crash au lancement;Léa;3,5 k€;01/03/2025;À faire\r\nPROJ-10;Paiement : écran de validation à revoir;Léa;1 200 €;02/02/2026;À faire\r\n']);
    await first.locator('.table-bar input').fill('rien du tout'); verify('aucune ligne : dit :', await first.locator('.tb-none').isVisible());
    await ask('Et un petit ?', SMALL);
    same('filtre gardé après une autre réponse', await first.locator('.table-bar input').inputValue(), 'rien du tout');
    await first.locator('.table-bar input').press('Escape'); same('Échap : tout revient', (await keys()).length, 4);
    same('petit tableau : tel quel', await p.locator('.msg.assistant').last().locator('.table-bar, th.sortable').count(), 0);
    verify('trier n\'est pas une modification à signaler :', !asked.includes('tri'), asked.slice(0, 200));
    for (const width of [380, 470]) { await p.setViewportSize({ width, height: 900 }); verify(`${width} px : rien ne déborde :`, await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.table-bar, .table-bar *')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth))); }
    await p.$eval('#messages', (m) => { m.scrollTop = 0; }); await p.screenshot({ path: shot('tables-470.png') });

    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, liveTables: false } }); });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).liveTables === false; });
    await ask('Encore', TABLE);
    same('réglage décoché : tableau simple', await p.locator('.msg.assistant').last().locator('.table-bar').count(), 0);
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})();
