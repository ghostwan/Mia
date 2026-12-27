// Enregistreur et moteur de transcription lent ou muet : le son est rangé sur le disque (IndexedDB) sans attendre le moteur
// (ni son démarrage, ni la transcription des morceaux précédents) ; un moteur qui ne répond jamais sans fermer son port ne
// bloque ni la réunion ni « Terminer » : la réunion reste « à transcrire », tout le son est gardé. Les délais de garde
// (30 min au démarrage, 5 min par morceau, 2 min après « Terminer ») sont franchis avec l'horloge de Playwright.
// Aussi : une capture qui ne démarre pas ne laisse pas le micro ouvert.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, verify, same, waitFor } = require('../lib');

(async () => {
  const profile = tmp('rec-engine');
  const gates = tmp('rec-engine-gates');
  const ready = path.join(gates, 'pret'); const reply = path.join(gates, 'rend');
  const launcher = path.join(tmp('launcher'), 'host-slow.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_READY_GATE='${ready}' FAKE_REPLY_GATE='${reply}'\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ recSettings: { tab: false, deferred: false } }));
  const errors = [];

  /** Page de l'enregistreur, horloge pilotée par le test (elle avance d'elle-même tant qu'on ne la fait pas sauter). */
  const open = async (title) => {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${title} : ${e.message}`));
    await p.clock.install();
    await p.addInitScript(() => {
      window.mics = [];
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => { const s = await real(c); window.mics.push(s); return s; };
      const add = AudioWorklet.prototype.addModule;
      AudioWorklet.prototype.addModule = function (...a) { return window.noWorklet ? Promise.reject(new Error('module audio illisible')) : add.apply(this, a); };
    });
    await p.goto(`chrome-extension://${ID}/record/recorder.html?title=${title}`);
    await p.waitForFunction(() => document.getElementById('rec-title').value);
    return p;
  };
  const start = async (p) => { await p.evaluate(() => document.getElementById('rec-start').click()); await p.waitForSelector('#rec-live:not([hidden])'); };
  const text = (p, id) => p.evaluate((i) => document.getElementById(i).textContent, id);
  const seconds = (p) => p.evaluate(() => { const [m, s] = document.getElementById('rec-clock').textContent.split(':').map(Number); return m * 60 + s; });
  /**
   * Une prise de parole de plus : le faux micro émet un bip régulier ; après trois secondes de capture, « Pause » puis
   * « Reprendre » coupe ce qui vient d'être capté. `shown` : ce que l'enregistreur doit alors afficher.
   */
  const cut = async (p, shown) => {
    const from = await seconds(p);
    await p.waitForFunction((t) => { const [m, s] = document.getElementById('rec-clock').textContent.split(':').map(Number); return m * 60 + s >= t + 3; }, from);
    await p.evaluate(() => { const b = document.getElementById('rec-pause'); b.click(); b.click(); });
    await p.waitForFunction((re) => new RegExp(re).test(document.getElementById('rec-transcript').textContent), shown.source);
  };
  const meeting = (title) => sw.evaluate(async (t) => ((await chrome.storage.local.get('recMeetings')).recMeetings || []).find((m) => m.title === t), title);
  /** Son d'une réunion dans la base de l'enregistreur, dans l'ordre d'écriture : [{ t, done, bytes }]. */
  const audio = (p, id) => p.evaluate((meetingId) => new Promise((resolve, reject) => {
    const o = indexedDB.open('mia-record-audio', 1);
    o.onerror = () => reject(o.error);
    o.onsuccess = () => {
      const r = o.result.transaction('chunks').objectStore('chunks').index('meeting').getAll(IDBKeyRange.only(meetingId));
      r.onsuccess = () => { o.result.close(); resolve(r.result.map((c) => ({ t: c.t, done: !!c.done, bytes: c.wav.length }))); };
      r.onerror = () => reject(r.error);
    };
  }), id);
  /** Attend n morceaux sur le disque (délai dépassé : la vérification qui suit le dira), puis rend ce qui s'y trouve. */
  const onDisk = async (p, id, n) => {
    await waitFor(p, ([meetingId, min]) => new Promise((resolve) => {
      const o = indexedDB.open('mia-record-audio', 1);
      o.onsuccess = () => { const r = o.result.transaction('chunks').objectStore('chunks').index('meeting').count(IDBKeyRange.only(meetingId)); r.onsuccess = () => { o.result.close(); resolve(r.result >= min); }; };
    }), [id, n], { timeout: 5000 }).catch(() => {});
    return audio(p, id);
  };
  const waitingAudio = (list) => list.every((c) => !c.done && c.bytes > 44 + 16000);
  const stop = (p) => p.evaluate(() => document.getElementById('rec-stop').click());
  const idle = (p) => p.waitForSelector('#rec-idle:not([hidden])');

  // ----- La capture ne démarre pas (module audio en échec après l'accord du micro) : le micro est rendu.
  const c = await open('Capture');
  await c.evaluate(() => { window.noWorklet = true; });
  await c.evaluate(() => document.getElementById('rec-start').click());
  await c.waitForFunction(() => !document.getElementById('rec-error').hidden);
  verify('capture impossible : dite', /module audio illisible/.test(await text(c, 'rec-error')),
    '| micro rendu', await c.evaluate(() => window.mics.length === 1 && window.mics[0].getTracks().every((t) => t.readyState === 'ended')),
    '| aucune réunion créée', !(await meeting('Capture')),
    '| on peut réessayer', await c.evaluate(() => !document.getElementById('rec-start').disabled && !document.getElementById('rec-idle').hidden));
  await c.close();

  // ----- (a) Moteur pas encore prêt, puis lent : chaque prise de parole est sur le disque avant d'être transcrite.
  const a = await open('Lent');
  await start(a);
  await cut(a, /Transcription en cours \(1\)/); await cut(a, /Transcription en cours \(2\)/);
  const lent = (await meeting('Lent')).id;
  let disk = await onDisk(a, lent, 2);
  verify('moteur pas encore prêt : les deux prises de parole sont déjà sur le disque', disk.length === 2, '| en attente, avec leur son', waitingAudio(disk),
    '| moteur toujours en préparation', (await text(a, 'rec-status')) === 'Préparation de la transcription…', '| rien de transcrit', (await meeting('Lent')).segments.length === 0);
  fs.writeFileSync(ready, ''); // le moteur est prêt, mais ne rend encore aucun morceau
  await a.waitForFunction(() => /^Modèle local/.test(document.getElementById('rec-status').textContent));
  await cut(a, /Transcription en cours \(3\)/);
  disk = await onDisk(a, lent, 3);
  verify('moteur occupé par le premier morceau : la troisième prise de parole est sur le disque', disk.length === 3, '| en attente', waitingAudio(disk),
    '| rien de transcrit', (await meeting('Lent')).segments.length === 0);
  fs.writeFileSync(reply, ''); // le moteur rend enfin ses morceaux
  await a.waitForFunction(() => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= 3 && !document.querySelector('#rec-transcript .pending'));
  verify('moteur libéré : transcrit dans l’ordre, compteur revenu à zéro', true);
  await stop(a); await idle(a);
  const done = await meeting('Lent'); disk = await audio(a, lent);
  same('   textes dans l’ordre des prises de parole', done.segments.slice(0, 3).map((s) => s.text), ['Parole 1.', 'Parole 2.', 'Parole 3.']);
  same('   chaque texte à l’heure de son morceau', done.segments.map((s) => s.t), disk.map((x) => x.t));
  verify('   réunion transcrite', done.status === 'done', '| son marqué transcrit et gardé', disk.length >= 3 && disk.every((x) => x.done));
  await a.close();

  // ----- (b) Moteur qui ne démarre jamais : « Terminer » dit où il en est, puis aboutit ; la réunion reste à transcrire.
  fs.rmSync(ready); fs.rmSync(reply);
  const b = await open('Muet');
  await start(b);
  await cut(b, /Transcription en cours \(1\)/); await cut(b, /Transcription en cours \(2\)/);
  await stop(b);
  await b.waitForFunction(() => /^Fin de la transcription : démarrage du moteur · \d\d:\d\d$/.test(document.getElementById('rec-status').textContent));
  const muet = (await meeting('Muet')).id;
  const kept = await onDisk(b, muet, 2);
  verify('moteur muet, « Terminer » : attente annoncée avec le temps écoulé', true, '| bouton en attente', await b.evaluate(() => document.getElementById('rec-stop').disabled && !document.getElementById('rec-live').hidden),
    '| son déjà sur le disque', kept.length >= 2 && waitingAudio(kept));
  await b.clock.fastForward('02:01'); // deux minutes sans signe de vie
  await idle(b);
  let m = await meeting('Muet');
  same('   l’arrêt aboutit : son intact', await audio(b, muet), kept);
  verify('   réunion à transcrire', m.status === 'pending' && m.segments.length === 0 && m.durationSec > 0,
    '| dit, avec la reprise', /aucun signe de vie depuis 2 min.*Tout le son est conservé.*« Transcrire »/.test(await text(b, 'view-status')),
    '| bouton rendu', await b.evaluate(() => !document.getElementById('rec-stop').disabled),
    '| reprise proposée', await b.evaluate(() => !document.getElementById('view-transcribe').hidden));
  await b.close();

  // ----- (b) Moteur prêt qui ne rend jamais un morceau, « Terminer » : « 0 sur N », puis l'arrêt aboutit.
  fs.writeFileSync(ready, '');
  const d = await open('Sourd');
  await start(d);
  await d.waitForFunction(() => /^Modèle local/.test(document.getElementById('rec-status').textContent));
  await cut(d, /Transcription en cours \(1\)/); await cut(d, /Transcription en cours \(2\)/);
  await stop(d);
  await d.waitForFunction(() => /^Fin de la transcription : 0 sur [23] · \d\d:\d\d$/.test(document.getElementById('rec-status').textContent));
  const sourd = (await meeting('Sourd')).id;
  const before = await onDisk(d, sourd, 2);
  await d.clock.fastForward('02:01');
  await idle(d);
  m = await meeting('Sourd');
  same('moteur qui ne rend rien, « Terminer » : l’arrêt aboutit, son intact', await audio(d, sourd), before);
  verify('   réunion à transcrire', m.status === 'pending' && m.segments.length === 0, '| son en attente', before.length >= 2 && waitingAudio(before),
    '| dit', /ne répond plus depuis 2 min/.test(await text(d, 'view-status')));
  await d.close();

  // ----- Moteur qui se tait en pleine réunion : après cinq minutes la réunion passe en différé, l'enregistrement continue.
  const e = await open('Panne');
  await start(e);
  await e.waitForFunction(() => /^Modèle local/.test(document.getElementById('rec-status').textContent));
  await cut(e, /Transcription en cours \(1\)/);
  await e.clock.fastForward('05:01');
  await e.waitForFunction(() => /^Transcription indisponible \(Le moteur de transcription ne répond plus depuis 5 min\.\) : l'enregistrement continue/.test(document.getElementById('rec-status').textContent));
  verify('moteur muet en pleine réunion : dit, la réunion passe en différé', /1 prise\(s\) de parole enregistrée\(s\)/.test(await text(e, 'rec-transcript')));
  await cut(e, /2 prise\(s\) de parole enregistrée\(s\)/);
  await stop(e); await idle(e); // plus rien à attendre : l'arrêt est immédiat
  m = await meeting('Panne');
  const left = await onDisk(e, m.id, 2);
  verify('   l’enregistrement a continué : tout le son est gardé', left.length >= 2 && waitingAudio(left), '| réunion à transcrire', m.status === 'pending');
  await e.close();

  verify('aucune erreur de page', errors.length === 0, errors.join(' ; '));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
