// Voir ce que Mia a envoyé au modèle (expérimental, requestView) : un clic sur les tokens d'une réponse ouvre la
// requête (consignes, question avec la page jointe, outils proposés, appel d'outil et son résultat), gardée en local
// seulement (requestLogs, hors synchronisation). Réglage décoché : rien n'est gardé, pas de bouton.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, shot } = require('../lib');

const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end('data: [DONE]\n\n'); };
const usage = { usage: { prompt_tokens: 1200, completion_tokens: 40 } };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(body);
      if (j.messages.at(-1).role !== 'tool') {
        return sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'search_conversations', arguments: '{"query":"tramway"}' } }] } }] }, { choices: [], ...usage }]);
      }
      return sse(res, [{ choices: [{ delta: { content: 'Le tramway arrive en 2027.' } }] }, { choices: [], ...usage }]);
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(`<title>Transports</title><main><h1>Transports</h1><p>${'MARQUEUR_PAGE nouvelle ligne de tramway. '.repeat(30)}</p></main>`);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('request-view'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const setView = (on) => sw.evaluate(([b, on]) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, experimental: { requestView: on } } }), [base, on]);
    await setView(false);
    const errors = [];
    const page = await ctx.newPage(); await page.goto(`${base}/article`);
    const [tab] = await sw.evaluate(() => chrome.tabs.query({ url: 'http://127.0.0.1/*' }).then((t) => t.map((x) => ({ id: x.id, windowId: x.windowId }))));
    await ctx.addInitScript((winId) => {
      if (!location.pathname.endsWith('sidepanel.html') || !location.search.includes('sim')) return;
      chrome.tabs.getCurrent = async () => undefined;
      chrome.windows.getCurrent = async () => ({ id: winId });
    }, tab.windowId);
    const [panel] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate((u) => chrome.windows.create({ url: u, type: 'popup', width: 470, height: 820 }), `chrome-extension://${id}/sidepanel/sidepanel.html?sim`)]);
    panel.on('pageerror', (e) => errors.push(e.message));
    await panel.setViewportSize({ width: 470, height: 820 });
    await panel.waitForSelector('#model option', { state: 'attached' });
    await sw.evaluate((t) => chrome.tabs.update(t, { active: true }), tab.id);
    await panel.waitForTimeout(500);
    const ask = async (text, n) => { await panel.fill('#input', text); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };

    // Réglage décoché : rien de gardé, pas de bouton.
    await ask('Quand arrive le tramway ?', 1);
    const logsOff = await sw.evaluate(() => chrome.storage.local.get('requestLogs').then((r) => Object.keys(r.requestLogs || {}).length));
    check('décoché : rien gardé, pas de bouton', logsOff === 0 && !(await panel.$('.sent-view')));

    // Réglage coché : bouton sur les tokens, vue de la requête.
    await setView(true);
    await panel.waitForTimeout(300);
    await ask('Et la ligne de bus ?', 2);
    const btn = await panel.waitForSelector('.msg.assistant:last-of-type .sent-view', { timeout: 5000 }).catch(() => null);
    check('bouton sur les tokens', !!btn && /tokens/.test(await btn.textContent()));
    await btn.click();
    await panel.waitForSelector('#sent-view');
    const view = await panel.$eval('#sent-view', (v) => ({
      parts: [...v.querySelectorAll('.sent-part summary span')].map((s) => s.textContent),
      text: v.textContent,
      openQuestion: [...v.querySelectorAll('.sent-part[open] pre')].some((p) => p.textContent.includes('Et la ligne de bus ?')),
      overflow: v.scrollWidth > v.clientWidth + 1,
    }));
    check('deux mesures : envoyé par Mia et rapporté par le modèle', /Envoyé par Mia.*env\./.test(view.text) && /Rapporté par le modèle.*2,5 k tokens/.test(view.text));
    check('consignes système', view.parts.some((p) => p.startsWith('Consignes')));
    check('question ouverte, page jointe envoyée', view.openQuestion && view.text.includes('MARQUEUR_PAGE'));
    check('appel et résultat d\'outil', view.text.includes('search_conversations') && view.parts.some((p) => p.startsWith('Étapes')));
    check('outils proposés', view.parts.some((p) => /^Outils proposés \(\d+\)/.test(p)));
    check('rien ne déborde à 470 px', !view.overflow);
    await panel.screenshot({ path: shot('request-view-470.png') });
    await panel.setViewportSize({ width: 380, height: 820 });
    await panel.waitForTimeout(200);
    check('rien ne déborde à 380 px', !(await panel.$eval('#sent-view', (v) => v.scrollWidth > v.clientWidth + 1)));
    await panel.screenshot({ path: shot('request-view-380.png') });
    // Une catégorie ouverte montre le texte exact envoyé (ici les consignes et la liste des outils).
    await panel.click('#sent-view .sent-part:first-of-type summary');
    await panel.click('#sent-view .sent-part:nth-last-of-type(2) summary');
    check('consignes en clair', (await panel.$eval('#sent-view .sent-part:first-of-type pre', (p) => p.textContent.length)) > 1000);
    await panel.screenshot({ path: shot('request-view-open.png') });
    await panel.click('#sent-view .overlay-head button');
    check('fermée', !(await panel.$('#sent-view')));

    // Gardé en local seulement : la clé n'est pas synchronisée.
    const synced = await panel.evaluate(async () => (await import('/lib/sync.js')).LOCAL_KEYS.includes('requestLogs'));
    check('hors synchronisation', !synced);
    check('aucune erreur', !errors.length || (console.log(errors), false));
  } finally { await ctx.close(); server.close(); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
