// Notification « Mia attend votre validation » : envoyée quand la carte n'est pas sous les yeux, retirée une fois
// la carte validée ; rien quand l'option est décochée.
const { chromium } = require('playwright');
const { EXT, tmp } = require('../lib');
const http = require('http');

const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
let n = 0;
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/img.png') { res.writeHead(404); return res.end(); }
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url !== '/v1/chat/completions') return res.end('x');
    const last = JSON.parse(body).messages.at(-1);
    if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: 'Fait.' } }] }]);
    const html = `<!doctype html><html><body><img src="http://127.0.0.1:${server.address().port}/img.png"></body></html>`;
    return sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${++n}`, function: { name: 'create_web_page', arguments: JSON.stringify({ title: `Page ${n}`, html }) } }] } }] }]);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('notify-ask'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  const settings = (extra = {}) => sw.evaluate(({ b, extra }) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, ...extra } }), { b: base, extra });
  await settings();
  const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  // Notifications enregistrées au lieu d'être affichées ; chat masqué (autre onglet / autre application).
  await panel.addInitScript(() => {
    window.__notes = { created: [], cleared: [] };
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
    const api = chrome.notifications;
    api.create = (id, opts, cb) => { window.__notes.created.push({ id, ...opts }); cb?.(id); };
    api.clear = (id, cb) => { window.__notes.cleared.push(id); cb?.(true); };
  });
  const run = async (label) => {
    await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${win}`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    await panel.fill('#input', label); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm');
    await panel.waitForTimeout(300);
    const before = await panel.evaluate(() => JSON.parse(JSON.stringify(window.__notes)));
    await panel.click('.confirm .primary');
    await panel.waitForFunction(() => !document.querySelector('.confirm'));
    await panel.waitForTimeout(300);
    return { before, after: await panel.evaluate(() => JSON.parse(JSON.stringify(window.__notes))) };
  };

  const on = await run('Une page avec une image');
  const note = on.before.created[0];
  check(`notification envoyée (${note?.title} / ${note?.message?.split('\n')[0]}) :`, on.before.created.length === 1 && note.title === 'Mia attend votre validation' && /image/.test(note.message) && note.requireInteraction === true);
  check('retirée après validation :', on.after.cleared.includes(note?.id));

  await settings({ notifyAsk: false });
  const off = await run('Encore une page');
  check('option décochée : aucune notification :', off.before.created.length === 0);

  const opt = await ctx.newPage();
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  check('case dans les réglages :', await opt.$('#notify-ask') !== null);

  check('erreurs de page :', !errors.length || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
