// Nom rangé avec le son (clic « qui parle ») d'une personne oubliée ou retirée des participants : il ne revient pas dans la
// transcription et sa voix n'est pas réapprise. Réunion d'avant `meeting.people` : les noms cliqués rejoignent sa liste.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, verify, same, waitFor, withTodayAgo } = require('../lib');

(async () => {
  const profile = tmp('rec-dismissed');
  const launcher = path.join(tmp('launcher'), 'host-dismissed.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_VOICES=ab\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw);
  await sw.evaluate(async () => {
    const m = (id, ago) => ({ id, title: id, status: 'pending', segments: [], startedAt: todayAgo(ago), durationSec: 90 });
    await chrome.storage.local.set({
      voices: { Kevin: { vec: [1, 0, 0], n: 6, at: Date.now() } }, // voix « a » ; la voix « b » n'est à personne
      tombstones: { 'voice:yes': Date.now(), 'voice:Marie Dupont': 1000 }, // Marie : oubliée bien avant la réunion
      recSettings: { userName: 'Erwan', people: 'Kevin\nSofien', nicknames: 'Marie Dupont = Marie', voices: true, keepAudioDays: 7 },
      recMeetings: [m('m1', 3600000)],
    });
    await new Promise((resolve) => {
      const open = indexedDB.open('mia-record-audio', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
      open.onsuccess = () => {
        const tx = open.result.transaction('chunks', 'readwrite');
        const add = (t, speaker, clicked = false) => tx.objectStore('chunks').add({ meetingId: 'm1', t, speaker, clicked, wav: new Uint8Array(44 + 5 * 32000), done: false });
        add(0, 'yes'); add(10, 'yes', true); add(20, 'yes', true); add(30, 'Marie'); add(40, ''); add(50, 'Sofien');
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    });
  });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(`chrome-extension://${ID}/record/recorder.html?meeting=m1`);
  const done = () => waitFor(p, async () => (await chrome.storage.local.get('recMeetings')).recMeetings[0].status === 'done');
  const result = () => sw.evaluate(async () => { const s = await chrome.storage.local.get(['recMeetings', 'voices']); return { speakers: s.recMeetings[0].segments.map((x) => x.speaker), voices: Object.keys(s.voices).sort() }; });

  await p.click('#view-transcribe'); await done();
  let r = await result();
  same('voix oubliée depuis la réunion : la voix décide, sinon « ? » ; les autres noms cliqués sont gardés', r.speakers, ['Kevin', '', 'Kevin', 'Marie', 'Kevin', 'Sofien']);
  same('   voix oubliée pas réapprise', r.voices, ['Kevin']);

  await p.evaluate(() => [...document.querySelectorAll('#view-people-chips .chip')].find((c) => c.textContent === 'Marie').querySelector('.chip-x').click());
  await waitFor(p, async () => (await chrome.storage.local.get('recMeetings')).recMeetings[0].people === 'Kevin\nSofien');
  await p.waitForSelector('#view-retranscribe:visible');
  await p.click('#view-retranscribe');
  await waitFor(p, async () => (await chrome.storage.local.get('recMeetings')).recMeetings[0].status === 'pending'); await done();
  r = await result();
  verify('retranscrite : la personne retirée ne revient pas', !r.speakers.includes('Marie') && !r.speakers.includes('yes'), JSON.stringify(r.speakers), '| nom cliqué d’un participant gardé', r.speakers[5] === 'Sofien');
  verify('aucune erreur de page', errors.length === 0, errors.join(' ; '));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
