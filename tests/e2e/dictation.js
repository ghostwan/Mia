// Dictée dans le chat : le micro est transcrit par le moteur local (hôte natif factice) et le texte
// s'insère dans la saisie, sans être envoyé.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const http = require('http');
const { EXT, ID, FIX, tmp, shot, verify } = require('../lib');

(async () => {
  const profile = tmp('dictation');
  const launcher = path.join(tmp('launcher'), 'host.sh');
  const launches = path.join(tmp('launches'), 'count');
  fs.writeFileSync(launcher, `#!/bin/sh\necho x >> "${launches}"\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const launchCount = () => { try { return fs.readFileSync(launches, 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 380, height: 700 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  // Modèle factice : garde les requêtes reçues, répond « ok ».
  const bodies = [];
  const model = http.createServer((q, res) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { if (b) bodies.push(JSON.parse(b)); res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); }); });
  await new Promise((done) => { model.listen(0, '127.0.0.1', done); });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((port) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${port}/v1` }, model: { custom: 'm' } } }), model.address().port);
  const errors = [];
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await page.waitForSelector('#btn-dictate');
  verify('1. bouton micro visible par défaut', await page.isVisible('#btn-dictate'));
  await page.fill('#input', 'Note :');
  // Survol du micro : le moteur se prépare avant le clic.
  await page.hover('#btn-dictate');
  for (let i = 0; i < 30 && !launchCount(); i++) await page.waitForTimeout(100);
  verify('1b. survol : moteur lancé à l\'avance', launchCount() === 1);
  await page.click('#btn-dictate');
  await page.waitForSelector('#btn-dictate.on');
  verify('2. à l\'écoute', (await page.getAttribute('#input', 'placeholder')).includes('écoute'));
  await page.waitForFunction(() => new Set([...document.querySelectorAll('#dictate-wave i')].map((b) => b.style.height)).size > 2, null, { timeout: 15000 }).catch(() => {});
  const heights = await page.$$eval('#dictate-wave i', (b) => b.map((x) => parseInt(x.style.height) || 3));
  verify('2b. vaguelette : visible et animée par le son', await page.isVisible('#dictate-wave'), new Set(heights).size > 2, `(${heights.join(' ')})`);
  verify('2c. barre d\'outils sans débordement', await page.$eval('.toolbar', (t) => t.scrollWidth <= t.clientWidth + 1));
  await page.waitForFunction(() => /Parole/.test(document.getElementById('input').value), null, { timeout: 30000 });
  verify('3. texte inséré pendant la dictée', /^Note : Parole \d+\./.test(await page.inputValue('#input')));
  // À la pause suivante, la phrase entière est retranscrite : le nouveau texte remplace le précédent, sans s'y ajouter.
  await page.waitForFunction(() => /^Note : Parole ([2-9]|\d\d)\./.test(document.getElementById('input').value), null, { timeout: 30000 }).catch(() => {});
  verify('3b. passage remplacé, pas répété', /^Note : Parole ([2-9]|\d\d)\./.test(await page.inputValue('#input')), await page.inputValue('#input'));
  await page.screenshot({ path: shot('dictation-380.png') });
  await page.setViewportSize({ width: 470, height: 700 }); await page.screenshot({ path: shot('dictation-470.png') });
  await page.click('#btn-dictate');
  await page.waitForSelector('#btn-dictate:not(.on):not(.busy)', { timeout: 30000 });
  // Deuxième dictée : même moteur, pas de nouveau chargement.
  await page.click('#btn-dictate'); await page.waitForSelector('#btn-dictate.on');
  await page.waitForTimeout(500);
  await page.click('#btn-dictate'); await page.waitForSelector('#btn-dictate:not(.on):not(.busy)', { timeout: 30000 });
  verify('5. deuxième dictée : moteur réutilisé', launchCount() === 1);
  verify('4b. vaguelette masquée à l\'arrêt', await page.isHidden('#dictate-wave'));
  verify('4. arrêtée, rien envoyé', !(await page.locator('.msg.user').count()), '| texte dicté gardé dans la saisie', /^Note : Parole \d+\./.test(await page.inputValue('#input')));
  // Combinaison propre à la dictée : l'enregistreur a laissé l'anglais par défaut, la dictée reste en français.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    const combos = [{ id: 'nemo-canary-1b-v2|en', name: 'Anglais', model: 'nemo-canary-1b-v2', language: 'en' }, { id: 'nemo-canary-1b-v2|fr', name: 'Français', model: 'nemo-canary-1b-v2', language: 'fr' }];
    await chrome.storage.local.set({ settings: { ...settings, transcription: { engine: 'local', combos, comboId: combos[0].id, model: combos[0].model, language: 'en', dictationComboId: combos[1].id } } });
  });
  await page.fill('#input', '');
  await page.click('#btn-dictate'); await page.waitForSelector('#btn-dictate.on');
  await page.waitForFunction(() => /Parole/.test(document.getElementById('input').value), null, { timeout: 30000 });
  verify('6. dictée avec sa propre combinaison (français), pas celle par défaut (anglais)', /^\(fr\) Parole/.test(await page.inputValue('#input')), await page.inputValue('#input'));
  await page.click('#btn-dictate'); await page.waitForSelector('#btn-dictate:not(.on):not(.busy)', { timeout: 30000 });
  // Le modèle sait que le message a été dicté ; pas un message tapé.
  const lastAsked = () => JSON.stringify(bodies.at(-1)?.messages.filter((m) => m.role === 'user').at(-1)?.content || '');
  await page.press('#input', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('.msg.user').length === 1 && !document.getElementById('input').value);
  for (let i = 0; i < 50 && !/Parole/.test(lastAsked()); i++) await page.waitForTimeout(100);
  verify('7. message dicté : le modèle est prévenu', /Parole/.test(lastAsked()), /Message dicté/.test(lastAsked()), lastAsked());
  verify('7b. mention absente du chat', !/Message dicté/.test(await page.textContent('#messages')));
  await page.fill('#input', 'question tapée'); await page.press('#input', 'Enter');
  for (let i = 0; i < 80 && !/question tapée/.test(lastAsked()); i++) await page.waitForTimeout(100);
  verify('7c. message tapé : pas de mention', /question tapée/.test(lastAsked()), !/Message dicté/.test(lastAsked()), lastAsked());
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); process.exit(0);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
