// Chaque réunion garde ses participants : rouverte, elle affiche les siens et se retranscrit avec eux, quelle que soit la
// liste du prochain enregistrement. Réunions d'avant ce champ : liste déduite de la transcription, sans écriture à l'ouverture.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, verify, same, waitFor, withTodayAgo } = require('../lib');

(async () => {
  const profile = tmp('rec-own');
  const launcher = path.join(tmp('launcher'), 'host-own.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_VOICES=ab\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw);
  await sw.evaluate(async () => {
    const v = (vec) => ({ vec, n: 6, at: 1 });
    const m = (id, ago, segments, more = {}) => ({ id, title: id, status: 'done', segments, startedAt: todayAgo(ago), durationSec: 90, ...more });
    await chrome.storage.local.set({
      voices: { Alice: v([1, 0, 0]), Bruno: v([0, 1, 0]), Zoé: v([0, 0, 1]) },
      tombstones: { 'voice:yes': Date.now() },
      recSettings: { userName: 'Erwan', people: 'Zoé', voices: true, keepAudioDays: 7, groups: [{ id: 'g', name: 'Sprint', people: 'Alice\nZoé' }] },
      recMeetings: [
        m('neuve', 3600000, [{ t: 0, speaker: 'Alice', text: 'a' }, { t: 30, speaker: '', text: 'b' }], { people: 'Alice\nBruno' }),
        m('ancienne', 5400000, [{ t: 0, speaker: 'Bruno', text: 'a' }, { t: 9, speaker: 'yes', text: 'b' }, { t: 20, speaker: 'Erwan', text: 'c' }]),
        m('muette', 7200000, [{ t: 0, speaker: '', text: 'a' }]),
      ],
    });
    await new Promise((resolve) => {
      const open = indexedDB.open('mia-record-audio', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
      open.onsuccess = () => {
        const tx = open.result.transaction('chunks', 'readwrite');
        for (const t of [0, 30]) tx.objectStore('chunks').add({ meetingId: 'neuve', t, speaker: '', clicked: false, wav: new Uint8Array(44 + 32000), done: true });
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    });
  });
  const errors = []; const asked = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
  await p.setViewportSize({ width: 900, height: 900 });
  await p.goto(`chrome-extension://${ID}/record/recorder.html?meeting=neuve`);
  const chips = (box) => p.evaluate((b) => [...document.querySelectorAll(`${b} .chip`)].map((c) => c.textContent), box);
  const showing = (names) => p.waitForFunction((n) => [...document.querySelectorAll('#view-people-chips .chip')].map((c) => c.textContent).join() === n, names);
  const stored = (id) => sw.evaluate(async (i) => (await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === i || m.title === i), id);

  await showing('Alice,Bruno');
  same('réunion rouverte : ses participants, ceux du prochain enregistrement à part', await chips('#people-chips'), ['Zoé']);
  verify('transcription ouverte : enregistreur réduit à un bouton', await p.isVisible('#rec-new') && await p.isHidden('#rec-start') && await p.isHidden('#people-chips') && await p.isHidden('#rec-combo'), '| erreurs toujours visibles', await p.evaluate(() => { const e = document.getElementById('rec-error'); e.hidden = false; const ok = getComputedStyle(e).display !== 'none'; e.hidden = true; return ok; }));
  await p.click('#meetings .meeting >> text=ancienne'); await showing('Bruno');
  verify('ancienne réunion : liste déduite, sans la voix oubliée ni vous', true, '| rien écrit à l’ouverture', (await stored('ancienne')).people === undefined);
  await p.click('#meetings .meeting >> text=muette'); await showing('Zoé');
  await p.click('#meetings .meeting >> text=neuve'); await showing('Alice,Bruno');

  await p.waitForSelector('#view-retranscribe:visible'); await p.click('#view-retranscribe');
  await p.waitForFunction(() => /^Transcrit avec/.test(document.getElementById('view-status').textContent) && document.getElementById('view-stop').hidden && document.querySelectorAll('#view-transcript p').length === 2 && document.querySelector('#view-transcript').textContent.includes('Parole 2'));
  same('retranscrite avec ses participants', (await stored('neuve')).segments.map((s) => s.speaker), ['Alice', 'Bruno']);
  verify('   rappelés avant de confirmer', /Participants : Erwan, Alice, Bruno\./.test(asked[0]), asked[0]);

  await p.selectOption('#view-group', 'g'); await showing('Alice,Zoé');
  await waitFor(p, async () => (await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === 'neuve').people === 'Alice\nZoé');
  verify('groupe repris dans la réunion, liste du haut intacte', (await chips('#people-chips')).join() === 'Zoé', '| modification datée (synchronisation)', !!(await stored('neuve')).updatedAt);
  for (const width of [900, 470, 380]) {
    await p.setViewportSize({ width, height: 900 });
    verify(`   rien ne déborde à ${width} px`, await p.evaluate(() => { const r = document.getElementById('view-people-row'); return r.scrollWidth <= r.clientWidth; }));
  }

  // Nouvel enregistrement : la liste du haut est gardée avec la réunion, y compris une personne ajoutée en cours de route.
  if (process.env.SHOTS) for (const width of [900, 380]) { await p.setViewportSize({ width, height: 700 }); await p.screenshot({ path: path.join(process.env.SHOTS, `vue-${width}.png`) }); }
  await p.click('#rec-new');
  verify('« Nouvel enregistrement » : enregistreur rendu, transcription fermée', await p.isVisible('#rec-start') && await p.isVisible('#people-chips') && await p.isHidden('#rec-new') && await p.isHidden('#view'));
  await p.fill('#rec-title', 'Direct');
  await p.click('#rec-start'); await p.waitForSelector('#rec-live:not([hidden])');
  await p.click('#rec-speakers .add-person'); await p.fill('.add-person-input', 'Lina'); await p.press('.add-person-input', 'Enter');
  await waitFor(p, async () => (await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.title === 'Direct')?.people === 'Zoé\nLina');
  await p.waitForFunction(() => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= 1);
  await p.click('#rec-stop'); await showing('Zoé,Lina');
  verify('enregistrement : participants gardés avec la réunion', (await stored('Direct')).people === 'Zoé\nLina');

  verify('aucune erreur de page', errors.length === 0, errors.join(' ; '));
  if (process.env.SHOTS) for (const width of [900, 380]) { await p.setViewportSize({ width, height: 1000 }); await p.screenshot({ path: path.join(process.env.SHOTS, `own-${width}.png`), fullPage: true }); }
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
