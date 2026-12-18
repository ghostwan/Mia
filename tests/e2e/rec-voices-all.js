// Aucun participant indiqué (vous mis à part) : Mia reconnaît parmi toutes les voix apprises (seuils stricts) et
// ajoute la personne reconnue aux participants ; case décochée : personne n'est reconnu.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp } = require('../lib');
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

async function run(voicesAll) {
  const profile = tmp('voices-all');
  const launcher = path.join(tmp('launcher'), 'host-voices.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_VOICES=ab\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const v = (vec) => ({ vec, n: 6, at: Date.now() });
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    voices: { 'Alice Lebois': v([1, 0, 0]), 'Paul Durand': v([0, 1, 0]), 'Zoé Martin': v([0, 0, 1]) },
    recSettings: { userName: 'Erwan', people: '', firstNames: true, nicknames: 'Alice Lebois = Alice', ...(voicesAll === undefined ? {} : { voicesAll }) },
  });
  const errors = [];
  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(e.message));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html?title=Point`);
  await rec.click('#rec-start'); await rec.waitForSelector('#rec-live:not([hidden])');
  await rec.waitForFunction(() => document.querySelectorAll('#rec-transcript p, #live-transcript p, .live p').length >= 3, null, { timeout: 60000 }).catch(() => {});
  await rec.waitForTimeout(500);
  await rec.click('#rec-stop');
  await rec.waitForTimeout(800);
  const { recMeetings, recSettings } = await sw.evaluate(() => chrome.storage.local.get(['recMeetings', 'recSettings']));
  const speakers = [...new Set((recMeetings?.[0]?.segments || []).map((s) => s.speaker || '—'))].sort();
  await ctx.close();
  return { speakers, people: recSettings.people, errors, n: recMeetings?.[0]?.segments?.length || 0 };
}

(async () => {
  const on = await run(undefined);
  console.log('   par défaut:', JSON.stringify(on));
  check('sans participant : voix reconnues parmi toutes (nom affiché ou complet)', on.n >= 2 && JSON.stringify(on.speakers) === '["Alice","Paul Durand"]');
  check('   personnes reconnues ajoutées aux participants, pas la voix absente', on.people.split('\n').sort().join(',') === 'Alice,Paul Durand');
  const off = await run(false);
  console.log('   case décochée:', JSON.stringify(off));
  check('case décochée : personne reconnu, participants inchangés', off.n >= 2 && JSON.stringify(off.speakers) === '["—"]' && off.people === '');
  check('aucune erreur de page', !on.errors.length && !off.errors.length);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
