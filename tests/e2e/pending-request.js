// Demande confiée au panneau par une autre page de Mia (« Actualiser avec Mia », « Publier sur … ») :
// elle s'affiche même quand la liste des modèles tarde, et même quand une réponse est déjà en cours.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, verify } = require('../lib');
const srv = http.createServer(() => {}).listen(8799); // modèle qui ne répond jamais
const PORT = 9334;

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('pending'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--remote-debugging-port=${PORT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { todoSources: { ids: ['chats'] }, features: { todo: true }, provider: 'custom', custom: { baseUrl: 'http://127.0.0.1:8799/v1' }, model: { custom: 'm' } } }));
  // Onglet Mia en pleine page (nouvel onglet) déjà ouvert : il ne doit pas prendre la demande du panneau.
  const full = await ctx.newPage(); await full.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await full.waitForTimeout(800);
  const todo = await ctx.newPage(); await todo.goto(`chrome-extension://${ID}/todo/todo.html`); await todo.waitForTimeout(800);
  await todo.click('#refresh'); await todo.waitForTimeout(3000);
  // Le panneau latéral n'est pas une page Playwright : on l'interroge par le protocole de débogage.
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.url.includes('sidepanel'));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0;
  const shown = () => new Promise((r) => {
    const id = ++n;
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === id) r(d.result.result.value); };
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: "document.getElementById('messages').innerText" } }));
  });
  verify('1. panneau ouvert, modèles en attente : demande affichée', (await shown()).trim() === '/todo');
  verify('1b. onglet pleine page : demande laissée au panneau', !(await full.locator('#messages').innerText()).includes('/todo'));
  await sw.evaluate(() => chrome.storage.session.set({ pending: { id: 'autre', windowId: 999999, mode: 'global', autoSend: true, text: 'Pour une autre fenêtre' } }));
  await todo.waitForTimeout(800);
  verify('1c. demande adressée à une autre fenêtre : ignorée', !(await shown()).includes('Pour une autre fenêtre'));
  await sw.evaluate(() => chrome.storage.session.set({ pending: { id: 'pub', mode: 'global', autoSend: true, fresh: true, newConv: { id: 'c1', title: 'Réunion : X' }, text: 'Rédige le compte rendu', attachments: [{ kind: 'text', name: 't.txt', text: 'bla' }] } }));
  await todo.waitForTimeout(1500);
  verify('2. réponse en cours : publication affichée dans un nouveau fil', (await shown()).includes('Rédige le compte rendu'));
  await todo.click('#refresh'); await todo.waitForTimeout(1500);
  verify('3. réponse en cours : nouvelle demande affichée dans un nouveau fil', (await shown()).trim() === '/todo');
  // Panneau resté chargé sur l'onglet précédent : la demande d'un autre onglet va au panneau qui s'ouvre sur celui-ci.
  const before = await shown();
  const todo2 = await ctx.newPage(); await todo2.goto(`chrome-extension://${ID}/todo/todo.html?b`); await todo2.waitForTimeout(800);
  await todo2.click('#refresh'); await todo2.waitForTimeout(2000);
  const t2 = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.url.includes('sidepanel') && x.id !== t.id);
  const ws2 = t2 && new WebSocket(t2.webSocketDebuggerUrl); if (ws2) await new Promise((r) => { ws2.onopen = r; });
  const other = ws2 ? await new Promise((r) => { ws2.onmessage = (m) => r(JSON.parse(m.data).result.result.value); ws2.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: "document.getElementById('messages').innerText" } })); }) : '';
  verify('4. autre onglet : demande prise par son panneau, pas par celui resté chargé', other.trim() === '/todo' && (await shown()) === before);
  // Demande sans onglet précis (question de l'enregistreur, notification « Compte rendu ? ») : les deux panneaux restés
  // chargés la reçoivent, un seul doit la prendre, celui de l'onglet affiché.
  const texts = async () => [await shown(), await new Promise((r) => { ws2.onmessage = (m) => r(JSON.parse(m.data).result.result.value); ws2.send(JSON.stringify({ id: 2, method: 'Runtime.evaluate', params: { expression: "document.getElementById('messages').innerText" } })); })].map((x) => x.includes('Question sans onglet'));
  const ask = (n) => sw.evaluate((k) => chrome.storage.session.set({ pending: { id: `libre${k}`, mode: 'global', autoSend: true, fresh: true, text: `Question sans onglet ${k}` } }), n);
  await ask(1); await todo2.waitForTimeout(2000);
  const free = await texts();
  verify('5. sans onglet précis : prise une seule fois, par le panneau affiché', !free[0] && free[1], JSON.stringify(free));
  ws2?.close();
  ws.close(); await ctx.close(); srv.close(); process.exit(0);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
