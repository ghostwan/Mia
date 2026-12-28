// Arrêter une transcription pour la relancer (participants ou modèle à corriger) : le son est gardé, « Recommencer du début »
// refait tout avec la liste corrigée, une personne retirée ne revient pas. Après coup, à la fin d'un enregistrement
// (« Terminer »), et dans le bloc d'une conversation (?dock=). Son déjà effacé : seule la suite est proposée.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, todayAgo, withTodayAgo, verify, same, waitFor } = require('../lib');

(async () => {
  const profile = tmp('rec-stop');
  const reply = path.join(tmp('rec-stop-gate'), 'rend'); // absent : le moteur ne rend aucun morceau
  const launcher = path.join(tmp('launcher'), 'host-stop.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_REPLY_GATE='${reply}' FAKE_VOICES=ab\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw);
  await sw.evaluate(() => {
    const v = (vec) => ({ vec, n: 6, at: Date.now() });
    const m = (id, title, ago, segments, more = {}) => ({ id, title, status: 'pending', segments, startedAt: todayAgo(ago), durationSec: 90, ...more });
    return chrome.storage.local.set({
      voices: { Paul: v([1, 0, 0]), Zoé: v([0, 1, 0]) },
      recSettings: { userName: 'Erwan', people: 'Paul\nZoé', tab: false, deferred: false, voices: true },
      recMeetings: [
        m('m1', 'Point', 3600000, [], { openVoices: true }),
        m('m2', 'Son effacé', 5400000, [{ t: 0, speaker: 'Paul', text: 'Déjà là' }]),
        m('m3', 'En conversation', 7200000, [{ t: 0, speaker: 'Paul', text: 'Déjà là' }], { convId: 'c1' }),
      ],
    });
  });
  await sw.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('mia-record-audio', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
    open.onsuccess = () => {
      const tx = open.result.transaction('chunks', 'readwrite');
      const add = (meetingId, t, done) => tx.objectStore('chunks').add({ meetingId, t, speaker: '', clicked: false, wav: new Uint8Array(44 + 32000), done });
      add('m1', 0, false); add('m1', 30, false); add('m2', 60, false); add('m3', 0, true); add('m3', 40, false);
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  const errors = []; const asked = [];
  const open = async (query = '', width = 900) => {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
    await p.setViewportSize({ width, height: 700 });
    await p.goto(`chrome-extension://${ID}/record/recorder.html${query}`);
    return p;
  };
  const meeting = (id) => sw.evaluate(async (i) => (await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === i || m.title === i), id);
  const halted = (p) => p.waitForFunction(() => /^Transcription arrêtée/.test(document.getElementById('view-status').textContent));
  const running = (p) => p.waitForFunction(() => /^Transcription : |^Modèle|^Préparation/.test(document.getElementById('view-status').textContent) && !document.getElementById('view-stop').hidden);
  const finished = (p) => p.waitForFunction(() => document.getElementById('view-stop').hidden && /^Transcrit avec/.test(document.getElementById('view-status').textContent));

  // ----- Après coup : arrêt avant tout texte, participants corrigés, reprise du début.
  const p = await open('?meeting=m1');
  await p.click('#view-transcribe'); await running(p);
  verify('en cours : bouton d’arrêt seul', await p.isHidden('#view-transcribe') && await p.isHidden('#view-redo'));
  await p.click('#view-stop'); await halted(p);
  verify('arrêtée : à transcrire, rien de perdu', (await meeting('m1')).status === 'pending', '| un seul bouton de reprise', await p.isHidden('#view-transcribe') && (await p.textContent('#view-retranscribe')) === 'Recommencer du début' && await p.isVisible('#view-retranscribe'),
    '| moteur non signalé en panne', (await sw.evaluate(async () => (await chrome.storage.local.get('recEngineOk')).recEngineOk)) !== false);
  await p.evaluate(() => { [...document.querySelectorAll('#view-people-chips .chip')].find((c) => c.textContent === 'Paul').querySelector('.chip-x').click(); });
  await waitFor(p, async () => (await chrome.storage.local.get('recMeetings')).recMeetings.find((x) => x.id === 'm1').people === 'Zoé');
  fs.writeFileSync(reply, '');
  await p.click('#view-retranscribe'); await finished(p);
  let m = await meeting('m1');
  same('relancée : tout est transcrit, la personne retirée ne revient pas', m.segments.map((s) => [s.t, s.speaker]), [[0, ''], [30, 'Zoé']]);
  verify('   réunion transcrite', m.status === 'done', '| rien à confirmer sans texte', asked.length === 0);

  // ----- Son des premiers passages effacé : recommencer perdrait du texte, seule la suite est proposée.
  fs.rmSync(reply);
  await p.click('#meetings .meeting >> text=Son effacé');
  await p.click('#view-transcribe'); await running(p); await p.click('#view-stop'); await halted(p);
  verify('son effacé : « Transcrire la suite » seulement', await p.isVisible('#view-transcribe') && await p.isHidden('#view-redo'), '| dit', /seule la suite/.test(await p.textContent('#view-status')),
    '| texte gardé', (await meeting('m2')).segments[0].text === 'Déjà là');
  await p.close();

  // ----- Bloc d'une conversation : arrêt, options ouvertes (participants), reprise ; rien ne déborde dans un cadre étroit.
  const d = await open('?embed=1&dock=c1', 380);
  await d.waitForSelector('#view-transcribe:not([hidden])');
  await d.click('#view-transcribe'); await running(d);
  verify('conversation : arrêt visible', await d.isVisible('#view-stop'));
  await d.click('#view-stop'); await halted(d); await d.waitForSelector('#view-redo:not([hidden])');
  verify('   participants accessibles', await d.isVisible('#view-people-chips'), '| une seule liste', await d.isHidden('#people-chips'), '| les deux reprises', await d.isVisible('#view-transcribe') && await d.isVisible('#view-retranscribe'), '| modèle : celui des Options', await d.isHidden('#view-combo'));
  for (const width of [380, 470]) {
    await d.setViewportSize({ width, height: 700 });
    verify(`   rien ne déborde à ${width} px`, await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOTS) await d.screenshot({ path: path.join(process.env.SHOTS, `dock-${width}.png`) });
  }
  fs.writeFileSync(reply, '');
  await d.click('#view-retranscribe');
  await waitFor(d, async () => (await chrome.storage.local.get('recMeetings')).recMeetings.find((x) => x.id === 'm3').status === 'done');
  m = await meeting('m3');
  same('   recommencée : l’ancien texte est remplacé', m.segments.map((s) => s.text), ['Parole 1.', 'Parole 2.']);
  verify('   confirmée, participants rappelés', asked.length === 1 && /Participants : Erwan, Paul, Zoé\./.test(asked[0]));
  await d.close();

  // ----- Après « Terminer » : l'attente de la fin s'arrête aussi, sans relancer d'elle-même.
  fs.rmSync(reply);
  const r = await open('?title=Direct', 470);
  await r.waitForFunction(() => document.getElementById('rec-title').value);
  await r.click('#rec-start'); await r.waitForSelector('#rec-live:not([hidden])');
  await r.waitForFunction(() => Number(document.getElementById('rec-clock').textContent.split(':')[1]) >= 3);
  await r.click('#rec-stop'); await r.waitForSelector('#rec-abort:not([hidden])');
  verify('fin d’enregistrement : l’arrêt remplace « Pause » et « Terminer »', await r.isHidden('#rec-stop') && await r.isHidden('#rec-pause'));
  if (process.env.SHOTS) await r.screenshot({ path: path.join(process.env.SHOTS, 'fin-470.png') });
  await r.click('#rec-abort'); await halted(r); await r.waitForSelector('#view-redo:not([hidden])');
  m = await meeting('Direct');
  verify('   réunion à transcrire, pas relancée', m.status === 'pending' && m.segments.length === 0 && await r.isHidden('#view-stop'),
    '| boutons rendus pour la suivante', await r.evaluate(() => !document.getElementById('rec-stop').hidden && document.getElementById('rec-abort').hidden));
  if (process.env.SHOTS) await r.screenshot({ path: path.join(process.env.SHOTS, 'arretee-470.png') });
  fs.writeFileSync(reply, '');
  await r.click('#view-retranscribe'); await finished(r);
  verify('   relancée : transcrite', (await meeting('Direct')).segments.length >= 1);

  verify('aucune erreur de page', errors.length === 0, errors.join(' ; '));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
