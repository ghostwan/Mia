// État de Mia : la page vérifie le poste et les pages ouvertes sans rien modifier. Agent local (vrai hôte natif, faux agent) :
// outils, agent, connecteurs, repères d'un faux Teams, rapport copié sans nom. Fournisseur par API : hôte ancien puis absent,
// dépôt de synchronisation public puis privé, « Relancer ». Captures à 380, 470 et 1180 px.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const http = require('http'); const https = require('https');
const { EXT, ID, FIX, tmp, shot, certs, verify, same } = require('../lib');

const TEAMS = `<title>Conversation | Zoé MARTIN | Microsoft Teams</title>
<nav><button id="app-bar-86fcd49b-61a2-4701-b771-54728cd291fb" aria-label="Conversation">c</button></nav>
<div role="tree"><div role="treeitem" aria-selected="true">Zoé MARTIN</div></div>
<div role="main"><h2 data-tid="chat-title">Zoé MARTIN</h2><div data-tid="message-pane-list-viewport">
<div data-tid="chat-pane-item"><span data-tid="message-author-name">Zoé MARTIN</span><div data-tid="chat-pane-message" data-mid="1766650000000"><div id="content-1766650000000"><p>Budget secret du projet Orion</p></div></div></div></div></div>`;
const teams = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(TEAMS); });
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
  let ctx = await launch(profile, { provider: 'copilot-cli' }, ['--no-proxy-server', `--host-resolver-rules=MAP teams.microsoft.com 127.0.0.1:${teams.address().port}`, '--ignore-certificate-errors']);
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
  r = await row(page, 'teams-activity');
  verify('Teams : bouton Activité absent, à regarder', r.state === 'warn', /Non reconnu : bouton « Activité »/.test(r.text));
  same('Teams hors réunion : « qui parle » non vérifié', (await row(page, 'teams-speaker')).state, 'off');
  r = await row(page, 'outlook');
  verify('Outlook sans onglet : dit quoi ouvrir', r.state === 'off', /Aucun onglet Outlook ouvert/.test(r.text));
  verify('bilan en tête', /point.* à regarder/.test(await page.textContent('#verdict')), /vérifications : \d+ en ordre/.test(await page.textContent('#progress')));
  await page.click('#copy');
  await page.waitForFunction(() => window.__clip.length === 1);
  const report = await page.evaluate(() => window.__clip[0]);
  verify('rapport copié : états et nombres', /- \[En ordre\] Suivre une discussion Teams : messages=2 /.test(report), /- \[À regarder\] Connecteurs MCP : \d connectés, \d en défaut/.test(report), report);
  verify('rapport copié : ni nom, ni texte de la page, ni connecteur', !/Zoé|Orion|notion|google/i.test(report));
  same('la page Teams n’a pas été modifiée', await tab.title(), 'Conversation | Zoé MARTIN | Microsoft Teams');
  await page.screenshot({ path: shot('diagnostic-1180.png'), fullPage: true });
  await ctx.close();

  // 2. Fournisseur par API : hôte d'avant le diagnostic, dépôt de synchronisation public.
  profile = tmp('diag-api');
  installHost(profile, `"${path.join(FIX, 'fake-host.mjs')}"`);
  ctx = await launch(profile, { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${model.address().port}/v1` }, model: { custom: 'mock' }, sync: { github: { repo: 'me/mia-data', token: 'jeton-test' } } });
  let repo = { private: false, permissions: { push: true } }; const asked = [];
  await ctx.route('https://api.github.com/**', (route) => { asked.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`); route.fulfill({ json: repo }); });
  page = await openPage(ctx);
  await done(page);
  r = await row(page, 'host');
  verify('hôte ancien : à mettre à jour', r.state === 'warn', /version antérieure/.test(r.text), /Réglages du modèle/.test(r.text));
  r = await row(page, 'model');
  verify('fournisseur : répond, modèles comptés', r.state === 'ok', /1 modèle\)/.test(r.text));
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
