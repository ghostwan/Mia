// Dictée du téléphone transcrite par la machine distante : installation demandée depuis le chat, son du micro envoyé par
// morceaux, texte qui revient par l'affichage, envoi en un appui, repli sur la reconnaissance du navigateur en cas de panne.
const { chromium, devices } = require('playwright');
const { EXT, FIX, tmp, shot, verify, same } = require('../lib');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

(async () => {
  const dir = tmp('remote-dictation'), home = tmp('home');
  // Moteur factice : rend la durée du son reçu ; « panne » s'il trouve le fichier du même nom.
  const worker = path.join(dir, 'moteur.mjs');
  fs.writeFileSync(worker, `import fs from 'node:fs'; import readline from 'node:readline';
if (fs.existsSync(${JSON.stringify(path.join(dir, 'panne'))})) { console.log(JSON.stringify({ fatal: 'Moteur en panne (test).' })); process.exit(1); }
fs.appendFileSync(${JSON.stringify(path.join(dir, 'lancements.txt'))}, 'x');
console.log(JSON.stringify({ ready: true, model: process.argv[2] }));
let n = 0;
readline.createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); const s = (Buffer.from(m.wav, 'base64').length - 44) / 32000; fs.appendFileSync(${JSON.stringify(path.join(dir, 'recu.txt'))}, process.argv[2] + ' ' + s.toFixed(1) + '\\n'); console.log(JSON.stringify({ id: m.id, text: 'Phrase numéro ' + (++n) + '.' })); });\n`);
  // Dossier « native » factice : son install.sh prend le temps d'afficher ses étapes, puis pose le moteur.
  const native = path.join(dir, 'native'); fs.mkdirSync(native);
  fs.writeFileSync(path.join(native, 'install.sh'), `echo "$@" > "${dir}/installe.txt"\necho "Installation de la transcription locale dans X"\n[ -f "${dir}/refus" ] && { echo "Python 3.10 à 3.13 est requis" >&2; exit 1; }\nsleep 2\necho "Téléchargement du modèle"\nsleep 4\nmkdir -p "${native}/.venv/bin" "${native}/.venv/lib/python3.12/site-packages/onnx_asr"\ntouch "${native}/.venv/bin/python"\n`);
  const launcher = path.join(dir, 'hote.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}" MIA_TRANSCRIBE_WORKER="${worker}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}" --python "${process.execPath}"\n`, { mode: 0o755 });
  const child = spawn(process.execPath, [path.join(EXT, 'native/remote/server.mjs'), '--port', '0', '--dir', dir, '--host', launcher], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MIA_REMOTE_ASR: native } });
  let out = '';
  const [, base, key] = await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`Le serveur ne démarre pas :\n${out}`)), 40000);
    const read = (d) => { out += d; const m = /Sur cette machine : (http:\/\/127\.0\.0\.1:\d+)\/\?k=(\S+)/.exec(out); if (m) { clearTimeout(t); ok(m); } };
    child.stdout.on('data', read); child.stderr.on('data', read);
  });
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  try {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
    const errors = [];
    // Reconnaissance vocale du navigateur, simulée.
    await ctx.addInitScript(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.heard = this; } stop() { this.onend(); } }; });
    const chat = await ctx.newPage(); chat.on('pageerror', (e) => errors.push(e.message));
    await chat.goto(`${base}/?k=${key}`);
    await chat.waitForSelector('#btn-dictate[data-speech]');
    // Réglages : le modèle des réunions (anglais imposé) ne doit pas servir à la dictée du téléphone.
    const store = await ctx.newPage(); await store.goto(`${base}/sidepanel/sidepanel.html?direct=1`);
    await store.waitForSelector('#model option', { state: 'attached' });
    await store.evaluate(() => chrome.storage.local.set({ settings: { provider: 'copilot-cli', transcription: { engine: 'local', combos: [{ id: 'nemo-canary-1b-v2|en', name: 'Anglais', model: 'nemo-canary-1b-v2', language: 'en' }], comboId: 'nemo-canary-1b-v2|en', model: 'nemo-canary-1b-v2', language: 'en', lexicon: { enabled: true, entries: [{ term: 'PHRASE', variants: ['phrase'] }] } } } }));
    await store.close();

    // --- Navigateur sans service vocal (Brave) : le moteur de la machine est proposé aussitôt.
    const brave = await ctx.newPage(); await brave.goto(`${base}/sidepanel/sidepanel.html`); await brave.waitForSelector('#btn-dictate[data-speech]');
    await brave.click('#btn-dictate'); await brave.waitForFunction(() => window.heard);
    await brave.evaluate(() => { window.heard.onerror({ error: 'network' }); window.heard.onend(); });
    await brave.waitForSelector('#mia-status:not([hidden]) button:has-text("Installer")');
    await brave.close();

    // --- Moteur absent : le navigateur écoute, puis Mia propose le moteur de la machine.
    await chat.click('#btn-dictate'); await chat.waitForFunction(() => window.heard);
    await chat.evaluate(() => window.heard.onresult({ results: [[{ transcript: 'bonjour' }]] }));
    await chat.click('#btn-dictate');
    await chat.waitForSelector('#mia-status:not([hidden]) button:has-text("Installer")');
    verify('1. moteur absent : navigateur, puis proposition', (await chat.inputValue('#input')) === 'bonjour', !fs.existsSync(path.join(dir, 'installe.txt')));
    await chat.screenshot({ path: shot('remote-dictation-offer.png') });
    verify('1b. proposition : rien ne déborde', await chat.$eval('#mia-status', (e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth), '| saisie visible', await chat.evaluate(() => document.getElementById('mia-status').getBoundingClientRect().bottom <= document.getElementById('input').getBoundingClientRect().top));
    fs.writeFileSync(path.join(dir, 'refus'), '');
    await chat.click('#mia-status button:has-text("Installer")');
    await chat.waitForSelector('#mia-status:has-text("Python 3.10 à 3.13 est requis")');
    verify('1c. échec : dit pourquoi, avec « Réessayer »', await chat.isVisible('#mia-status button:has-text("Réessayer")'));
    fs.rmSync(path.join(dir, 'refus'));
    await chat.click('#mia-status button:has-text("Réessayer")');
    await chat.waitForSelector('#mia-status:has-text("2 sur 2")', { timeout: 15000 });
    await chat.waitForSelector('#mia-status:has-text("Dictée précise prête")', { timeout: 20000 });
    same('1d. installée par install.sh', fs.readFileSync(path.join(dir, 'installe.txt'), 'utf8').trim(), '--transcription');

    // --- Le son part vers la machine, le texte revient et se précise.
    await chat.fill('#input', 'Note :');
    await chat.click('#btn-dictate');
    await chat.waitForSelector('#btn-dictate.on[data-mic]');
    await chat.waitForFunction(() => new Set([...document.querySelectorAll('#dictate-wave i')].map((b) => b.style.height)).size > 2);
    verify('2. à l\'écoute, vaguelette animée', await chat.isVisible('#dictate-wave'));
    await chat.waitForFunction(() => /^Note : PHRASE numéro ([2-9]|\d\d)\./.test(document.getElementById('input').value), null, { timeout: 40000 });
    verify('2b. texte transcrit par la machine, remplacé à la pause suivante, lexique appliqué', true);
    await chat.screenshot({ path: shot('remote-dictation-on.png') });
    // Envoyer pendant la dictée : la fin est transcrite avant l'envoi.
    await chat.click('#btn-send');
    await chat.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => /Note : PHRASE numéro/.test(m.textContent)) && !document.querySelector('#btn-dictate.on, #btn-dictate.busy') && !document.getElementById('input').value, null, { timeout: 30000 });
    verify('3. envoi pendant la dictée, micro coupé', await chat.evaluate(() => !document.getElementById('btn-dictate').dataset.mic));
    const heard = fs.readFileSync(path.join(dir, 'recu.txt'), 'utf8').trim().split('\n').map((l) => l.split(' '));
    verify('4. Parakeet, pas le modèle anglais des réunions', heard.every(([m]) => m === 'nemo-parakeet-tdt-0.6b-v3'), heard);
    verify('4b. chaque passage est retranscrit en entier', heard.some(([, s], i) => i && Number(s) > Number(heard[i - 1][1])), heard);

    // Retour sur le chat : le moteur gardé chargé est réutilisé ; machine relancée, il se prépare avant l'appui.
    same('4c. un seul chargement du moteur', fs.readFileSync(path.join(dir, 'lancements.txt'), 'utf8'), 'x');

    // --- Navigateur choisi dans les réglages : le moteur s'arrête et l'appui suivant écoute par le navigateur.
    const choose = async (v) => {
      const page = await ctx.newPage(); await page.goto(`${base}/sidepanel/sidepanel.html?direct=1`); await page.waitForSelector('#model option', { state: 'attached' });
      await page.evaluate(async (phone) => { const { settings } = await chrome.storage.local.get('settings'); settings.transcription.phoneDictation = phone; await chrome.storage.local.set({ settings }); }, v);
      await page.close();
    };
    const engines = () => { try { return execFileSync('pgrep', ['-f', worker], { encoding: 'utf8' }).trim().split('\n').length; } catch { return 0; } };
    verify('4d. moteur gardé chargé', engines() === 1);
    await choose('browser');
    await chat.waitForSelector('#btn-dictate[data-browser]', { timeout: 20000 });
    for (let i = 0; i < 50 && engines(); i++) await new Promise((r) => setTimeout(r, 100));
    same('4e. navigateur choisi : moteur arrêté', engines(), 0);
    await chat.evaluate(() => { window.heard = null; });
    await chat.click('#btn-dictate'); await chat.waitForFunction(() => window.heard);
    await chat.click('#btn-dictate'); await chat.waitForSelector('#btn-dictate:not(.on)');
    verify('4f. le navigateur écoute, sans relancer le moteur', engines() === 0);
    await choose('machine');
    await chat.waitForSelector('#btn-dictate:not([data-browser])', { timeout: 20000 });

    // --- Panne du moteur : le micro se coupe, l'erreur est dite, l'appui suivant repasse au navigateur.
    fs.writeFileSync(path.join(dir, 'panne'), '');
    // Autre lexique, autre modèle : le moteur gardé chargé n'est pas réutilisé.
    const again = await ctx.newPage(); await again.goto(`${base}/sidepanel/sidepanel.html?direct=1`); await again.waitForSelector('#model option', { state: 'attached' });
    await again.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.transcription.api = { baseUrl: '', apiKey: '', model: 'autre' }; await chrome.storage.local.set({ settings }); });
    await again.close();
    await chat.waitForFunction(() => !document.querySelector('.msg.assistant.live'), null, { timeout: 20000 });
    await chat.evaluate(() => { window.heard = null; });
    await chat.click('#btn-dictate');
    await chat.waitForSelector('#btn-dictate[data-mic-failed]:not(.on)', { timeout: 20000 });
    verify('5. panne dite dans le chat', /Moteur en panne/.test(await chat.textContent('body')));
    await chat.click('#btn-dictate');
    await chat.waitForFunction(() => window.heard);
    verify('5b. repli sur la reconnaissance du navigateur', true);
    same('aucune erreur de page', errors, []);
  } finally { await browser.close(); child.kill('SIGTERM'); }
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
