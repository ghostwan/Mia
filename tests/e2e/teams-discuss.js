// Discussion Teams suivie dans le chat (expérimental) : nom deviné, onglet de Mia ouvert à part (celui de l'utilisateur, sur une
// autre conversation, n'est pas touché), messages affichés, réponse reçue → Mia fait le point seule et sans outils, erreur du modèle,
// messages joints à la question suivante, onglet quitté puis retrouvé, rechargement, arrêt. Suivi par le lien d'un message : fil d'un
// canal ouvert par son lien (page « ouvrir l'application » passée), ses réponses seules. Fausse page Teams, faux modèle.
const { chromium } = require('playwright');
const https = require('https'); const http = require('http');
const { EXT, tmp, certs, shot, verify } = require('../lib');

const TEAMS = `<title>Conversation | Microsoft Teams</title><style>body{display:flex;margin:0;height:100vh}nav{width:60px}#left{width:320px}#right{flex:1}</style>
<nav><button id="app-bar-86fcd49b-61a2-4701-b771-54728cd291fb" aria-label="Conversation">c</button></nav>
<div id="left"><div role="tree"></div></div><div id="right" role="main"></div><script>
const boot = () => {
const day = new Date(); day.setHours(0, 0, 0, 0); const base = Math.max(+day + 1000, Date.now() - 600000);
window.current = ''; const CHATS = { 'Équipe Orion': [['Zoé MARTIN', base, 'bonjour à tous']], 'Zoé MARTIN': [['Zoé MARTIN', base - 90000000, 'vieux message'], ['', base + 1000, 'Un invité peut-il modifier les scènes ?']], 'Paul': [['Paul', base, 'privé']] };
const draw = () => { document.title = 'Conversation | ' + current + ' | Microsoft Teams';
  for (const el of document.querySelectorAll('[role=treeitem]')) el.setAttribute('aria-selected', el.dataset.n === current);
  let last = null;
  document.getElementById('right').innerHTML = '<h2 data-tid="chat-title">' + current + '</h2><div data-tid="message-pane-list-viewport">' + CHATS[current].map(([who, t, text]) => { const head = who && who !== last ? '<span data-tid="message-author-name">' + who + '</span>' : ''; last = who;
    return '<div data-tid="chat-pane-item"><div class="' + (who ? 'fui-ChatMessage' : 'fui-ChatMyMessage') + '">' + head + '<div data-tid="chat-pane-message" data-mid="' + t + '"><div id="content-' + t + '"><p>' + text + '</p></div></div></div></div>'; }).join('') + '</div>'; };
document.querySelector('[role=tree]').innerHTML = Object.keys(CHATS).map((n) => '<div role="treeitem" data-n="' + n + '"><b>' + n + '</b><p>' + (CHATS[n].at(-1)[0] || 'Vous') + ' : ' + CHATS[n].at(-1)[2] + '</p></div>').join('');
for (const el of document.querySelectorAll('[role=treeitem]')) el.onclick = () => { current = el.dataset.n; setTimeout(draw, 100); };
window.say = (who, text) => { CHATS['Zoé MARTIN'].push([who, Date.now(), text]); if (current) draw(); };
window.go = (n) => { current = n; draw(); };
// Lien d'un message ouvert : le canal, ses fils (un ancien, celui du lien, un plus récent), sans conversation sélectionnée.
const dl = location.hash.startsWith('#/l/message/') ? location.hash.split('?')[1] : '';
if (dl) { const q = new URLSearchParams(dl); const root = Number(q.get('parentMessageId'));
  const post = (t, who, text) => '<div data-tid="channel-pane-message" data-mid="' + t + '" class="' + (who ? 'fui-ChatMessage' : 'fui-ChatMyMessage') + '"><span data-tid="message-author-name">' + who + '</span><div id="content-' + t + '"><p>' + text + '</p></div></div>';
  const threads = [[[root - 60000, 'Paul', 'un fil plus ancien']], [[root, 'Zoé MARTIN', 'Le correctif part-il en prod ?'], [root + 5000, 'Paul', 'pas avant jeudi']], [[root + 9000, 'Paul', 'un autre fil, sans rapport']]];
  const show = () => { document.title = q.get('channelName') + ' | ' + q.get('teamName') + ' | Microsoft Teams';
    document.getElementById('right').innerHTML = '<h2 data-tid="channel-header-title">' + q.get('channelName') + '</h2>' + threads.map((th) => '<section>' + post(...th[0]) + '<div class="replies">' + th.slice(1).map((r) => post(...r)).join('') + '</div></section>').join(''); };
  window.reply = (who, text) => { threads[1].push([Date.now(), who, text]); show(); };
  window.other = (text) => { threads.push([[Date.now(), 'Paul', text]]); show(); };
  show(); }
window.booted = true; document.querySelector('nav').hidden = false; };
document.querySelector('nav').hidden = true; const navHtml = document.querySelector('nav').innerHTML; document.querySelector('nav').innerHTML = '';
setTimeout(() => { document.querySelector('nav').innerHTML = navHtml; boot(); }, 9000);
</script>`;

const requests = []; let fail = false;
const model = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    if (fail) { res.writeHead(500); return res.end('panne'); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `**Tranché** : point ${requests.length}.\n\n- [ ] Thermostat` } }] })}\n\ndata: [DONE]\n\n`);
  });
});
// Un lien de message passe par la page qui propose l'application de bureau ; son bouton mène à Teams web.
const LAUNCHER = `<title>Microsoft Teams</title><button>Ouvrir Teams</button><button id="openTeamsClientInBrowser">Utiliser l’application web à la place</button>
<script>document.getElementById('openTeamsClientInBrowser').onclick = () => { location.href = '/v2/#' + new URLSearchParams(location.search).get('url'); };</script>`;
const teamsSrv = https.createServer(certs(), (q, r) => {
  if (q.url.startsWith('/l/message/')) { r.writeHead(302, { location: `/dl/launcher/launcher.html?url=${encodeURIComponent(q.url)}` }); return r.end(); }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(q.url.startsWith('/dl/launcher/') ? LAUNCHER : TEAMS);
});

(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r)); await new Promise((r) => teamsSrv.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('discuss'), { channel: 'chromium', headless: true, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', `--host-resolver-rules=MAP teams.microsoft.com 127.0.0.1:${teamsSrv.address().port}`, '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const settings = { features: { todo: false, services: false }, provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${model.address().port}/v1` }, model: { custom: 'mock' } };
  await sw.evaluate(([s, conversations]) => chrome.storage.local.set({ settings: s, conversations }), [settings,
    [{ id: 'a', mode: 'global', title: 'Rôles', pageKeys: [], updatedAt: Date.now(), messages: [{ role: 'user', text: 'détail moi ce que je dois demander a Zoé' }, { role: 'assistant', text: '- [ ] Scènes\n- [ ] Thermostat' }] }]]);
  const errors = [];
  const p = await ctx.newPage(); await p.setViewportSize({ width: 380, height: 800 }); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?conv=a`);
  const open = async () => { await p.waitForSelector('#model option', { state: 'attached' }); if (!(await p.locator('.msg.assistant .actions').count())) { await p.click('#btn-history'); await p.click('#history-list .conv'); } await p.waitForSelector('.msg.assistant .actions'); };
  await open();
  verify('Outlook et Teams non utilisés : pas de bouton', await p.locator('.actions .follow').count() === 0);
  await sw.evaluate(async () => { const { settings: s } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...s, services: { m365: { enabled: true, session: true } } } }); });
  await p.waitForTimeout(400); await p.reload(); await open();

  // L'utilisateur a son propre onglet Teams, sur une autre conversation.
  const mine = await ctx.newPage(); await mine.goto('https://teams.microsoft.com/v2/'); await mine.waitForFunction(() => window.booted); await mine.evaluate(() => window.go('Paul'));
  await p.bringToFront();
  await p.locator('.actions .follow').click();
  verify('nom deviné d’après la question', await p.inputValue('#discuss input') === 'Zoé');
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#discuss .pin-row')].every((r) => r.getBoundingClientRect().height < 40 && r.scrollWidth <= r.clientWidth));
  verify('   saisie sur une ligne', await fits());
  const [own] = await Promise.all([ctx.waitForEvent('page'), p.press('#discuss input', 'Enter')]);
  await p.waitForSelector('#discuss .discuss-msg', { timeout: 25000 });
  verify('nom complet repris de Teams', await p.textContent('#discuss .pin-go .t') === 'Zoé MARTIN');
  verify('messages du jour seulement', await p.locator('#discuss .discuss-msg').count() === 1 && /modifier les scènes/.test(await p.textContent('#discuss .discuss-list')));
  verify('onglet de l’utilisateur intact', await mine.evaluate(() => current) === 'Paul', '| la conversation à son nom, pas le groupe', await own.evaluate(() => current) === 'Zoé MARTIN');
  verify('mon message seul ne déclenche rien', requests.length === 0);

  // Réponse en deux messages : un seul point, après le silence.
  await own.evaluate(() => { window.say('Zoé MARTIN', 'non, un invité ne touche à aucune config <img alt="👍">'); });
  await p.waitForFunction(() => /aucune config/.test(document.querySelector('.discuss-list')?.textContent || ''), null, { timeout: 15000 });
  await own.evaluate(() => { window.say('Zoé MARTIN', 'c’est l’admin qui choisit'); });
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 800 }); verify(`rien ne déborde à ${w} px`, await fits(), '| nom en entier', await p.$eval('#discuss .pin-go .t', (t) => t.scrollWidth <= t.clientWidth)); await p.screenshot({ path: shot(`teams-discuss-attente-${w}.png`) }); }
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant').length === 2 && !document.querySelector('.msg.live'), null, { timeout: 35000 });
  const sent = JSON.stringify(requests[0].messages);
  verify('Mia fait le point seule, une fois', requests.length === 1, '| avec les deux réponses et l’emoji', /aucune config 👍/.test(sent) && /admin qui choisit/.test(sent), '| la liste d’avant', /Scènes/.test(sent));
  verify('   sans aucun outil', !requests[0].tools);
  verify('   réponses montrées comme venant de Teams', /Teams · Zoé MARTIN/.test(await p.textContent('.msg.from-teams')));
  await p.screenshot({ path: shot('teams-discuss-470.png') });
  const stored = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === 'a'));
  const saved = await stored();
  verify('gardé avec la conversation', saved.messages.length === 4 && saved.discussion.messages.length === 3 && saved.discussion.messages.every((m) => m.sent));

  // Modèle en panne : dit dans la carte, rien n'est perdu ; la question suivante emporte la réponse.
  fail = true;
  await own.evaluate(() => { window.say('Zoé MARTIN', 'plafond à 22 degrés'); });
  await p.waitForSelector('#discuss .pin-text:has-text("Faire le point")', { timeout: 15000 });
  await p.click('#discuss .pin-text:has-text("Faire le point")');
  await p.waitForSelector('.discuss-error', { timeout: 15000 });
  verify('échec : signalé, conversation inchangée', await p.locator('.msg').count() === 4 && /pas pu faire le point/.test(await p.textContent('.discuss-error')));
  fail = false;
  await p.fill('#input', 'Et donc ?'); await p.press('#input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant').length === 3 && !document.querySelector('.msg.live'), null, { timeout: 20000 });
  verify('réponse jointe à la question suivante', /plafond à 22 degrés[\s\S]*Et donc/.test(requests.at(-1).messages.at(-1).content));
  verify('   outil de suivi proposé dans le chat', requests.at(-1).tools.some((t) => t.function.name === 'teams_discussion'));

  // L'onglet de Mia part ailleurs : elle y revient. Panneau rechargé : le suivi reprend, dans le même onglet.
  await own.evaluate(() => window.go('Paul'));
  await own.waitForFunction(() => current === 'Zoé MARTIN', null, { timeout: 25000 });
  verify('conversation retrouvée', true);
  await p.reload(); await open();
  await p.waitForFunction(() => /En direct/.test(document.querySelector('#discuss')?.textContent || ''), null, { timeout: 10000 });
  verify('reprise après rechargement', ctx.pages().filter((x) => /teams/.test(x.url())).length === 2);

  await p.click('#discuss [aria-label="Ne plus suivre cette discussion"]');
  await p.waitForTimeout(800);
  verify('arrêt : carte retirée, onglet de Mia refermé, celui de l’utilisateur gardé', await p.locator('#discuss').isHidden() && own.isClosed() && !mine.isClosed());
  verify('   échanges gardés', (await stored()).messages.length === 6 && !(await stored()).discussion);

  // Lien d'un message : le fil d'un canal, qui n'est pas dans les conversations récentes. Seul ce fil est lu, depuis son premier message.
  const root = Date.now() - 2 * 86400000;
  const link = `https://teams.microsoft.com/l/message/19:abc@thread.tacv2/${root + 5000}?tenantId=t&groupId=g&parentMessageId=${root}&teamName=${encodeURIComponent('Équipe Alpha & Beta')}&channelName=General&createdTime=${root + 5000}`;
  await p.locator('.actions .follow').last().click();
  await p.fill('#discuss input', 'https://teams.microsoft.com/v2/'); await p.press('#discuss input', 'Enter');
  await p.waitForFunction(() => /ne mène pas à un message Teams/.test(document.querySelector('#banner')?.textContent || ''));
  verify('lien qui n’est pas celui d’un message : dit, saisie gardée', await p.locator('#discuss input').count() === 1 && ctx.pages().filter((x) => /teams/.test(x.url())).length === 1);
  await p.fill('#discuss input', link);
  const before = requests.length;
  const [thread] = await Promise.all([ctx.waitForEvent('page'), p.press('#discuss input', 'Enter')]);
  await p.waitForSelector('#discuss .discuss-msg', { timeout: 30000 });
  verify('   avertissement retiré une fois le lien accepté', await p.locator('#banner').isHidden());
  verify('lien : canal et équipe en titre, pas l’adresse', await p.textContent('#discuss .pin-go .t') === 'General · Équipe Alpha & Beta');
  verify('   page « ouvrir l’application » passée', /\/v2\/#\/l\/message\//.test(thread.url()), thread.url().slice(0, 60));
  const listed = () => p.textContent('#discuss .discuss-list');
  verify('   le fil du lien depuis son premier message, même ancien', /part-il en prod/.test(await listed()) && /pas avant jeudi/.test(await listed()), '| daté', /\d\d\/\d\d\/\d{4}/.test(await listed()), '| pas les autres fils du canal', !/plus ancien|sans rapport/.test(await listed()));
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 800 }); verify(`   rien ne déborde à ${w} px`, await fits()); await p.screenshot({ path: shot(`teams-discuss-lien-${w}.png`) }); }
  await thread.evaluate(() => { window.other('encore un autre fil'); window.reply('Paul', 'finalement mercredi'); });
  await p.waitForFunction(() => /finalement mercredi/.test(document.querySelector('.discuss-list')?.textContent || ''), null, { timeout: 15000 });
  verify('   nouvelle réponse du fil lue, pas le nouveau fil', !/encore un autre fil/.test(await listed()));
  await p.waitForFunction((n) => document.querySelectorAll('.msg.assistant').length === n && !document.querySelector('.msg.live'), await p.locator('.msg.assistant').count() + 1, { timeout: 40000 });
  const point = JSON.stringify(requests.at(-1).messages.at(-1));
  verify('   Mia fait le point sur le fil', requests.length === before + 1 && /part-il en prod/.test(point) && /finalement mercredi/.test(point) && !/sans rapport|autre fil/.test(point));
  const kept = (await stored()).discussion;
  verify('   lien gardé avec la conversation', kept.link.url === link && kept.link.root === String(root) && kept.since === root);
  await p.reload(); await open();
  await p.waitForFunction(() => /En direct/.test(document.querySelector('#discuss')?.textContent || ''), null, { timeout: 10000 });
  verify('   reprise après rechargement, dans le même onglet', !thread.isClosed() && ctx.pages().filter((x) => /teams/.test(x.url())).length === 2);
  await p.click('#discuss [aria-label="Ne plus suivre cette discussion"]');
  await p.waitForFunction(() => document.querySelector('#discuss').hidden);
  await thread.waitForEvent('close', { timeout: 5000 }).catch(() => {});
  verify('   arrêt : onglet de Mia refermé', thread.isClosed());

  // Nom inconnu : dit clairement.
  await p.locator('.actions .follow').last().click(); await p.fill('#discuss input', 'Inconnu'); await p.press('#discuss input', 'Enter');
  await p.waitForSelector('.discuss-error', { timeout: 25000 });
  const diag = await p.evaluate(async () => { let t = ''; navigator.clipboard.writeText = async (x) => { t = x; }; document.querySelector('.discuss-error .link').click(); await 0; return t; });
  verify('diagnostic sans nom ni message', /chat-pane-message/.test(diag) && !/Zoé|MARTIN|Paul|privé|config|Inconnu/.test(diag));
  verify('introuvable : dit et réessayable', /pas dans vos conversations/.test(await p.textContent('.discuss-error')) && await p.locator('#discuss .pin-text:has-text("Réessayer")').count() === 1);
  await p.screenshot({ path: shot('teams-discuss-introuvable.png') });
  verify('aucune erreur de page', errors.length === 0, errors.join(' ; '));
  await ctx.close(); model.close(); teamsSrv.close();
})().catch(async (e) => { console.error('ECHEC', e); process.exit(1); });
