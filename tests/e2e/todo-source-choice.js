// /todo dans un profil perso : Mia demande où chercher (outils vus cochés d'avance), garde le choix, ne parle plus de Teams
// ni d'Outlook ; todo_source_read lit Gmail, Google Tasks, WhatsApp (onglet de l'utilisateur) et Claude (fausses pages).
const { chromium } = require('playwright'); const http = require('http'); const https = require('https');
const { EXT, ID, tmp, shot, certs, verify, same, waitFor } = require('../lib');

const asked = [];
const model = http.createServer((q, r) => { let b = ''; q.on('data', (c) => b += c); q.on('end', () => {
  if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[{"id":"m"}]}'); }
  asked.push(JSON.parse(b));
  r.writeHead(200, { 'content-type': 'text/event-stream' });
  r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'To-do à jour.' } }] })}\n\ndata: [DONE]\n\n`);
}); });
const PAGES = {
  'mail.google.com': `<div id="s"></div><table><tr class="zA zE"><td><span data-legacy-thread-id="abc123">Mairie</span></td><td>Dossier à compléter avant vendredi</td></tr><tr class="zA"><td><span class="T-KT T-KT-Jp"></span>Léa</td><td>Photos du week-end</td></tr></table><p>Boîte de réception de test, assez longue.</p>`,
  'tasks.google.com': '<main><h1>Mes tâches</h1><p>Racheter des piles, échéance demain</p><p>Prendre rendez-vous chez le dentiste</p></main>',
  'web.whatsapp.com': '<div id="pane-side" style="height:200px;overflow:auto"><div role="listitem"><div>Camille</div><div>Tu peux apporter le dessert ?</div><span aria-label="1 message non lu">1</span></div><div role="listitem"><div>Paul</div><div>Merci !</div></div></div>',
};
let loggedOut = false;
const site = https.createServer(certs(), (q, r) => {
  const host = q.headers.host;
  if (host === 'tasks.google.com' && loggedOut) { r.writeHead(302, { location: 'https://accounts.google.com/signin' }); return r.end(); }
  const body = host === 'claude.ai' ? (q.url.startsWith('/chat/') ? '<main><p>Rappelle-moi d’acheter un cadeau pour Jules avant samedi.</p></main>' : '<main><h1>Conversations récentes</h1><a href="/chat/42">Rappel cadeau de Jules</a></main>') : PAGES[host] || 'ok';
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>${host}</title>${body}`);
});

(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const hosts = [...Object.keys(PAGES), 'claude.ai', 'accounts.google.com', 'teams.microsoft.com', 'outlook.office.com'];
  const ctx = await chromium.launchPersistentContext(tmp('todochoice'), { channel: 'chromium', headless: true, viewport: { width: 380, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=${hosts.map((h) => `MAP ${h} 127.0.0.1:${site.address().port}`).join(', ')}`, '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((base) => chrome.storage.local.set({ settings: { features: { todo: true, services: false }, provider: 'custom', custom: { baseUrl: base }, model: { custom: 'm' } } }), `http://127.0.0.1:${model.address().port}/v1`);
  const mine = await ctx.newPage(); await mine.goto('https://web.whatsapp.com/');
  const mail = await ctx.newPage(); await mail.goto('https://mail.google.com/mail/u/0/'); await mail.close(); // reste dans l'historique
  const opened = () => sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url).filter((u) => /teams|outlook|google|claude/.test(u)));

  const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  const collect = () => p.click('button.suggest:has-text("Mettre à jour ma to-do")');
  await p.waitForSelector('#input'); await collect();
  await p.waitForSelector('.confirm:has-text("Où chercher vos tâches")');
  const ticked = () => p.$$eval('.todo-src input:checked', (l) => l.map((x) => x.value));
  same('question : outils vus cochés, messages privés non', await ticked(), ['gmail', 'recordings', 'chats']);
  verify('   modèle pas encore appelé', asked.length === 0);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.todo-src label span')].every((x) => x.scrollWidth <= x.clientWidth));
  verify('   rien ne déborde à 380 px', wide);
  await p.check('.todo-src input[value=whatsapp]'); await p.check('.todo-src input[value=gtasks]'); await p.check('.todo-src input[value=claude]');
  await p.fill('.todo-src-sites', 'pas une adresse'); await p.click('.confirm .primary');
  verify('   adresse refusée : la carte reste', await p.isVisible('.confirm') && asked.length === 0);
  await p.fill('.todo-src-sites', '');
  await p.screenshot({ path: shot('todo-sources-380.png') });
  await p.click('.confirm .primary');
  await p.waitForFunction(() => document.querySelector('.msg.assistant:not(.live)')?.textContent.includes('To-do à jour'));
  const sent = asked[0].messages.at(-1).content; const text = typeof sent === 'string' ? sent : JSON.stringify(sent);
  verify('consigne : sources du profil', /Gmail/.test(text) && /WhatsApp/.test(text) && /Google Tasks/.test(text), '| outils du travail absents', !/Outlook|Teams|Jira|Confluence/.test(text));
  const names = asked[0].tools.map((t) => t.function.name);
  verify('   outils', names.includes('todo_source_read'), '| ceux de Teams et Outlook retirés', !names.includes('tab_teams_chats') && !names.includes('tab_outlook_inbox'), '| rien de Microsoft ouvert', !(await opened()).some((u) => /teams|outlook/.test(u)));
  same('   choix gardé', await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.todoSources), { ids: ['gmail', 'gtasks', 'whatsapp', 'claude', 'recordings', 'chats'], sites: [] });

  const read = (args) => p.evaluate(async (a) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings())).run('todo_source_read', a); }, args);
  const [g1, g2] = await Promise.all([read({ source: 'gmail' }), read({ source: 'gmail', query: 'is:starred' })]);
  verify('Gmail : non lu, suivi, lien', /\[non lu\] Mairie.*#all\/abc123/.test(g1) && /\[suivi\] .*Léa/.test(g1), '| recherche', decodeURIComponent(g1).includes('#search/in:inbox newer_than:1d') && decodeURIComponent(g2).includes('#search/is:starred'));
  verify('   ouvrir un mail : refusé', /marquerait comme lu/.test(await read({ source: 'gmail', open: 'https://mail.google.com/mail/u/0/#all/abc123' })));
  verify('Google Tasks', /Racheter des piles/.test(await read({ source: 'gtasks' })));
  const wa = await read({ source: 'whatsapp' });
  verify('WhatsApp : onglet de l’utilisateur', /\[non lu\] Camille \| Tu peux apporter le dessert/.test(wa) && /- Paul \| Merci/.test(wa), '| pas d’autre onglet', (await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' })).length)) === 1);
  const list = await read({ source: 'claude' });
  verify('Claude : liste avec liens', /Rappel cadeau de Jules → https:\/\/claude\.ai\/chat\/42/.test(list), '| conversation', /acheter un cadeau/.test(await read({ source: 'claude', open: 'https://claude.ai/chat/42' })), '| autre site refusé', /doit être une adresse de Claude/.test(await read({ source: 'claude', open: 'https://exemple.test/' })));
  verify('source non choisie : refusée', /absente de ce profil/.test(await read({ source: 'gcal' })));
  await p.evaluate(async () => (await import('/lib/worktabs.js')).closeOpenedWorkTabs());
  verify('onglets de Mia refermés', (await opened()).length === 0, '| WhatsApp de l’utilisateur laissé', !mine.isClosed());
  loggedOut = true;
  verify('déconnecté : signalé', /demande une connexion/.test(await read({ source: 'gtasks' })));

  // Deuxième collecte : plus de question. Réglages : même choix, modifiable.
  const n = asked.length;
  await p.fill('#input', '/todo'); await p.press('#input', 'Enter'); await p.press('#input', 'Enter');
  for (let i = 0; i < 60 && asked.length === n; i++) await p.waitForTimeout(250);
  verify('ensuite : plus de question', asked.length > n && !(await p.$('.confirm')));
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${ID}/options/options.html#functions`);
  await o.waitForSelector('#todo-sources input');
  await o.uncheck('#todo-sources input[value=whatsapp]');
  await waitFor(o, async () => !(await chrome.storage.local.get('settings')).settings.todoSources.ids.includes('whatsapp'));
  verify('réglages : source retirée', true);
  await o.setViewportSize({ width: 900, height: 900 }); await o.locator('#todo-sources-row').scrollIntoViewIfNeeded();
  await o.screenshot({ path: shot('todo-sources-options.png') });
  await ctx.close(); model.close(); site.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
