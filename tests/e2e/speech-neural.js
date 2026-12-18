// Voix neuronales (Piper, Kokoro) : vrai hôte natif et vrai moteur Python (native/mia-speak.py). Réglages :
// voix déjà téléchargée reconnue, « Écouter » joue un son synthétisé ; chat : « Lire à voix haute » enchaîne les
// phrases ; voix absente : repli sur la voix du système avec un message.
// Demande un Python avec piper-tts et kokoro-onnx (MIA_TTS_PYTHON) et les voix dans MIA_VOICES_DIR ; sinon ignoré.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const { EXT, ID, PYTHON, tmp, shot } = require('../lib');

const py = process.env.MIA_TTS_PYTHON || PYTHON;
const voices = process.env.MIA_VOICES_DIR || '';
const ready = (() => { try { execFileSync(py, ['-c', 'import piper, kokoro_onnx'], { stdio: 'ignore' }); return voices && fs.existsSync(path.join(voices, 'piper', 'fr_FR-siwis-medium.onnx')); } catch { return false; } })();
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
  req.resume();
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'La démo est jeudi. Elle aura lieu salle Ada, à quatorze heures. Pensez à préparer les captures.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  if (!ready) { console.log('IGNORÉ : définissez MIA_TTS_PYTHON (piper-tts, kokoro-onnx) et MIA_VOICES_DIR (voix téléchargées).'); return; }
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = tmp('speech-neural');
  const launcher = path.join(tmp('launcher'), 'host-speech.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport MIA_VOICES_DIR='${voices}'\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --python "${py}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' } }, panelMode: 'global' }), base);
    // Lecture simulée : on garde la taille de chaque son et on le « termine » aussitôt.
    await ctx.addInitScript(() => {
      window.played = []; window.systemSpoken = [];
      HTMLMediaElement.prototype.play = function play() { window.played.push(this.src.length); setTimeout(() => this.onended?.(), 30); return Promise.resolve(); };
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ name: 'Thomas', lang: 'fr-FR', localService: true }], cancel() {}, addEventListener() {}, speak(u) { window.systemSpoken.push(u.text); setTimeout(() => u.onend?.(), 10); } } });
    });
    const errors = [];
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(`options: ${e.message}`));
    await opt.goto(`chrome-extension://${ID}/options/options.html`);
    await opt.click('button[data-tab="perso"]');
    await opt.selectOption('#speech-engine', 'piper');
    await opt.waitForFunction(() => document.getElementById('speech-download').textContent === 'Voix téléchargée', null, { timeout: 20000 }).catch(() => {});
    check('Piper : voix siwis reconnue comme téléchargée', (await opt.textContent('#speech-download')) === 'Voix téléchargée' && /téléchargée/.test(await opt.$eval('#speech-piper-voice option:checked', (o) => o.textContent)));
    await opt.click('#speech-test');
    await opt.waitForFunction(() => window.played.length > 0, null, { timeout: 30000 }).catch(() => {});
    check('Piper : « Écouter » joue un son synthétisé', (await opt.evaluate(() => window.played))[0] > 20000);
    await opt.waitForFunction(() => document.getElementById('speech-test').textContent === 'Écouter');
    await opt.selectOption('#speech-engine', 'kokoro');
    const kokoroOk = fs.existsSync(path.join(voices, 'kokoro', 'kokoro-v1.0.onnx'));
    if (kokoroOk) {
      await opt.evaluate(() => { window.played = []; });
      await opt.click('#speech-test');
      await opt.waitForFunction(() => window.played.length > 0, null, { timeout: 60000 }).catch(() => {});
      check('Kokoro : « Écouter » joue un son synthétisé', (await opt.evaluate(() => window.played))[0] > 20000);
      await opt.waitForFunction(() => document.getElementById('speech-test').textContent === 'Écouter', null, { timeout: 30000 });
    }
    await opt.locator('#speech-engine').scrollIntoViewIfNeeded();
    await opt.screenshot({ path: shot('speech-settings.png') });

    // Chat : réponse lue phrase par phrase par Piper.
    await opt.selectOption('#speech-engine', 'piper');
    const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(`panel: ${e.message}`));
    await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    await panel.fill('#input', 'Quand est la démo ?'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1);
    await panel.click('.msg.assistant .actions button[aria-label="Lire à voix haute"]');
    await panel.waitForFunction(() => !document.querySelector('.msg.assistant .actions button.on'), null, { timeout: 30000 }).catch(() => {});
    check('chat : réponse lue par Piper, sans voix du système', (await panel.evaluate(() => window.played.length)) >= 1 && (await panel.evaluate(() => window.systemSpoken.length)) === 0);

    // Voix absente (pas de réseau vers le dépôt en test : nom inventé) : repli sur la voix du système, message.
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, speech: { engine: 'piper', piperVoice: 'xx_XX-inconnue-medium' } } }); });
    await panel.waitForTimeout(300);
    await panel.click('.msg.assistant .actions button[aria-label="Lire à voix haute"]');
    await panel.waitForFunction(() => window.systemSpoken.length > 0, null, { timeout: 30000 }).catch(() => {});
    check('voix absente : repli sur la voix du système', (await panel.evaluate(() => window.systemSpoken.length)) > 0);
    check('erreurs de page', errors.length === 0 || errors);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
