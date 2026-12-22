// Modèle par fonction : réglages « Modèle par fonction » (comptes rendus, mise à jour de la to-do) ; une conversation
// de comptes rendus garde son modèle (le sélecteur du chat le change pour elle seule), /todo répond avec le sien,
// le reste du chat avec celui du sélecteur.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, shot, todayAgo, withTodayAgo } = require('../lib');
const PORT = 9341; // le panneau latéral n'est pas une page Playwright : protocole de débogage

const asked = []; // { model, text } de chaque requête au modèle
const server = http.createServer((q, r) => { let b = ''; q.on('data', (c) => b += c); q.on('end', () => {
  if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[{"id":"grand"},{"id":"petit"},{"id":"todo-m"}]}'); }
  const body = JSON.parse(b);
  asked.push({ model: body.model, text: JSON.stringify(body.messages.at(-1)?.content || '') });
  const reply = /TRANSCRIPTION/.test(b) ? 'Publié : https://wiki.exemple.test/wiki/spaces/EQ/pages/555/CR' : 'ok';
  r.writeHead(200, { 'content-type': 'text/event-stream' });
  r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`);
  r.end('data: [DONE]\n\n');
}); });

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('taskmodels'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--remote-debugging-port=${PORT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw); // dates « il y a 1 h » gardées dans la journée (liste du jour de l'enregistreur)
  const settings = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  await sw.evaluate(({ base }) => chrome.storage.local.set({
    settings: { features: { todo: true, services: true }, todoTabs: false, provider: 'custom', custom: { baseUrl: base }, model: { custom: 'grand' },
      services: { confluence: { enabled: true, baseUrl: 'https://wiki.exemple.test' } } },
    recMeetings: [{ id: 'm1', title: 'Point Pin Code', status: 'done', segments: [{ t: 0, speaker: 'Erwan', text: 'TRANSCRIPTION_PIN' }], startedAt: todayAgo(3600000), durationSec: 900 }],
  }), { base: `http://127.0.0.1:${server.address().port}/v1` });

  // Réglages : « Comme le chat » par défaut, puis un modèle par fonction, enregistré pour le fournisseur actif.
  const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${ID}/options/options.html`);
  await opt.waitForFunction(() => document.querySelectorAll('#task-model-cr option').length > 1);
  console.log('1. réglages : défaut « Comme le chat »', await opt.$eval('#task-model-cr', (s) => s.value === '' && s.options[0].textContent === 'Comme le chat'),
    '| modèles proposés', JSON.stringify(await opt.$$eval('#task-model-cr option', (o) => o.map((x) => x.value))) === '["","grand","petit","todo-m"]',
    '| to-do proposée (module actif)', await opt.$eval('#task-model-todo-row', (e) => !e.hidden));
  await opt.selectOption('#task-model-cr', 'petit'); await opt.selectOption('#task-model-todo', 'todo-m');
  await opt.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings.taskModels?.todo?.custom === 'todo-m');
  const s1 = await settings();
  console.log('2. enregistré', s1.taskModels.cr.custom === 'petit' && s1.taskModels.todo.custom === 'todo-m', '| modèle du chat inchangé', s1.model.custom === 'grand');
  await opt.$eval('#feat-todo', (c) => c.click());
  await opt.waitForFunction(() => document.getElementById('task-model-todo-row').hidden, null, { timeout: 5000 }).catch(() => {});
  console.log('2b. sans le module to-do : réglage masqué', await opt.$eval('#task-model-todo-row', (e) => e.hidden));
  await opt.$eval('#feat-todo', (c) => c.click());

  // Compte rendu d'une réunion depuis l'enregistreur : la requête part avec le modèle des comptes rendus.
  const rec = await ctx.newPage(); await rec.goto(`chrome-extension://${ID}/record/recorder.html`);
  await rec.click('#meetings .meeting');
  await rec.waitForSelector('#view-publish button[data-target="confluence"]', { timeout: 15000 });
  await rec.click('#view-publish button[data-target="confluence"]');
  const crConv = () => rec.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); return (await (await import('/lib/storage.js')).getConversations()).find((c) => c.id === recMeetings[0].chatId); });
  for (let i = 0; i < 60 && !(await crConv())?.messages.some((m) => m.role === 'assistant'); i++) await rec.waitForTimeout(500);
  const crReq = asked.find((a) => a.text.includes('TRANSCRIPTION_PIN'));
  console.log('3. compte rendu : modèle des comptes rendus', crReq?.model === 'petit', '| gardé par la conversation', (await crConv())?.model === 'petit');

  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.url.includes('sidepanel'));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0;
  const inPanel = (expression) => new Promise((r) => {
    const id = ++n;
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === id) r(d.result.result.value); };
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true } }));
  });
  console.log('4. sélecteur du chat : modèle de la conversation', await inPanel("document.getElementById('model').value") === 'petit');
  await inPanel("(() => { const s = document.getElementById('model'); s.value = 'todo-m'; s.dispatchEvent(new Event('change')); })()");
  for (let i = 0; i < 20 && (await crConv())?.model !== 'todo-m'; i++) await rec.waitForTimeout(200);
  console.log('5. changé dans la conversation : pour elle seule', (await crConv())?.model === 'todo-m', '| modèle du chat inchangé', (await settings()).model.custom === 'grand');

  // Chat ordinaire (pleine page) : le sélecteur ; /todo : le modèle de la to-do, le temps de sa réponse.
  const page = await ctx.newPage(); await page.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await page.waitForFunction(() => document.querySelectorAll('#model option').length > 1);
  const ask = async (text) => {
    const before = asked.length;
    await page.fill('#input', text); await page.press('#input', 'Enter');
    // « /todo » : la première touche Entrée choisit le skill dans la liste proposée, la seconde envoie.
    for (let i = 0; i < 8 && asked.length === before; i++) await page.waitForTimeout(250);
    if (asked.length === before && await page.$eval('#input', (e) => e.value.trim())) await page.press('#input', 'Enter');
    for (let i = 0; i < 80 && asked.length === before; i++) await page.waitForTimeout(250);
    await page.waitForFunction(() => !document.querySelector('.msg.assistant.live, .msg.live'), null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(300);
  };
  console.log('6. autre conversation : sélecteur sur le modèle du chat', await page.$eval('#model', (s) => s.value) === 'grand');
  await ask('Bonjour CHAT1');
  await ask('/todo');
  await ask('Et ensuite CHAT2');
  const model = (needle) => asked.filter((a) => a.text.includes(needle)).at(-1)?.model;
  console.log('7. chat : modèle du sélecteur', model('CHAT1') === 'grand', '| /todo : modèle de la to-do', asked.filter((a) => a.model === 'todo-m').length === 1,
    '| ensuite : de nouveau le sélecteur', model('CHAT2') === 'grand');

  // Modèle par défaut : nouvelles conversations et fonctions sans modèle à elles ; le sélecteur ne vaut plus que pour la conversation.
  console.log('8. par défaut : « Dernier choisi dans le chat »', await opt.$eval('#task-model-default', (s) => s.value === '' && s.options[0].textContent === 'Dernier choisi dans le chat'));
  await opt.selectOption('#task-model-default', 'petit');
  await page.waitForFunction(() => document.getElementById('model').value === 'petit', null, { timeout: 5000 }).catch(() => {});
  console.log('9. panneau ouvert : sélecteur sur le modèle par défaut', await page.$eval('#model', (s) => s.value) === 'petit');
  await ask('Bonjour CHAT3');
  await page.evaluate(() => { const s = document.getElementById('model'); s.value = 'grand'; s.dispatchEvent(new Event('change')); });
  await ask('Bonjour CHAT4');
  const s2 = await settings();
  console.log('10. chat : modèle par défaut', model('CHAT3') === 'petit', '| sélecteur changé : pour cette conversation', model('CHAT4') === 'grand', '| réglages inchangés', s2.taskModels.default.custom === 'petit' && s2.model.custom === 'grand');
  const other = await ctx.newPage(); await other.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await other.waitForFunction(() => document.querySelectorAll('#model option').length > 1);
  console.log('11. nouvelle conversation : modèle par défaut', await other.$eval('#model', (s) => s.value) === 'petit');
  await opt.evaluate(async () => {
    const { readOnlyAsk } = await import('/lib/routines.js'); const { chatStream } = await import('/lib/providers.js'); const { getSettings } = await import('/lib/storage.js');
    await readOnlyAsk(await getSettings(), 's', 'ROUTINE1', { noTools: true, use: 'routine' });
    await chatStream({ messages: [{ role: 'user', content: 'TRADUC1' }], meter: { use: 'translate' } });
  });
  console.log('12. routine et traduction : modèle par défaut', model('ROUTINE1') === 'petit' && model('TRADUC1') === 'petit');
  // Modèle par défaut retiré du service : gardé et montré, pas remplacé en silence.
  await sw.evaluate(async () => { const { settings: s } = await chrome.storage.local.get('settings'); s.taskModels.default.custom = 'retire'; await chrome.storage.local.set({ settings: s }); });
  await other.reload(); await other.waitForFunction(() => document.querySelectorAll('#model option').length > 1);
  console.log('13. modèle retiré du service : gardé', await other.$eval('#model', (s) => s.value) === 'retire' && (await settings()).model.custom === 'grand');
  await opt.reload(); await opt.setViewportSize({ width: 1000, height: 900 }); await opt.evaluate(() => { location.hash = 'model'; });
  await opt.waitForFunction(() => document.querySelectorAll('#task-model-default option').length > 1);
  await opt.$eval('#task-models', (e) => e.scrollIntoView()); await opt.screenshot({ path: shot('task-models.png') });
  if (process.env.VERBOSE) console.log('   requêtes', JSON.stringify(asked.map((a) => a.model + ':' + a.text.slice(0, 40))));
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
