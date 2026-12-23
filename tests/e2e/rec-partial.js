// Transcription incomplète : une réunion avec du texte et du son en attente s'affiche « suite à transcrire »
// (bouton « Transcrire la suite ») ; une réunion « à transcrire » sans plus aucun son en attente passe transcrite.
const { chromium } = require('playwright');
const { EXT, ID, tmp, todayAgo, withTodayAgo, verify } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('recpartial'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw); // dates « il y a 1 h » gardées dans la journée (liste du jour de l'enregistreur)
  const seg = [{ t: 0, speaker: 'Erwan', text: 'Bonjour' }];
  await sw.evaluate((seg) => chrome.storage.local.set({ recMeetings: [
    { id: 'p1', title: 'Coupée en route', status: 'pending', segments: seg, startedAt: todayAgo(3600000), durationSec: 1200 },
    { id: 'p2', title: 'Finie sans être notée', status: 'pending', segments: seg, startedAt: todayAgo(7200000), durationSec: 600 },
    { id: 'p3', title: 'Jamais transcrite', status: 'pending', segments: [], startedAt: todayAgo(9000000), durationSec: 600 },
  ] }), seg);
  // Son en attente pour p1 et p3, déposé dans la base de l'enregistreur avant son chargement.
  await sw.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('mia-record-audio', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
    open.onsuccess = () => {
      const tx = open.result.transaction('chunks', 'readwrite');
      for (const meetingId of ['p1', 'p3']) tx.objectStore('chunks').add({ meetingId, t: 60, speaker: '', clicked: false, wav: new Uint8Array(44) });
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${ID}/record/recorder.html`); await page.waitForSelector('#meetings .meeting');
  const badges = await page.$$eval('#meetings .meeting', (rows) => Object.fromEntries(rows.map((r) => [r.querySelector('.t').textContent.split(' — ')[0], r.querySelector('.badge').textContent])));
  verify('badges: partielle', badges['Coupée en route'] === 'suite à transcrire', '| plus rien en attente → transcrite', badges['Finie sans être notée'] === '',
    '| jamais transcrite', badges['Jamais transcrite'] === 'à transcrire');
  verify('   statut enregistré', JSON.stringify(await sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings.map((m) => `${m.id}:${m.status}`))) === '["p1:pending","p2:done","p3:pending"]');
  await page.click('#meetings .meeting >> text=Coupée en route');
  verify('réunion partielle: bouton', (await page.textContent('#view-transcribe')) === 'Transcrire la suite', '| message', /Transcription incomplète/.test(await page.textContent('#view-status')),
    '| texte affiché', (await page.textContent('#view-transcript')).includes('Bonjour'));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
