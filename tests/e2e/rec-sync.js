// Page d'enregistrement ↔ synchronisation : une réunion reçue (recMeetings écrite ailleurs) apparaît sans recharger ;
// une réunion supprimée laisse une trace (tombstone) pour que la synchronisation ne la ramène pas.
const { chromium } = require('playwright');
const { EXT, ID, tmp, todayAgo } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('rec-sync'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const mk = (id, title, extra = {}) => ({ id, title, startedAt: todayAgo(3600000), status: 'done', durationSec: 60, segments: [{ t: 0, speaker: 'Alice', text: `Texte ${id}` }], ...extra });
  await sw.evaluate((m) => chrome.storage.local.set({ recMeetings: [m] }), mk('a', 'Locale'));
  const errors = [];
  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(e.message));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html`);
  await rec.waitForSelector('#meetings .meeting');
  // Reçue par la synchronisation : ajoutée à la liste ouverte, sans toucher à la réunion déjà là.
  await sw.evaluate((m) => chrome.storage.local.get('recMeetings').then(({ recMeetings }) => chrome.storage.local.set({ recMeetings: [...recMeetings, m] })), mk('b', 'Reçue', { startedAt: todayAgo(1800000), updatedAt: 10 }));
  await rec.waitForFunction(() => document.querySelectorAll('#meetings .meeting').length === 2);
  console.log('réunion reçue affichée sans recharger', (await rec.$$('#meetings .meeting')).length === 2);
  // Indicateur « sauvegardée » : seulement pour une réunion que la dernière synchronisation contient, à jour.
  console.log('aucun indicateur avant synchronisation', (await rec.$$('#meetings .backed-up')).length === 0);
  await sw.evaluate(() => chrome.storage.local.set({ githubSyncStatus: { lastSync: Date.now(), error: '', recSynced: { b: 10, a: 1 } } }));
  await rec.waitForSelector('#meetings .backed-up');
  const ids = await rec.$$eval('#meetings .meeting:has(.backed-up)', (rows) => rows.map((r) => r.dataset.id));
  console.log('indicateur sur la réunion à jour seulement (a : horodatage dépassé)', ids.join() === 'b');
  // Synchro périodique : alarme de 15 minutes créée (et non recréée à chaque réveil du service worker).
  const alarm = await sw.evaluate(() => chrome.alarms.get('mia-sync'));
  console.log('alarme de synchro périodique (15 min)', alarm?.periodInMinutes === 15);
  // Supprimée ici : une trace est laissée.
  let asked = '';
  rec.on('dialog', (d) => { asked = d.message(); d.accept(); });
  // Réunion déjà envoyée au dépôt : la confirmation le dit.
  const first = await rec.$eval('#meetings .meeting >> nth=0', (e) => e.dataset.id).catch(() => rec.evaluate(() => document.querySelector('#meetings .meeting').dataset.id));
  await sw.evaluate((id) => chrome.storage.local.set({ githubSyncStatus: { recSynced: { [id]: Date.now() + 60000 } } }), first);
  await rec.reload(); await rec.waitForSelector('#meetings .meeting');
  await rec.click('#meetings .meeting >> nth=0');
  await rec.waitForSelector('#view-delete, [id*=delete]', { state: 'attached' }).catch(() => {});
  const del = await rec.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Supprimer/.test(b.textContent) && !b.hidden && b.offsetParent)?.id || '');
  console.log('bouton supprimer trouvé', !!del);
  if (del) {
    await rec.click(`#${del}`);
    await rec.waitForFunction(() => document.querySelectorAll('#meetings .meeting').length === 1);
    console.log('confirmation : prévient pour le dépôt et les autres ordinateurs', /dépôt GitHub/.test(asked) && /autres ordinateurs/.test(asked));
    const { tombstones = {}, recMeetings } = await sw.evaluate(() => chrome.storage.local.get(['tombstones', 'recMeetings']));
    console.log('tombstone posée pour la réunion supprimée', Object.keys(tombstones).length === 1 && recMeetings.length === 1 && !(recMeetings[0].id in tombstones));
  }
  console.log('erreurs de page:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
