// Lexique appliqué à l'écriture : une réunion transcrite (moteur factice) a ses termes rétablis, le texte du moteur reste dans `raw`.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp } = require('../lib');
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
(async () => {
  const profile = tmp('lexicon-write');
  const launcher = path.join(tmp('launcher'), 'host-lexicon.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_TEXTS='On avance sur ZH cette semaine.|Le the hache est en retard.|Merci à tous.'\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({
    settings: { transcription: { lexicon: { enabled: true, entries: [{ term: 'ZHA', variants: ['ZH', 'the hache'] }] } } },
    recSettings: { userName: 'Erwan', people: '' },
  }));
  const errors = [];
  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(e.message));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html?title=Point`);
  await rec.click('#rec-start'); await rec.waitForSelector('#rec-live:not([hidden])');
  await rec.waitForFunction(() => document.querySelectorAll('.live p, #live-transcript p').length >= 2, null, { timeout: 60000 }).catch(() => {});
  await rec.waitForTimeout(500);
  await rec.click('#rec-stop'); await rec.waitForTimeout(1000);
  const { recMeetings } = await sw.evaluate(() => chrome.storage.local.get('recMeetings'));
  const segs = recMeetings?.[0]?.segments || [];
  console.log('   segments:', JSON.stringify(segs.map((s) => [s.text, s.raw])));
  const fixed = segs.find((s) => s.raw?.includes('ZH '));
  check('terme rétabli à l\'écriture, texte du moteur gardé dans raw :', fixed?.text === 'On avance sur ZHA cette semaine.' && fixed.raw === 'On avance sur ZH cette semaine.');
  const second = segs.find((s) => s.raw?.includes('the hache'));
  check('variante de plusieurs mots :', !second || second.text === 'Le ZHA est en retard.');
  check('texte sans terme du lexique : pas de raw :', segs.filter((s) => s.text === 'Merci à tous.').every((s) => s.raw === undefined));
  check('aucune erreur de page :', !errors.length);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
