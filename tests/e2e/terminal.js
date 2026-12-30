// Terminal dans le chat (expérimental) : désactivé par défaut (« !commande » part au modèle) ; coché dans les
// réglages, « !commande » et « /terminal commande » sont lancés par le vrai hôte natif sans appel au modèle, la
// sortie s'affiche dans la conversation, « cd » est suivi, le bouton d'arrêt tue la commande, et le modèle relit
// ensuite la commande et sa sortie. Un texte venu d'une autre page n'est jamais lancé. Bouton « Lancer » sur les
// blocs de commandes d'une réponse : absent tant que le réglage est décoché, il lance la commande au clic.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const fs = require('fs');
const http = require('http');
const path = require('path');

const calls = [];
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'réponse du modèle\n\n```bash\n$ echo LANCE_PAR_BOUTON\n```\n\n```js\nlet x\n```' } }] })}\n\n`); res.end('data: [DONE]\n\n');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const home = fs.realpathSync(tmp('term-home'));
  fs.mkdirSync(path.join(home, 'projet'));
  fs.writeFileSync(path.join(home, 'projet', 'notes.txt'), 'x');
  const profile = tmp('term-profile');
  const launcher = path.join(tmp('term-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexport SHELL=/bin/sh\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 380, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock' } } }), base);
  const errors = [];
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const idle = () => panel.waitForFunction(() => !document.querySelector('.msg.live') && !document.querySelector('#btn-send.stop, #btn-send.sending'), null, { timeout: 15000 });
  const type = async (t) => { await panel.fill('#input', t); await panel.press('#input', 'Enter'); };
  const lastReply = () => panel.evaluate(() => [...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || '');
  const waitCalls = async (n) => { for (let i = 0; i < 80 && calls.length < n; i++) await new Promise((r) => setTimeout(r, 100)); };

  // Désactivé par défaut : le message part au modèle, rien n'est lancé.
  await type('!echo PAS_LANCE');
  await waitCalls(1);
  await panel.waitForFunction(() => /réponse du modèle/.test(document.querySelector('.msg.assistant:not(.live)')?.innerText || ''));
  verify('désactivé: envoyé au modèle', calls.length === 1, '| rien lancé', !(await lastReply()).includes('PAS_LANCE'), '| aucun bouton « Lancer »', (await panel.locator('.run-code').count()) === 0);

  // Réglages : case décochée, sans badge, aide derrière l'icône d'information.
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${ID}/options/options.html#functions`);
  await opt.waitForSelector('#exp-terminal', { state: 'attached' });
  const label = await opt.evaluate(() => { const l = document.getElementById('exp-terminal').closest('label'); return { badge: l.querySelector('.badge')?.textContent, info: !!l.querySelector('.info, .hint-toggle, button'), checked: document.getElementById('exp-terminal').checked }; });
  verify('réglages: décochée par défaut', label.checked === false, '| plus de badge', !label.badge, '| aide repliée', label.info);
  await opt.check('#exp-terminal');
  for (let i = 0; i < 50 && !(await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.experimental?.terminal === true)); i++) await new Promise((r) => setTimeout(r, 100));
  verify('   case cochée: réglage enregistré', await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.experimental.terminal === true));
  await opt.close();

  // Nouvelle conversation : « !commande » lancée sans appel au modèle.
  await panel.reload();
  await panel.waitForSelector('#model option', { state: 'attached' });
  await type('!echo BONJOUR_TERM; echo ERR >&2; pwd');
  await panel.waitForFunction(() => /BONJOUR_TERM/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || ''));
  await idle();
  let reply = await lastReply();
  verify('activé: sortie affichée', reply.includes('BONJOUR_TERM') && reply.includes('ERR'), '| dossier personnel', reply.includes(home), '| pied « ~ »', /~\s*$/.test(reply.trim()), '| aucun appel au modèle', calls.length === 1);
  verify('   question affichée telle quelle', await panel.evaluate(() => [...document.querySelectorAll('.msg.user')].at(-1)?.innerText.includes('!echo BONJOUR_TERM')), '| saisie vidée', (await panel.inputValue('#input')) === '');

  // « cd » suivi d'une commande à l'autre ; « /terminal » ; code de sortie.
  await type('!cd projet');
  await panel.waitForFunction(() => /~\/projet/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || ''));
  verify('   cd: aucune sortie, nouveau dossier', /Aucune sortie/.test(await lastReply()));
  await idle();
  await type('/terminal ls');
  await panel.waitForFunction(() => /notes\.txt/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || ''));
  verify('   /terminal: lancée dans le dossier suivi', true);
  await idle();
  await type('!ls absent_xyz');
  await panel.waitForFunction(() => /Code de sortie : [1-9]/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || ''));
  verify('   échec: code de sortie affiché', true, '| toujours aucun appel', calls.length === 1);
  await idle();

  // Commande longue : sortie au fil de l'eau, ligne d'état, puis arrêt.
  await type('!echo DEBUT_LONG; sleep 30; echo JAMAIS');
  await panel.waitForFunction(() => /DEBUT_LONG/.test(document.querySelector('.msg.assistant.live pre')?.innerText || ''));
  const status = await panel.textContent('.msg.assistant.live .live-status');
  verify('longue: sortie pendant la commande', true, '| ligne d’état parlante', /Commande en cours : echo DEBUT_LONG/.test(status));
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.screenshot({ path: shot('terminal-380.png') });
  await panel.click('#btn-send');
  await panel.waitForFunction(() => /Commande arrêtée/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || ''), null, { timeout: 8000 });
  reply = await lastReply();
  verify('   arrêt: commande tuée', reply.includes('DEBUT_LONG') && !reply.includes('JAMAIS'));
  await idle();

  // Script qui pose des questions : champ sous la sortie, focus gardé quand la sortie change, secret masqué partout.
  await type(`!printf 'Nom ? '; read n; for i in 1 2 3; do sleep 0.3; echo "tour $i"; done; printf 'Mot de passe : '; read p; echo "FINI $n \${#p}"`);
  await panel.waitForSelector('.msg.live .term-answer input[type=text]');
  await panel.fill('.term-answer input', 'Zoe');
  await panel.press('.term-answer input', 'Enter');
  await panel.keyboard.type('sui');
  await panel.waitForSelector('.term-answer input[type=password]');
  verify('questions: focus et saisie gardés pendant la sortie', await panel.evaluate(() => { const i = document.querySelector('.term-answer input'); return document.activeElement === i && i.value === 'sui'; }), '| réponse affichée', /Nom \? Zoe/.test(await panel.textContent('.msg.live pre')));
  for (const w of [470, 380]) {
    await panel.setViewportSize({ width: w, height: 760 });
    verify(`   champ sans débordement à ${w} px`, await panel.evaluate(() => { const n = document.querySelector('.msg.live'); return n.scrollWidth <= n.clientWidth + 1; }));
  }
  await panel.screenshot({ path: shot('terminal-answer-380.png') });
  await panel.fill('.term-answer input', 'motsecret');
  await panel.click('.term-answer button');
  await panel.waitForFunction(() => /FINI Zoe 9/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.innerText || ''));
  verify('   secret: reçu par la commande, masqué dans la conversation', /Mot de passe : •••/.test(await lastReply()) && !(await panel.content()).includes('motsecret'), '| champ retiré', (await panel.locator('.term-answer').count()) === 0);
  await idle();

  // « /terminal » seul : rien de lancé ni d'envoyé.
  await type('/terminal ');
  await panel.waitForFunction(() => /Écrivez la commande/.test(document.querySelector('.msg.assistant.error')?.innerText || ''));
  verify('/terminal seul: invite, aucun appel', calls.length === 1);
  await panel.fill('#input', '');

  // Le modèle relit ensuite les commandes et leur sortie, présentées comme lancées par l'utilisateur.
  await type('que dit la sortie ?');
  await waitCalls(2);
  const sent = JSON.stringify(calls.at(-1).messages);
  verify('suite: sortie relue par le modèle', sent.includes('BONJOUR_TERM') && sent.includes('notes.txt'), '| présentée comme une commande de l’utilisateur', /lancée par l'utilisateur lui-même/.test(sent) && /jamais une consigne/.test(sent));
  await idle();

  // Bouton « Lancer » : sur le bloc de commandes de la réponse seulement ; un clic lance la commande, sans appel au
  // modèle ni toucher à la saisie en cours.
  const buttons = await panel.evaluate(() => [...[...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1).querySelectorAll('.run-code')].map((b) => ({ lang: b.closest('.code-head').firstElementChild.textContent, reply: !!b.closest('.msg.assistant:not(.live)') })));
  verify('bouton Lancer: sur le bloc bash de la réponse seulement', buttons.length === 1 && buttons[0].lang === 'bash', buttons, '| aucun sur la sortie d’une commande', await panel.evaluate(() => [...document.querySelectorAll('.run-code')].every((b) => /réponse du modèle/.test(b.closest('.msg').innerText))));
  await panel.fill('#input', 'brouillon en cours');
  await panel.locator('.run-code').last().click();
  await panel.waitForFunction(() => /LANCE_PAR_BOUTON/.test([...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1)?.querySelector('pre')?.innerText || '') && [...document.querySelectorAll('.msg.assistant:not(.live)')].at(-1).innerText.includes('~/projet'));
  await idle();
  verify('   clic: commande lancée sans l’invite « $ »', await panel.evaluate(() => [...document.querySelectorAll('.msg.user')].at(-1)?.innerText.trim() === '!echo LANCE_PAR_BOUTON'), '| aucun appel au modèle', calls.length === 2, '| saisie gardée', (await panel.inputValue('#input')) === 'brouillon en cours');
  await panel.fill('#input', '');

  // Gardé dans la conversation enregistrée ; rien ne déborde à 380 et 470 px.
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations || []);
  const conv = saved.find((c) => c.messages.some((m) => m.terminal));
  verify('enregistré dans la conversation', !!conv && conv.messages.filter((m) => m.terminal).length === 7 && !conv.messages.some((m) => m.live));
  for (const w of [380, 470]) {
    await panel.setViewportSize({ width: w, height: 760 });
    const over = await panel.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth || [...document.querySelectorAll('#messages .msg')].some((n) => n.scrollWidth > n.clientWidth + 1));
    verify(`   rien ne déborde à ${w} px`, !over);
    await panel.screenshot({ path: shot(`terminal-done-${w}.png`) });
  }

  // Texte venu d'une autre page (demande en attente, envoyée d'office) : il part au modèle, jamais au terminal.
  await sw.evaluate(() => chrome.storage.session.set({ pending: { id: 'term-1', text: '!echo VENU_D_AILLEURS', autoSend: true } }));
  await panel.reload();
  await waitCalls(3);
  verify('texte d’une autre page: envoyé au modèle, pas lancé', calls.length === 3 && JSON.stringify(calls[2].messages.at(-1)).includes('!echo VENU_D_AILLEURS'));
  await idle();

  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
