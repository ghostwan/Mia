// Mia Lite avec le vrai moteur (Parakeet + reconnaissance des voix) : deux voix, deux clics, puis attribution automatique.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, LITE, LITE_ID: ID, FIX, PYTHON, hasPython, tmp } = require('../lib');
(async () => {
  if (!hasPython()) { console.log(`IGNORÉ : moteur de transcription local absent (${PYTHON}). Lancez « sh native/install.sh ${ID} --transcription » ou définissez MIA_PYTHON.`); return; }
  const profile = tmp('lite-real'); const launcher = path.join(tmp('launcher'), 'host.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --python "${PYTHON}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${LITE}`, `--load-extension=${LITE}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'two.wav')}%noloop`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = []; const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/lite/recorder.html`); await page.waitForSelector('#meetings > *');
  await page.$eval('#people', (t, v) => { t.value = v; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); }, 'Camille\nPaul'); // zone cachée derrière les pastilles
  const clockAt = (t) => page.waitForFunction((t) => document.getElementById('rec-clock').textContent >= t, t, { timeout: 90000 });
  await page.click('#rec-start'); await page.waitForSelector('#rec-live:not([hidden])');
  await page.click('#rec-speakers button:has-text("Camille")');
  await clockAt('00:09'); await page.click('#rec-speakers button:has-text("Paul")');
  await clockAt('00:32'); // ensuite plus aucun clic : « Paul » reste affiché alors que Camille reprend la parole
  await page.waitForFunction(() => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= 4 && !document.querySelector('#rec-transcript .pending'), null, { timeout: 120000 });
  console.log('moteur:', await page.textContent('#rec-status'));
  await page.click('#rec-stop'); await page.waitForSelector('#view:not([hidden])');
  const st = await sw.evaluate(() => chrome.storage.local.get(['liteMeetings', 'voices']));
  for (const s of st.liteMeetings[0].segments) console.log(`  [${s.t}s] ${s.speaker || '?'}${s.auto ? ' (reconnu à la voix)' : ' (clic)'} : ${s.text.slice(0, 70)}`);
  console.log('voix apprises:', Object.entries(st.voices || {}).map(([n, v]) => `${n} ×${v.n}`).join(', '), '| empreintes absentes de la réunion:', !/emb|vec/.test(JSON.stringify(st.liteMeetings[0])), '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
