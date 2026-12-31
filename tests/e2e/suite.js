// « /suite » dans une installation neuve, sans aucun module : résumé relu, puis nouvelle conversation.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, verify, same } = require('../lib');
const requests = [];
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  const j = JSON.parse(b); requests.push(j); const last = j.messages.at(-1); const txt = typeof last.content === 'string' ? last.content : last.content[0].text;
  const call = last.role !== 'tool' && /new_conversation/.test(txt) && (j.tools || []).some((t) => t.function.name === 'new_conversation');
  const delta = call ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'new_conversation', arguments: JSON.stringify({ title: 'Budget 2027', summary: 'Le budget passe de 10 à 12 k€, décidé en réunion. Prochaine étape : prévenir la finance.' }) } }] } : { content: 'Fait.' };
  res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
}); });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('suite-profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 470, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker'); await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' } } }), base);
  const errors = []; const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
  const say = async (t) => { await p.fill('#input', t); await p.press('#input', 'Enter'); }; await say('Bonjour'); await p.waitForSelector('.msg.assistant .actions');
  await say('/suite le budget'); await p.waitForSelector('.confirm textarea'); await p.click('.confirm .primary'); await p.waitForSelector('.compact-sep:has-text("prévenir la finance")'); verify('sans module : nouvelle conversation ouverte', !(await p.locator('.msg.user').count()));
  same('la demande précise le sujet', /le budget/.test(JSON.stringify(requests.find((r) => /new_conversation/.test(JSON.stringify(r.messages.at(-1)))).messages.at(-1))), true);
  const titles = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))); verify('gardée sous son titre', titles.includes('Budget 2027')); verify('aucune erreur de page', !errors.length, errors.join()); await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
