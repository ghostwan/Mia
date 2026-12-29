// Conversation temporaire : bouton dans l'en-tête, rien d'enregistré (stockage, adresse, onglet, mémoire, consommation), disparaît à la
// suivante, « Garder » la rend normale ; 380 et 470 px.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot, waitFor, verify, same } = require('../lib');
const bodies = []; let slow = false;
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock-1"}]}'); }
    bodies.push(body);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse ZEBRE. <memoire>aime le ZEBRE</memoire>' } }] })}\n\n`);
    if (!slow) res.end('data: [DONE]\n\n');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('temp-chat'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ panelMode: 'global', memories: [{ id: 'm', text: 'habite à Lille' }], settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, experimental: { requestView: true } } }), `http://127.0.0.1:${server.address().port}`);
  const errors = []; const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const traces = () => p.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null), location.href]));
  const convs = () => sw.evaluate(async () => (await chrome.storage.local.get('convIndex')).convIndex || []);
  const ask = async (t) => { await p.fill('#input', t); await p.press('#input', 'Enter'); };
  const answered = () => p.waitForFunction(() => /Réponse ZEBRE/.test(document.querySelector('.msg.assistant:not(.live) .body')?.textContent || ''));

  verify('bouton visible par défaut, sans réglage', await p.isVisible('#btn-temp') && await p.isHidden('#btn-conv'));
  await p.click('#btn-temp');
  verify('activée : expliquée à l’accueil', /Rien n’en est gardé/.test(await p.textContent('#messages')) && await p.getAttribute('#btn-temp', 'aria-pressed') === 'true');
  await p.screenshot({ path: shot('temp-chat-vide-380.png') });
  await p.click('#btn-temp'); verify('   recliquer revient au normal', !/Rien n’en est gardé/.test(await p.textContent('#messages')));
  await p.click('#btn-temp');
  await ask('question GIRAFE'); await answered();
  verify('rappel en haut du fil', /rien n’est gardé/.test(await p.textContent('#temp-note')) && await p.isHidden('#btn-conv') && await p.isHidden('#btn-full'));
  verify('mémoire ni lue', !bodies.at(-1).includes('habite à Lille'));
  await new Promise((r) => setTimeout(r, 400));
  const all = await traces();
  verify('   ni complétée ; aucune trace dans le stockage ni l’adresse', !all.includes('ZEBRE') && !all.includes('GIRAFE') && !/conv=/.test(p.url()));
  verify('   consommation comptée, sans la conversation', /tokenUsage/.test(all) && !(await p.evaluate(async () => { const s = await chrome.storage.local.get(null); return Object.entries(s).some(([k, v]) => k.startsWith('tokenUsage') && Object.keys(v.convs || {}).some(Boolean)); })));
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 760 }); verify(`${w} px : rien ne déborde`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('temp-note').offsetHeight < 44)); await p.screenshot({ path: shot(`temp-chat-${w}.png`) }); }

  await p.click('#btn-temp');
  verify('quitter : elle a disparu', !(await p.textContent('#messages')).includes('GIRAFE') && await p.isHidden('#temp-note'));
  await p.click('#btn-history'); verify('   pas dans l’historique', /Aucune conversation enregistrée/.test(await p.textContent('#history-list'))); await p.click('#history-close');

  // Fermée pendant une réponse : arrêtée, et rien ne s'enregistre après coup.
  slow = true; await p.click('#btn-temp'); await ask('question GIRAFE'); await p.waitForSelector('.msg.live');
  await p.click('#btn-new'); slow = false; await new Promise((r) => setTimeout(r, 500));
  verify('fermée pendant une réponse : rien après coup', !/ZEBRE|GIRAFE/.test(await traces()) && !(await convs()).length);

  // « Garder ».
  await p.click('#btn-temp'); await ask('à garder'); await answered();
  await p.click('#temp-note button'); await waitFor(p, async () => (await chrome.storage.local.get('convIndex')).convIndex?.length === 1);
  verify('« Garder » : enregistrée, avec le menu habituel', await p.isHidden('#temp-note') && await p.isVisible('#btn-conv') && /conv=|sidepanel/.test(p.url()));
  await ask('la suite'); await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length === 2);
  verify('   la suite aussi', await waitFor(p, async () => { const s = await chrome.storage.local.get(null); return s[`conv:${s.convIndex[0]}`].messages.length === 4; }));
  same('aucune erreur de page', errors, []);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
