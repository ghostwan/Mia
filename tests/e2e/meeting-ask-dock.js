// Mia pendant une réunion, enregistreur intégré à la conversation (« Tout en conversation ») : question à voix haute et
// recherche proposée arrivent dans cette conversation, avec ce qui s'est dit, sans toucher au brouillon de la saisie.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, shot, waitFor } = require('../lib');

const requests = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const asked = JSON.parse(body); requests.push(asked);
    if (JSON.stringify(asked.messages[0]).includes('Tu écoutes une réunion')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify([{ label: 'Quota de géofencing Android', question: 'Combien de géorepères par app sous Android ?' }, { label: 'Date de la démo', question: 'Quand a lieu la démo ?' }]) } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'La démo est **jeudi** à 14 h.\n\n- Salle Ada\n- [Ordre du jour](https://ex.com/odj)' } }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
const check = (label, ok) => { console.log(label, ok); if (ok !== true) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = tmp('meeting-ask-dock');
  const launcher = path.join(tmp('launcher'), 'host-ask-dock.sh');
  const texts = ['Bonjour à tous, on commence.', 'Mia, quelle est la date de la démo ?', 'Jean-Michel, rappelle-moi de relancer Paul.', `On continue le tour de table. ${'Personne ne sait combien de géorepères Android autorise. '.repeat(9)}`];
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_TEXTS='${texts.join('|')}'\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 900, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, experimental: { meetingAsk: true, convFirst: true, dashboard: true }, meetingAsk: { mode: 'chat' }, todoTriggers: 'Mia, Jean-Michel' } }), base);
    const errors = [];
    // Dans la conversation d'une réunion (« Tout en conversation ») : question et recherche y arrivent.
    await sw.evaluate(() => chrome.storage.local.set({ conversations: [{ id: 'reu', mode: 'global', title: 'Point projet', createdAt: Date.now(), updatedAt: Date.now(), messages: [{ role: 'user', text: 'Prépare' }, { role: 'assistant', text: 'Prêt.' }],
      contexts: [{ kind: 'event', ref: 'e1', title: 'Point projet', start: Date.now(), end: Date.now() + 1800000, people: ['Camille Martin'], free: true, at: Date.now() }] }] }));
    const n = requests.length;
    const chat = await ctx.newPage(); chat.on('pageerror', (e) => errors.push(`chat: ${e.message}`)); await chat.setViewportSize({ width: 470, height: 860 });
    await chat.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?conv=reu`);
    const f = await (await chat.waitForSelector('#dock iframe')).contentFrame();
    await f.waitForFunction(() => document.querySelector('.chips .chip'));
    // Synthèse vocale simulée, posée dans le bloc lui-même : ce qui serait lu à voix haute.
    await f.evaluate(() => {
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speaking: false, getVoices: () => [{ name: 'Thomas', lang: 'fr-FR', localService: true }], cancel() {}, addEventListener() {}, speak(u) { window.spoken.push(u.text); setTimeout(() => u.onend?.(), 50); } } });
    });
    check('bloc : options de Mia visibles sans ouvrir « Options »', await f.isVisible('#opt-ask') && await f.isVisible('#opt-leads') && await f.isHidden('#opt-tab'));
    await chat.waitForTimeout(200); await chat.screenshot({ path: shot('meeting-ask-bloc-avant.png') });
    // En différé, la raison du grisé se lit sans ouvrir « Options », même dans le panneau étroit.
    const deferred = (on) => f.evaluate((v) => { const b = document.getElementById('opt-deferred'); if (b.checked !== v) b.click(); }, on);
    await deferred(true); await f.waitForSelector('#mia-opts-why:not([hidden])');
    for (const w of [380, 470]) { await chat.setViewportSize({ width: w, height: 860 }); check(`bloc ${w} px : raison du grisé visible, rien ne déborde`, await f.isVisible('#mia-opts-why') && !(await f.evaluate(() => document.documentElement.scrollWidth > innerWidth))); await chat.screenshot({ path: shot(`meeting-ask-bloc-differe-${w}.png`) }); }
    await deferred(false); await f.waitForFunction(() => !document.getElementById('opt-ask').disabled);
    await f.check('#opt-ask'); await f.check('#opt-leads');
    await chat.fill('#input', 'brouillon en cours');
    await f.click('#rec-start'); await f.waitForSelector('#rec-live:not([hidden])');
    await chat.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2, null, { timeout: 60000 });
    const saidIt = requests.slice(n).find((r) => JSON.stringify(r.messages.at(-1)).includes('quelle est la date de la démo'));
    check('bloc : question à voix haute dans la conversation, avec ce qui s’est dit', JSON.stringify(saidIt?.messages.at(-1) || '').includes('Bonjour à tous') && (await chat.inputValue('#input')) === 'brouillon en cours');
    check('bloc : la bulle montre la question, pas la consigne', (await chat.locator('.msg.user').last().textContent()).includes('quelle est la date de la démo') && !(await chat.locator('.msg.user').last().textContent()).includes('lue à voix haute'));
    check('bloc : « Dans le chat seulement » réglé avant la réunion, rien n’est lu', (await f.textContent('#rec-ask-mode')) === 'Réponse dans le chat' && (await f.evaluate(() => window.spoken.length)) === 0 && !JSON.stringify(saidIt?.messages.at(-1) || '').includes('lue à voix haute'));
    await f.waitForSelector('.lead', { timeout: 60000 });
    for (const w of [380, 470]) { await chat.setViewportSize({ width: w, height: 860 }); await chat.waitForTimeout(200); check(`bloc ${w} px : rien ne déborde`, !(await f.evaluate(() => document.documentElement.scrollWidth > innerWidth))); await chat.screenshot({ path: shot(`meeting-ask-bloc-${w}.png`) }); }
    await f.click('.lead .go');
    await chat.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 3);
    const convs = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.map((c) => c.title));
    check('bloc : une seule conversation pour la réunion', convs.length === 1 || convs);
    await f.click('#rec-stop');
    check('erreurs de page', errors.length === 0 || errors);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
