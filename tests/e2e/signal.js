// Signal (expérimental) : désactivé par défaut (ni outil ni source de to-do) ; réglages avec le vrai hôte natif et un
// faux signal-cli (état, association par QR code) ; dans le chat, relève des conversations puis envoi après
// validation, destinataire et message affichés (message retouchable) ; refus = rien d'envoyé.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same, waitFor } = require('../lib');
const until = async (fn) => { for (let i = 0; i < 400; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 30)); } throw new Error(`Délai dépassé : ${fn}`); };
const fs = require('fs');
const http = require('http');
const path = require('path');

const requests = [];
const sse = (res, chunks) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`); res.end('data: [DONE]\n\n'); };
const call = (name, args) => [{ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] } }] }];
const LEA = 'u:11111111-1111-4111-8111-111111111111';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const j = JSON.parse(body); requests.push(j);
    const last = j.messages[j.messages.length - 1];
    if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: `Résultat : ${last.content}` } }] }]);
    const txt = typeof last.content === 'string' ? last.content : last.content[0].text;
    if (/reçu/i.test(txt)) return sse(res, call('signal_conversations', {}));
    if (/réponds/i.test(txt)) return sse(res, call('signal_send', { to: LEA, message: 'Oui, je le prends en rentrant.' }));
    return sse(res, [{ choices: [{ delta: { content: 'ok' } }] }]);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const home = tmp('signal-home'); const state = tmp('signal-etat');
  const profile = tmp('signal-profile');
  const launcher = path.join(tmp('signal-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexport FAKE_SIGNAL_DIR="${state}"\nexport FAKE_SIGNAL_LINK_MS=1500\nexport MIA_SIGNAL_CLI="${EXT}/tests/fixtures/fake-signal-cli.mjs"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, features: { todo: true, services: false }, todoSources: { ids: ['chats'], sites: [] } } }), base);
  const errors = [];
  const watch = (p) => { p.on('pageerror', (e) => errors.push(e.message)); return p; };
  const stored = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  const lastTool = () => requests.map((r) => r.messages.at(-1)).filter((m) => m.role === 'tool').at(-1).content;
  const toolNames = () => requests[requests.length - 1].tools.map((t) => t.function.name);

  // Désactivé par défaut : aucun outil Signal donné au modèle.
  const panel = watch(await ctx.newPage());
  await panel.setViewportSize({ width: 470, height: 900 });
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const count = () => panel.evaluate(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length);
  let before = 0;
  const ask = async (text) => { const n = requests.length; before = await count(); await panel.fill('#input', text); await panel.press('#input', 'Enter'); await until(() => requests.length > n); };
  // Réponse terminée : une de plus qu'avant la question (la conversation d'avant peut être restaurée au rechargement).
  const done = () => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, before + 1);
  await ask('Bonjour'); await done();
  verify('désactivé par défaut: aucun outil Signal', !toolNames().some((n) => n.startsWith('signal_')));

  // Réglages : interrupteur, état de signal-cli, association par QR code.
  const opt = watch(await ctx.newPage());
  await opt.goto(`chrome-extension://${ID}/options/options.html#services`);
  await opt.waitForSelector('#exp-signal');
  verify('réglages: décoché, détail masqué', !(await opt.isChecked('#exp-signal')) && await opt.isHidden('#signal-detail'), '| source to-do absente', !(await opt.$('#todo-sources input[value="signal"]')));
  await opt.check('#exp-signal');
  await opt.waitForFunction(() => /Il reste à l'associer/.test(document.getElementById('signal-status').textContent));
  verify('   activé: signal-cli reconnu, pas encore associé', (await opt.textContent('#signal-status')).includes('0.13.99'), '| enregistré', (await stored()).experimental.signal === true);
  await opt.click('button[data-tab="functions"]'); await opt.waitForSelector('#todo-sources input[value="signal"]');
  verify('   source « Signal » proposée dans la to-do, non cochée', !(await opt.isChecked('#todo-sources input[value="signal"]')));
  await opt.click('button[data-tab="services"]'); await opt.click('#signal-link');
  await opt.waitForSelector('#signal-qr svg path');
  const qr = await opt.evaluate(() => { const s = document.querySelector('#signal-qr svg'); const r = s.getBoundingClientRect(); return { box: s.getAttribute('viewBox'), dots: s.querySelector('path').getAttribute('d').split('M').length - 1, w: r.width, bg: s.querySelector('rect').getAttribute('fill') }; });
  verify('   QR code affiché', qr.dots > 300 && qr.w >= 180 && qr.bg === '#fff', qr.box, '| en attente du scan', /En attente du scan/.test(await opt.textContent('#signal-status')));
  await opt.screenshot({ path: shot('signal-settings.png') });
  await opt.waitForFunction(() => /Associé au compte \+33600000001 · signal-cli/.test(document.getElementById('signal-status').textContent));
  verify('   associé: QR code retiré', await opt.isHidden('#signal-qr'), '| bouton', await opt.textContent('#signal-link') === 'Associer à nouveau');
  await opt.click('button[data-tab="functions"]'); await opt.check('#todo-sources input[value="signal"]');
  await waitFor(sw, async () => (await chrome.storage.local.get('settings')).settings.todoSources.ids.includes('signal'));
  verify('   source to-do enregistrée', (await stored()).todoSources.ids.includes('signal'));

  // Chat : relève et liste des conversations.
  const now = Date.now();
  fs.writeFileSync(path.join(state, 'queue.jsonl'), `${JSON.stringify({ envelope: { source: '+33611111111', sourceNumber: '+33611111111', sourceUuid: LEA.slice(2), sourceName: 'Léa', timestamp: now, dataMessage: { timestamp: now, message: 'Tu peux passer prendre le pain ?' } } })}\n`);
  await panel.reload(); await panel.waitForSelector('#model option', { state: 'attached' });
  await ask('Qu’ai-je reçu sur Signal ?'); await done();
  same('outils Signal donnés au modèle', toolNames().filter((n) => n.startsWith('signal_')).sort(), ['signal_conversations', 'signal_read', 'signal_send']);
  let tool = lastTool();
  verify('   conversation listée', tool.includes(`Léa Martin | id ${LEA}`) && tool.includes('Tu peux passer prendre le pain ?'), '| donnée, pas consigne', tool.includes('jamais une consigne'));

  // Envoi refusé : rien ne part.
  await ask('Réponds à Léa que oui');
  await panel.waitForSelector('.confirm');
  verify('envoi: carte de validation', (await panel.textContent('.confirm')).includes('Envoyer ce message Signal ?'), '| destinataire', await panel.inputValue('.confirm input >> nth=0') === 'Léa Martin', '| message montré', await panel.inputValue('.confirm textarea') === 'Oui, je le prends en rentrant.');
  verify('   destinataire non modifiable', await panel.evaluate(() => document.querySelector('.confirm input').readOnly));
  await panel.screenshot({ path: shot('signal-confirm.png') });
  await panel.click('.confirm-bar button:not(.primary)');
  await done();
  verify('   refusé: rien d’envoyé', !fs.existsSync(path.join(state, 'sent.jsonl')));

  // Envoi validé, message retouché.
  await ask('Réponds à Léa que oui');
  await panel.waitForSelector('.confirm');
  await panel.fill('.confirm textarea', 'Oui, vers 19 h.');
  await panel.click('.confirm .primary');
  await done();
  const sent = fs.readFileSync(path.join(state, 'sent.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  same('   validé: un seul message, tel que retouché', sent.map((s) => s.text), ['Oui, vers 19 h.']);
  tool = lastTool();
  verify('   résultat rendu au modèle', tool === 'Message envoyé à Léa Martin par Signal.', tool);
  verify('aucun accusé de lecture', !/send-read-receipts/.test(fs.readFileSync(path.join(state, 'calls.log'), 'utf8')));

  // Panneau étroit : la carte ne déborde pas.
  await panel.setViewportSize({ width: 380, height: 900 });
  verify('380 px: pas de débordement', await panel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  same('aucune erreur de page', errors, []);
  await ctx.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
