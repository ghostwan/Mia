// /todo : Mia ouvre Teams et Outlook dans des onglets en arrière-plan avant de chercher (réglage todoTabs, vrai par défaut, étapes
// visibles), sans prendre le focus ni toucher aux onglets de l'utilisateur, et la referme ; case décochée : rien n'est ouvert. Outlook resté sur la
// page de connexion Microsoft : Mia le dit dans le chat et attend (connexion détectée, « C'est bon » ou message tapé).
const { chromium } = require('playwright'); const http = require('http'); const https = require('https');
const { EXT, ID, tmp, certs, verify } = require('../lib');

const asked = [];
const model = http.createServer((q, r) => { let b = ''; q.on('data', (c) => b += c); q.on('end', () => {
  if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[{"id":"m"}]}'); }
  asked.push(b);
  r.writeHead(200, { 'content-type': 'text/event-stream' });
  r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'To-do à jour.' } }] })}\n\n`);
  r.end('data: [DONE]\n\n');
}); });
let needLogin = false;
const site = https.createServer(certs(), (q, r) => {
  if (needLogin && q.headers.host.startsWith('outlook.office.com')) { r.writeHead(302, { location: 'https://login.microsoftonline.com/common/oauth2/authorize' }); return r.end(); }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>${q.headers.host}</title>ok`); });

(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const port = site.address().port;
  const ctx = await chromium.launchPersistentContext(tmp('todotabs'), { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=MAP outlook.office.com 127.0.0.1:${port}, MAP teams.microsoft.com 127.0.0.1:${port}, MAP login.microsoftonline.com 127.0.0.1:${port}`, '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const set = (todoTabs) => sw.evaluate(({ base, todoTabs }) => chrome.storage.local.set({ settings: { todoSources: { ids: ['outlook', 'teams', 'recordings', 'chats'] }, features: { todo: true }, services: { m365: { enabled: true, session: false } }, provider: 'custom', custom: { baseUrl: base }, model: { custom: 'm' }, ...(todoTabs === undefined ? {} : { todoTabs }) } }), { base: `http://127.0.0.1:${model.address().port}/v1`, todoTabs });
  const work = () => sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url).filter((u) => /teams\.microsoft|outlook\.office/.test(u)).sort());
  const run = async () => {
    const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await p.waitForSelector('#input');
    const n = asked.length;
    await p.click('button.suggest:has-text("Mettre à jour ma to-do")');
    for (let i = 0; i < 80 && asked.length === n; i++) await p.waitForTimeout(250);
    await p.waitForTimeout(300);
    const steps = await p.$$eval('.msg.assistant .steps *', (l) => l.map((x) => x.textContent)).catch(() => []);
    await p.close();
    return steps.join(' | ');
  };

  // Teams et Outlook choisis, réglages sans todoTabs : ouverture par défaut.
  await set(undefined);
  await sw.evaluate(() => { globalThis.seenGroups = []; chrome.tabGroups.onUpdated.addListener((g) => { if (g.title) globalThis.seenGroups.push(`${g.title}|${g.color}`); }); });
  const steps = await run();
  const groups = await sw.evaluate(async () => ({ seen: [...new Set(globalThis.seenGroups)], left: (await chrome.tabGroups.query({})).length }));
  verify('groupe « Mia · To-do » pendant la tâche', groups.seen.includes('Mia · To-do|purple'), '| retiré à la fin', groups.left === 0, JSON.stringify(groups.seen));
  verify('défaut: onglets refermés en fin de tâche', (await work()).length === 0,
    '| étapes', /Ouverture de Teams/.test(steps) && /Ouverture de Outlook/.test(steps), '| sources annoncées', /Source : Teams : conversations du jour/.test(steps) && /Source : Mails : reçus aujourd'hui/.test(steps) && /Source : Réunions enregistrées par Mia/.test(steps) && !/Source : Comptes rendus/.test(steps), '| ouverts avant le modèle', asked.length === 1);
  // Déjà ouverts par l'utilisateur : Mia travaille dans les siens, ceux de l'utilisateur ne bougent pas.
  await sw.evaluate(async () => { for (const url of ['https://teams.microsoft.com/v2/', 'https://outlook.office.com/mail/']) await chrome.tabs.create({ url, active: false }); });
  await new Promise((r) => setTimeout(r, 1500));
  await sw.evaluate(() => {
    globalThis.seen = { made: 0, shown: 0, windows: 0, touched: [], focus: [] }; chrome.windows.onCreated.addListener(() => { globalThis.seen.windows++; });
    chrome.windows.onFocusChanged.addListener((id) => { if (id !== -1) globalThis.seen.focus.push(id); });
    chrome.tabs.query({}).then((l) => { globalThis.seen.before = l.map((t) => t.id); globalThis.seen.main = l[0].windowId; });
    chrome.tabs.onCreated.addListener((t) => { if (/teams|outlook/.test(t.pendingUrl || t.url || '')) { globalThis.seen.made++; if (t.active) globalThis.seen.shown++; } });
    chrome.tabs.onUpdated.addListener((id, c) => { if (globalThis.seen.before?.includes(id) && c.url) globalThis.seen.touched.push(c.url); });
  });
  await run();
  const seen = await sw.evaluate(async () => ({ made: globalThis.seen.made, shown: globalThis.seen.shown, windows: globalThis.seen.windows, touched: globalThis.seen.touched, stolen: globalThis.seen.focus.filter((w) => w !== globalThis.seen.main).length, left: (await chrome.windows.getAll()).length }));
  verify('déjà ouverts: deux onglets de Mia, jamais affichés, aucune fenêtre', seen.made === 2 && !seen.shown && !seen.windows && seen.left === 1, '| les vôtres intacts', (await work()).length === 2 && !seen.touched.length, '| jamais passées devant', seen.stolen === 0);
  // Case décochée : rien n'est ouvert.
  for (const t of await sw.evaluate(() => chrome.tabs.query({}))) if (/teams|outlook/.test(t.url)) await sw.evaluate((id) => chrome.tabs.remove(id), t.id);
  await set(false);
  await run();
  verify('case décochée: rien d’ouvert', (await work()).length === 0, '| modèle appelé quand même', asked.length === 3);

  // Outlook redirigé vers la page de connexion : carte dans le chat, le modèle attend.
  const closeWork = async () => { for (const t of await sw.evaluate(() => chrome.tabs.query({}))) if (/teams|outlook|login\./.test(t.url)) await sw.evaluate((id) => chrome.tabs.remove(id), t.id); };
  await closeWork();
  await set(undefined);
  needLogin = true;
  let shownLogin = false;
  const login = async (resume) => {
    const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await p.waitForSelector('#input');
    const n = asked.length;
    await p.click('button.suggest:has-text("Mettre à jour ma to-do")');
    const card = await p.waitForSelector('.msg.assistant .confirm:has-text("Connexion à Outlook nécessaire")', { timeout: 40000 }).then(() => true, () => false);
    await p.waitForTimeout(500);
    const waiting = asked.length === n;
    if (!shownLogin) { shownLogin = true; const see = () => sw.evaluate(async () => { const t = (await chrome.tabs.query({})).find((x) => /login\.microsoftonline/.test(x.url)); return { notes: Object.keys(await chrome.notifications.getAll()).filter((k) => k === 'mia-login:outlook').length, active: t.active }; });
      const s = await see(); verify('connexion: notification, onglet laissé en arrière-plan', s.notes === 1 && !s.active, JSON.stringify(s));
      await sw.evaluate(async () => { const [k] = Object.keys(await chrome.notifications.getAll()); chrome.notifications.onClicked.dispatch(k); }); await p.waitForTimeout(500);
      const a = await see(); verify('   clic : page de connexion affichée', a.notes === 0 && a.active, JSON.stringify(a)); }
    await resume(p);
    await p.waitForFunction((k) => document.querySelectorAll('.msg.assistant').length && !document.querySelector('.msg.assistant .confirm'), null, { timeout: 15000 }).catch(() => {});
    for (let i = 0; i < 80 && asked.length === n; i++) await p.waitForTimeout(250);
    const steps = await p.$$eval('.msg.assistant .steps *', (l) => l.map((x) => x.textContent).join(' | ')).catch(() => '');
    await p.close();
    return { card, waiting, resumed: asked.length > n, steps };
  };
  // Connexion faite dans l'onglet : détectée, la carte se ferme seule.
  let r = await login(async () => {
    needLogin = false;
    const t = (await sw.evaluate(() => chrome.tabs.query({}))).find((x) => /login\.microsoftonline/.test(x.url));
    await sw.evaluate((id) => chrome.tabs.update(id, { url: 'https://outlook.office.com/mail/' }), t.id);
  });
  verify('connexion: carte affichée', r.card, '| modèle en attente', r.waiting, '| reprise après connexion', r.resumed, '| étape', /En attente de la connexion à Outlook/.test(r.steps));
  // Message tapé dans la saisie : vaut « c'est bon ».
  await closeWork(); needLogin = true;
  r = await login(async (p) => { await p.fill('#input', 'c’est bon'); await p.press('#input', 'Enter'); });
  verify('connexion: message tapé', r.card && r.waiting && r.resumed);
  // « Ignorer » : le modèle part quand même.
  await closeWork(); needLogin = true;
  r = await login(async (p) => { await p.click('.confirm button:has-text("Ignorer")'); });
  verify('connexion: ignorer', r.card && r.waiting && r.resumed);
  await ctx.close(); model.close(); site.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
