const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
const path = require('path');
const reqs = [];
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
async function fakeAnthropic(route) {
  const req = route.request(); const url = new URL(req.url());
  const h = req.headers();
  if (h['x-api-key'] !== 'sk-ant-test') return route.fulfill({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
  if (url.pathname === '/v1/models') return route.fulfill({ json: { data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }, { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5' }] } });
  const body = JSON.parse(req.postData()); reqs.push({ headers: h, body });
  const last = body.messages.at(-1);
  if (Array.isArray(last.content) && last.content[0].type === 'tool_result') {
    return route.fulfill({ contentType: 'text/event-stream', body: sse([
      { type: 'message_start', message: { id: 'msg_2', usage: { input_tokens: 300, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Vous avez **' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `${last.content[0].content.split('\n').length} onglets** ouverts.` } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 40 } }, { type: 'message_stop' }]) });
  }
  if (/refus/.test(JSON.stringify(last.content))) return route.fulfill({ contentType: 'text/event-stream', body: sse([{ type: 'message_start', message: {} }, { type: 'message_delta', delta: { stop_reason: 'refusal' } }, { type: 'message_stop' }]) });
  return route.fulfill({ contentType: 'text/event-stream', body: sse([
    { type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG123' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Je regarde vos onglets.' } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'list_tabs', input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '}' } },
    { type: 'content_block_stop', index: 2 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } }, { type: 'message_stop' }]) });
}
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 800 } });
  await ctx.route('https://api.anthropic.com/**', fakeAnthropic);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(() => chrome.storage.local.set({ settings: { provider: 'anthropic', anthropic: { apiKey: 'sk-ant-test' } } }));
  const errors = [];
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  same('modèles', await panel.$$eval('#model option', (e) => e.map((x) => x.textContent)), ['Claude Opus 5.5', 'Claude Haiku 5.5']); same('   choisi', await panel.$eval('#model', (e) => e.value), 'claude-opus-5-5');
  const ask = async (t, n) => { await panel.fill('#input', t); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length >= k, n); };
  await ask('Combien ai-je d’onglets ?', 1);
  const [r1, r2] = reqs;
  same('requête à l’API', { v: r1.headers['anthropic-version'], beta: r1.headers['anthropic-beta'], model: r1.body.model, max: r1.body.max_tokens, fallbacks: r1.body.fallbacks, system: typeof r1.body.system, tool0: Object.keys(r1.body.tools[0]), thinking: r1.body.thinking, temp: r1.body.temperature }, { v: '2026-10-21', beta: 'server-side-fallback-2026-07-01', model: 'claude-opus-5-5', max: 64000, fallbacks: 'default', system: 'string', tool0: ['name', 'description', 'input_schema'] });
  same('second tour : réflexion signée et résultat d’outil', r2.body.messages.slice(1).map((m) => ({ role: m.role, blocks: m.content.map((b) => b.type + (b.signature ? ':' + b.signature : '') + (b.tool_use_id ? ':' + b.tool_use_id : '')) })), [{ role: 'assistant', blocks: ['thinking:SIG123', 'text', 'tool_use'] }, { role: 'user', blocks: ['tool_result:toolu_1'] }]);
  const conv = (await sw.evaluate(() => chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })))).conversations;
  const reply = conv.flatMap((c) => c.messages).filter((m) => m.role === 'assistant').pop();
  verify('tokens cumulés sur les deux tours (450 entrée, 60 sortie):', reply?.tokens?.input === 450 && reply?.tokens?.output === 60);
  same('réponse', await panel.$eval('.msg.assistant .body', (e) => e.innerHTML), '<p>Je regarde vos onglets.</p><p>Vous avez <strong>3 onglets</strong> ouverts.</p>'); same('   étapes', await panel.$$eval('.steps div', (e) => e.map((x) => x.textContent)), ['› Onglets ouverts']);
  await ask('Et ensuite ?', 2);
  same('tour suivant, historique', reqs.at(-2).body.messages.map((m) => m.role + ':' + (typeof m.content === 'string' ? 'texte' : m.content.map((b) => b.type).join('+'))), ['user:texte', 'assistant:texte', 'user:texte']);
  await panel.fill('#input', 'demande refusée (refus)'); await panel.press('#input', 'Enter'); await panel.waitForSelector('.msg.error');
  same('refus expliqué', await panel.$eval('.msg.error .body', (e) => e.textContent), /^Claude a décliné cette demande/);
  const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${id}/options/options.html`); await opt.waitForTimeout(400);
  await opt.click('#test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('test-result').textContent));
  same('test des réglages', await opt.textContent('#test-result'), /^✓ 2 modèle\(s\) disponibles — claude-opus-5-5 répond/);
  await opt.fill('#anthropic-key', 'mauvaise'); await opt.locator('#anthropic-key').blur(); await opt.waitForTimeout(300);
  await opt.click('#test'); await opt.waitForFunction(() => /^✗/.test(document.getElementById('test-result').textContent));
  same('clé invalide', await opt.textContent('#test-result'), '✗ Liste des modèles indisponible : 401 invalid x-api-key');
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
