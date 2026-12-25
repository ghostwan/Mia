// État de Mia : la page vérifie le poste et les pages ouvertes sans rien modifier. Agent local (vrai hôte natif, faux agent) :
// outils, agent, connecteurs, accès à Outlook et Teams, lecture réelle dans la fenêtre de Mia (faux Teams et Outlook), repères, rapport sans nom. Fournisseur par API : hôte ancien puis absent,
// dépôt de synchronisation public puis privé, « Relancer ». Captures à 380, 470 et 1180 px.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const http = require('http'); const https = require('https');
const { EXT, ID, FIX, tmp, shot, certs, verify, same } = require('../lib');

const BAR = { act: 'app-bar-14d6962d-6eeb-4f48-8890-de55454bb136', chat: 'app-bar-86fcd49b-61a2-4701-b771-54728cd291fb' };
const TEAMS = `<title>Conversation | Zoé MARTIN | Microsoft Teams</title><style>body{display:flex;margin:0;height:100vh}nav{width:60px}#left{width:320px}#right{flex:1}</style>
<nav><button id="${BAR.act}" aria-label="Activité" onclick="show('act')">a</button><button id="${BAR.chat}" aria-label="Conversation" onclick="show('chat')">c</button></nav>
<div id="left"></div>
<div id="right" role="main"><h2 data-tid="chat-title">Zoé MARTIN</h2><div data-tid="message-pane-list-viewport">
<div data-tid="chat-pane-item"><span data-tid="message-author-name">Zoé MARTIN</span><div data-tid="chat-pane-message" data-mid="1766650000000"><div id="content-1766650000000"><p>Budget secret du projet Orion</p></div></div></div></div></div>
<script>const V = { act: '<h2>Activité</h2><button aria-pressed="false" onclick="this.setAttribute(&quot;aria-pressed&quot;, &quot;true&quot;)">@Mentions</button><button aria-pressed="false">Non lu</button><div role="list"><div role="listitem">Zoé MARTIN vous a mentionné hier</div><div role="listitem">Paul a répondu dans Orion</div></div>',
  chat: '<div role="tree"><div role="treeitem" aria-selected="true">Zoé MARTIN bonjour</div><div role="treeitem">Équipe Orion salut à tous</div></div>' };
function show(k) { document.getElementById('left').innerHTML = V[k]; } show('chat');</script>`;
const OUTLOOK = `<title>Courrier - Outlook</title><div role="tree"><div role="treeitem">Boîte de réception</div></div>
<div role="listbox"><div role="option" aria-label="Zoé MARTIN Budget secret Orion 10:02">Zoé MARTIN Budget</div><div role="option" aria-label="Paul Point hebdomadaire 09:12">Paul Point hebdo</div></div>`;
const teams = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(/outlook/.test(q.headers.host) ? OUTLOOK : TEAMS); });
const model = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'mock' }] })); });

const hostFile = (profile) => path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json');
function installHost(profile, command) {
  const launcher = path.join(tmp('launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('home')}"\nexec "${process.execPath}" ${command}\n`, { mode: 0o755 });
  fs.mkdirSync(path.dirname(hostFile(profile)), { recursive: true });
  fs.writeFileSync(hostFile(profile), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
}
async function launch(profile, settings, args = []) {
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 1180, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, ...args] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  return ctx;
}
const errors = [];
async function openPage(ctx) {
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.__clip = []; navigator.clipboard.writeText = async (t) => { window.__clip.push(t); }; });
  await page.goto(`chrome-extension://${ID}/diagnostic/diagnostic.html`);
  return page;
}
const done = (page) => page.waitForSelector('body[data-done="1"]', { timeout: 90000 });
const row = async (page, id) => ({ state: await page.getAttribute(`li[data-check="${id}"]`, 'class'), text: (await page.textContent(`li[data-check="${id}"]`)).replace(/\s+/g, ' ') });

(async () => {
  await new Promise((r) => teams.listen(0, '127.0.0.1', r)); await new Promise((r) => model.listen(0, '127.0.0.1', r));

  // 1. Agent local : vrai hôte natif, faux agent, faux Teams ouvert sur une conversation.
  let profile = tmp('diag-cli');
  installHost(profile, `"${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"`);
  let ctx = await launch(profile, { provider: 'copilot-cli', features: { todo: true, services: true }, services: { m365: { enabled: true, session: true } } }, ['--no-proxy-server', `--host-resolver-rules=MAP teams.microsoft.com 127.0.0.1:${teams.address().port}, MAP outlook.office.com 127.0.0.1:${teams.address().port}`, '--ignore-certificate-errors']);
  const tab = await ctx.newPage();
  await tab.goto('https://teams.microsoft.com/v2/');
  let page = await openPage(ctx);
  await page.waitForSelector('li.run');
  verify('pendant la vérification : étape en cours, avancement, boutons en attente', /\d sur \d+ :/.test(await page.textContent('#progress')), await page.isDisabled('#copy'), await page.isDisabled('#rerun'));
  await done(page);
  let r = await row(page, 'host');
  verify('outils de Mia : installés, version de Node', r.state === 'ok', /Installés \(.*Node \d+/.test(r.text), r.text);
  r = await row(page, 'agent');
  verify('agent : démarre et ouvre une session', r.state === 'ok', /démarre et ouvre une session \(\d+ modèles?\)/.test(r.text), r.text);
  r = await row(page, 'connectors');
  verify('connecteurs : ceux en défaut sont nommés, avec la raison', r.state === 'warn', /notion \((en échec|ne répond pas encore)\)/.test(r.text), /google \(connexion à refaire\)/.test(r.text), r.text);
  r = await row(page, 'transcription');
  verify('transcription : moteur absent signalé', r.state === 'warn', /non installé/.test(r.text));
  same('synchronisation non réglée : non vérifiée', (await row(page, 'sync')).state, 'off');
  r = await row(page, 'teams-chat');
  verify('Teams, conversation affichée : discussion suivie reconnue', r.state === 'ok', /Reconnu \(4 repères sur 4\)/.test(r.text), r.text);
  same('Teams : liste des conversations reconnue', (await row(page, 'teams-list')).state, 'ok');
  same('Teams : bouton Activité reconnu', (await row(page, 'teams-activity')).state, 'ok');
  r = await row(page, 'access');
  verify('accès utilisé : le premier disponible, les précédents expliqués', r.state === 'ok', /Mia passe par : work iq\. Avant lui : application entra \(indisponible\)/.test(r.text), r.text);
  r = await row(page, 'read-activity');
  verify('lecture réelle du fil Activité, dans la fenêtre de Mia', r.state === 'ok', /Lu : 2 éléments/.test(r.text), r.text);
  r = await row(page, 'read-chats');
  verify('lecture réelle des conversations Teams', r.state === 'ok', /Lu : 2 éléments/.test(r.text), r.text);
  r = await row(page, 'read-inbox');
  verify('lecture réelle de la boîte de réception', r.state === 'ok', /Lu : 2 éléments/.test(r.text), r.text);
  verify('la fenêtre de Mia est refermée, l’onglet de l’utilisateur reste', ctx.pages().filter((p) => /teams\.microsoft|outlook\.office/.test(p.url())).length === 1, ctx.pages().map((p) => p.url()));
  same('Teams hors réunion : « qui parle » non vérifié', (await row(page, 'teams-speaker')).state, 'off');
  r = await row(page, 'outlook');
  verify('Outlook sans onglet à vous : repères non comptés, dit quoi ouvrir', r.state === 'off', /Aucun onglet Outlook ouvert/.test(r.text), /ouvrez Outlook sur le bon écran/.test(r.text));
  verify('bilan en tête', /points? à regarder/.test(await page.textContent('#verdict')), /vérifications : \d+ en ordre/.test(await page.textContent('#progress')));
  await page.click('#copy');
  await page.waitForFunction(() => window.__clip.length === 1);
  const report = await page.evaluate(() => window.__clip[0]);
  verify('rapport copié : états et nombres', /- \[En ordre\] Suivre une discussion Teams : messages=2 /.test(report), /- \[À regarder\] Connecteurs MCP : \d connectés, \d en défaut/.test(report), /- \[En ordre\] Lecture réelle : boîte de réception : count=2/.test(report), /Accès utilisé : entra=no workiq=ok session=no pages=ok/.test(report), report);
  verify('rapport copié : ni nom, ni texte de la page, ni connecteur', !/Zoé|Orion|Paul|notion|google/i.test(report));
  same('la page Teams n’a pas été modifiée', await tab.title(), 'Conversation | Zoé MARTIN | Microsoft Teams');
  await page.screenshot({ path: shot('diagnostic-1180.png'), fullPage: true });
  await ctx.close();

  // 2. Fournisseur par API : hôte d'avant le diagnostic, dépôt de synchronisation public.
  profile = tmp('diag-api');
  installHost(profile, `"${path.join(FIX, 'fake-host.mjs')}"`);
  ctx = await launch(profile, { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${model.address().port}/v1` }, model: { custom: 'mock' }, features: { todo: false, services: false }, sync: { github: { repo: 'me/mia-data', token: 'jeton-test' } } });
  let repo = { private: false, permissions: { push: true } }; const asked = [];
  await ctx.route('https://api.github.com/**', (route) => { asked.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`); route.fulfill({ json: repo }); });
  page = await openPage(ctx);
  await done(page);
  r = await row(page, 'host');
  verify('hôte ancien : à mettre à jour', r.state === 'warn', /version antérieure/.test(r.text), /Réglages du modèle/.test(r.text));
  r = await row(page, 'model');
  verify('fournisseur : répond, modèles comptés', r.state === 'ok', /1 modèle\)/.test(r.text));
  verify('Outlook et Teams non utilisés : aucune vérification Microsoft, aucune fenêtre ouverte', !(await page.$('li[data-check="access"]')), !(await page.$('li[data-check="outlook"]')), ctx.pages().length);
  verify('pas de ligne agent ni connecteurs hors agent local', !(await page.$('li[data-check="agent"]')), !(await page.$('li[data-check="connectors"]')));
  r = await row(page, 'sync');
  verify('dépôt public : en échec, dit quoi faire', r.state === 'fail', /public/.test(r.text), /privé/.test(r.text));
  same('GitHub : une seule lecture, aucune écriture', asked, ['GET /repos/me/mia-data']);
  verify('bilan : échec en tête', /1 point en échec/.test(await page.textContent('#verdict')));

  // Hôte désinstallé, dépôt passé en privé : « Relancer » relit tout.
  fs.rmSync(hostFile(profile));
  repo = { private: true, permissions: { push: true } };
  await page.click('#rerun');
  await page.waitForFunction(() => document.querySelector('li[data-check="sync"]')?.className === 'ok' && document.body.dataset.done === '1');
  r = await row(page, 'host');
  verify('outils absents hors agent local : à regarder, pas en échec', r.state === 'warn', /Non installés/.test(r.text));
  same('transcription : non vérifiée sans les outils', (await row(page, 'transcription')).state, 'off');
  verify('dépôt privé en écriture : en ordre', /Dépôt privé joignable, en écriture/.test((await row(page, 'sync')).text));
  verify('rien d’enregistré par le diagnostic', !(await page.evaluate(async () => Object.keys(await chrome.storage.local.get(null)).some((k) => /diag/i.test(k)))));
  verify('aucune erreur de page', !errors.length, errors);
  for (const width of [470, 380]) {
    await page.setViewportSize({ width, height: 860 });
    verify(`rien ne déborde à ${width} px`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: shot(`diagnostic-${width}.png`), fullPage: true });
  }
  await ctx.close();
  teams.close(); model.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
