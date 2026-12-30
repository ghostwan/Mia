// ⌘ / Ctrl + Entrée dans le chat : envoie à Mia par défaut ; réglé sur un moteur ou une adresse à soi, cherche le texte
// sans appel au modèle ; Entrée envoie toujours à Mia ; suggestion choisie aux flèches ; réglage par la recherche.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const http = require('http');

const calls = [];
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    if (req.url === '/v1/chat/completions') { calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\n`); return res.end('data: [DONE]\n\n'); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<title>Page</title><h1>${req.url}</h1>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('ctrl-enter'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1'], viewport: { width: 470, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock' }, experimental: { favorites: true }, favorites: { engine: 'google' } },
    favorites: [{ url: `${b}/grafana`, title: 'Grafana', addedAt: 1 }],
  }), base);
  const errors = [];
  const chat = `chrome-extension://${ID}/sidepanel/sidepanel.html`;
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(url); return p; };
  const until = async (fn) => { for (let i = 0; i < 60; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  const opened = (u) => until(() => sw.evaluate(async (x) => (await chrome.tabs.query({})).some((t) => (t.pendingUrl || t.url) === x), u));
  const answered = (p, n) => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);

  // Par défaut (réglages d'avant, sans ctrlEnter) : comme Entrée.
  let p = await open(chat); await p.waitForSelector('#model option', { state: 'attached' });
  await p.fill('#input', 'question une'); await p.press('#input', 'Control+Enter'); await answered(p, 1);
  verify('par défaut: envoyé à Mia', calls.length === 1);

  // Réglages : trouvé par la recherche, adresse libre montrée seulement si choisie.
  const o = await open(`chrome-extension://${ID}/options/options.html`);
  await o.fill('#settings-search', 'raccourci entrée'); await o.waitForSelector('#ctrl-enter', { state: 'visible' });
  verify('réglage: Mia par défaut', await o.inputValue('#ctrl-enter') === 'mia', '| adresse masquée', await o.isHidden('#ctrl-enter-url'));
  await o.selectOption('#ctrl-enter', 'google');
  const stored = (fn) => until(async () => fn((await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).ctrlEnter || {}));
  verify('   Google enregistré', await stored((c) => c.to === 'google'));

  // Conversation commencée : nouvel onglet, elle reste en place ; Entrée envoie toujours à Mia.
  await p.bringToFront();
  await p.waitForTimeout(300);
  await p.fill('#input', 'météo Paris'); await p.press('#input', 'Control+Enter');
  verify('Google: recherche ouverte', await opened('https://www.google.com/search?q=m%C3%A9t%C3%A9o%20Paris'), '| aucun appel', calls.length === 1, '| saisie vidée', (await p.inputValue('#input')) === '', '| conversation en place', p.url().startsWith(chat));
  await p.press('#input', 'Control+Enter');
  await p.fill('#input', 'x'.repeat(1001)); await p.press('#input', 'Meta+Enter');
  await p.waitForSelector('#banner:not([hidden])');
  verify('texte trop long: gardé', (await p.inputValue('#input')).length === 1001, '| rien envoyé', calls.length === 1);
  await p.fill('#input', 'question deux'); await p.press('#input', 'Enter'); await answered(p, 2);
  verify('Entrée: envoyé à Mia', calls.length === 2);

  // Suggestions affichées : recherche, sauf ligne choisie aux flèches. Conversation vide en pleine page : même onglet.
  p = await open(chat); await p.type('#input', 'graf'); await p.waitForSelector('#popup .item');
  await p.press('#input', 'Meta+Enter'); await p.waitForURL('https://www.google.com/search?q=graf').catch(() => {});
  verify('suggestion non choisie: recherche', await opened('https://www.google.com/search?q=graf'));
  p = await open(chat); await p.type('#input', 'graf'); await p.waitForSelector('#popup .item');
  await p.press('#input', 'ArrowDown'); await p.press('#input', 'Control+Enter'); await p.waitForURL(`${base}/grafana`);
  verify('suggestion choisie: ouverte', true);
  p = await open(chat); await p.fill('#input', `${base}/directe`); await p.press('#input', 'Control+Enter'); await p.waitForURL(`${base}/directe`);
  verify('adresse seule: ouverte', true);

  // Adresse à soi : sans %s, signalée et sans effet ; avec, le texte y est inséré.
  await o.bringToFront(); await o.selectOption('#ctrl-enter', 'custom'); await o.waitForSelector('#ctrl-enter-url', { state: 'visible' });
  await o.fill('#ctrl-enter-url', `${base}/wiki`); await o.press('#ctrl-enter-url', 'Tab');
  verify('adresse sans %s: signalée', await stored((c) => c.url === `${base}/wiki`), await o.isVisible('#ctrl-enter-status'));
  for (const w of [380, 900]) {
    await o.setViewportSize({ width: w, height: 800 }); await o.locator('#ctrl-enter').scrollIntoViewIfNeeded();
    verify(`   ${w} px: pas de débordement`, await o.evaluate(() => ['ctrl-enter', 'ctrl-enter-url'].every((id) => document.getElementById(id).getBoundingClientRect().right <= innerWidth)));
    await o.screenshot({ path: shot(`ctrl-enter-${w}.png`) });
  }
  await o.fill('#ctrl-enter-url', `${base}/wiki?q=%s&l=fr`); await o.press('#ctrl-enter-url', 'Tab');
  verify('adresse complète: acceptée', await stored((c) => c.url.endsWith('%s&l=fr')), await o.isHidden('#ctrl-enter-status'));
  p = await open(chat); await p.waitForSelector('#model option', { state: 'attached' });
  await p.fill('#input', 'congés & RTT'); await p.press('#input', 'Control+Enter'); await p.waitForURL('**/wiki?*');
  verify('adresse à moi: texte inséré', p.url() === `${base}/wiki?q=cong%C3%A9s%20%26%20RTT&l=fr`, '| aucun appel', calls.length === 2);

  // Mode « Tout en conversation » : accueil, puis conversation commencée ; un lien s'ouvre vraiment, Entrée en parle avec Mia.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, convFirst: true }, convFirst: { on: true, links: true }, ctrlEnter: { to: 'google', url: '' } } }); });
  const n = calls.length;
  p = await open(chat); await p.waitForFunction(() => document.querySelector('.empty h2')?.textContent === 'De quoi parle-t-on ?');
  await p.fill('#input', 'mode conv vide'); await p.press('#input', 'Control+Enter');
  verify('tout en conversation: recherche', await opened('https://www.google.com/search?q=mode%20conv%20vide'), '| aucun appel', calls.length === n);
  p = await open(chat); await p.waitForSelector('#model option', { state: 'attached' });
  await p.fill('#input', `${base}/spec`); await p.press('#input', 'Enter'); await answered(p, 1);
  verify('   lien + Entrée: conversation', calls.length === n + 1);
  await p.fill('#input', 'mode conv suite'); await p.press('#input', 'Meta+Enter');
  verify('   conversation commencée: recherche à côté', await opened('https://www.google.com/search?q=mode%20conv%20suite'), '| aucun appel', calls.length === n + 1, '| conversation en place', p.url().startsWith(chat));
  await p.bringToFront(); await p.fill('#input', `${base}/lien`); await p.press('#input', 'Control+Enter');
  verify('   lien: ouvert vraiment', await opened(`${base}/lien`), '| aucun appel', calls.length === n + 1);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
