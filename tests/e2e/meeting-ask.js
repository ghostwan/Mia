// Questions à Mia pendant une réunion (expérimental) : « Mia, … » dans la transcription en direct part au chat
// (panneau) avec les dernières minutes ; la réponse revient à l'enregistreur et son début est lu par une voix
// locale (simulée) ; « Jean-Michel, rappelle-moi… » reste une tâche (accusé de réception, aucun appel au modèle).
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, shot, waitFor } = require('../lib');

const requests = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'La démo est **jeudi** à 14 h.\n\n- Salle Ada\n- [Ordre du jour](https://ex.com/odj)' } }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = tmp('meeting-ask');
  const launcher = path.join(tmp('launcher'), 'host-ask.sh');
  const texts = ['Bonjour à tous, on commence.', 'Mia, quelle est la date de la démo ?', 'Jean-Michel, rappelle-moi de relancer Paul.', 'On continue le tour de table.'];
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_TEXTS='${texts.join('|')}'\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 900, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, experimental: { meetingAsk: true }, meetingAsk: { mode: 'voice' }, todoTriggers: 'Mia, Jean-Michel' } }), base);
    // Synthèse vocale simulée : une voix française locale, et une voix en ligne qui ne doit jamais servir.
    await ctx.addInitScript(() => {
      if (!location.pathname.endsWith('recorder.html')) return;
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      const voices = [{ name: 'Google français', lang: 'fr-FR', localService: false }, { name: 'Thomas', lang: 'fr-FR', localService: true }];
      Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, getVoices: () => voices, cancel() {}, addEventListener() {}, speak(u) { window.spoken.push(`${u.voice?.name}: ${u.text}`); setTimeout(() => u.onend?.(), 50); } } });
    });
    const errors = [];
    const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(`rec: ${e.message}`));
    await rec.goto(`chrome-extension://${ID}/record/recorder.html?title=Daily`);
    // Option cochée au lancement de l'enregistrement (réglage de Mia experimental.meetingAsk) ; grisée en différé.
    await rec.waitForFunction(() => document.getElementById('opt-ask').checked);
    await rec.click('#opt-ask');
    const off = await waitFor(rec, async () => (await chrome.storage.local.get('settings')).settings.experimental?.meetingAsk === false).then(() => true, () => false);
    await rec.click('#opt-deferred');
    const greyed = await rec.waitForFunction(() => document.getElementById('opt-ask').disabled).then(() => true, () => false);
    await rec.click('#opt-deferred'); await rec.click('#opt-ask');
    const on = await waitFor(rec, async () => (await chrome.storage.local.get('settings')).settings.experimental?.meetingAsk === true).then(() => true, () => false);
    check('option à l\'enregistreur (décochée, grisée en différé, recochée)', off && greyed && on);
    await rec.screenshot({ path: shot('meeting-ask-option.png') });
    const wid = await rec.evaluate(async () => (await chrome.windows.getCurrent()).id);
    const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(`panel: ${e.message}`));
    await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    await rec.bringToFront();
    await rec.click('#rec-start'); await rec.waitForSelector('#rec-live:not([hidden])');
    check('bascule affichée (voix par défaut)', await rec.isVisible('#rec-ask') && (await rec.textContent('#rec-ask-mode')) === 'Réponse à voix haute');

    await rec.waitForFunction(() => window.spoken.some((s) => s.includes('jeudi')), null, { timeout: 60000 }).catch(() => {});
    const spoken = await rec.evaluate(() => window.spoken);
    console.log('   lu :', JSON.stringify(spoken));
    check('réponse lue par la voix locale, premier paragraphe sans Markdown', spoken.includes('Thomas: La démo est jeudi à 14 h.'));
    const asked = requests.find((r) => JSON.stringify(r.messages).includes('quelle est la date de la démo'));
    const sent = asked ? JSON.stringify(asked.messages) : '';
    check('question envoyée au chat avec la transcription récente', !!asked && sent.includes('Bonjour à tous, on commence.') && /lue à voix haute/.test(sent));
    await rec.waitForFunction(() => window.spoken.some((s) => s.includes('noté')), null, { timeout: 60000 }).catch(() => {});
    check('tâche dictée : accusé de réception, pas de question au modèle', (await rec.evaluate(() => window.spoken)).some((s) => s.endsWith('C’est noté.')) && !requests.some((r) => JSON.stringify(r.messages).includes('relancer Paul')));
    check('jamais de voix en ligne', !(await rec.evaluate(() => window.spoken)).some((s) => s.startsWith('Google')));
    const conv = (await sw.evaluate(() => chrome.storage.local.get('conversations'))).conversations?.find((c) => /^Questions — Daily/.test(c.title || ''));
    check('conversation de la réunion dans le chat', !!conv && conv.messages.some((m) => m.role === 'assistant' && m.text.includes('jeudi')));

    // Bascule « dans le chat » : plus rien n'est lu.
    await rec.click('#rec-ask-mode');
    check('bascule : réponse dans le chat', (await rec.textContent('#rec-ask-mode')) === 'Réponse dans le chat');
    await rec.click('#rec-stop');
    check('erreurs de page', errors.length === 0 || errors);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
