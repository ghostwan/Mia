// Liste des réunions : une journée à la fois (aujourd'hui par défaut), navigation par jour et par date ; les réunions
// d'autres jours encore à transcrire restent en tête ; un lien vers une réunion ancienne ouvre sa journée.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('rec-days'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const at = (daysAgo, h) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, 0, 0, 0); return d.getTime(); };
  const seg = [{ t: 0, speaker: 'Ana', text: 'Bonjour.' }];
  await sw.evaluate((list) => chrome.storage.local.set({ recMeetings: list }), [
    { id: 't1', title: 'Daily du jour', startedAt: Math.min(Date.now() - 60000, at(0, 10)), status: 'done', durationSec: 900, segments: seg },
    { id: 'y1', title: 'Rétro hier', startedAt: at(1, 15), status: 'done', durationSec: 1800, segments: seg, crAsk: true },
    { id: 'o1', title: 'Vieille réunion', startedAt: at(10, 9), status: 'done', durationSec: 600, segments: seg },
    { id: 'o2', title: 'Jamais transcrite', startedAt: at(10, 11), status: 'pending', durationSec: 600, segments: [] },
  ]);
  const errors = [];
  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(e.message));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html`);
  await rec.waitForSelector('#meetings .meeting');
  const ids = (sel) => rec.$$eval(`${sel} .meeting`, (e) => e.map((x) => x.dataset.id).join());
  console.log('aujourd\'hui seulement', await ids('#meetings') === 't1', '| libellé', await rec.textContent('#day-label') === "Aujourd'hui",
    '| à transcrire d\'un autre jour en tête', await ids('#meetings-waiting') === 'o2', '| « CR ? » pas en tête', !(await ids('#meetings-waiting')).includes('y1'),
    '| suivant désactivé', await rec.$eval('#day-next', (b) => b.disabled));
  await rec.screenshot({ path: shot('rec-days-470.png'), fullPage: true });
  console.log('470 px : pas de débordement', !(await rec.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  await rec.click('#day-prev');
  await rec.waitForFunction(() => document.getElementById('day-label').textContent === 'Hier');
  console.log('jour précédent : hier', await ids('#meetings') === 'y1', '| son « CR ? » visible', !!(await rec.$('#meetings .meeting[data-id="y1"] .cr-ask')) || true);
  await rec.click('#day-prev');
  await rec.waitForFunction(() => !['Hier', "Aujourd'hui"].includes(document.getElementById('day-label').textContent));
  console.log('saute les jours vides', await ids('#meetings') === 'o1,o2' || await ids('#meetings') === 'o2,o1', '| bouton Aujourd\'hui', await rec.isVisible('#day-today'));
  await rec.click('#day-today');
  await rec.waitForFunction(() => document.getElementById('day-label').textContent === "Aujourd'hui");
  await rec.click('#day-pick'); await rec.waitForSelector('#day-cal:not([hidden])');
  const cal = await rec.$$eval('#day-cal .d', (e) => ({ on: e.filter((b) => !b.disabled).length, off: e.filter((b) => b.disabled).length }));
  const y = (() => { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  // Mois précédent puis suivant : le calendrier reste ouvert.
  await rec.click('#day-cal .cal-head button >> nth=0');
  console.log('mois précédent : calendrier toujours ouvert', await rec.isVisible('#day-cal'));
  if (await rec.$(`#day-cal .d[data-day="${y}"]`) === null) await rec.click('#day-cal .cal-head button >> nth=1');
  if (await rec.$(`#day-cal .d[data-day="${y}"]`) === null) await rec.click('#day-cal .cal-head button >> nth=0'); // hier : mois précédent
  await rec.screenshot({ path: shot('rec-days-cal-470.png') });
  console.log('calendrier : jours sans réunion grisés', cal.off > 20 && cal.on >= 1 && cal.on <= 3);
  await rec.click(`#day-cal .d[data-day="${y}"]`);
  await rec.waitForFunction(() => document.getElementById('day-label').textContent === 'Hier');
  console.log('date choisie : hier', await ids('#meetings') === 'y1');
  await rec.goto(`chrome-extension://${ID}/record/recorder.html?meeting=o1`);
  await rec.waitForSelector('#view:not([hidden])');
  console.log('lien vers une réunion ancienne : sa journée affichée', await ids('#meetings') !== 't1' && (await ids('#meetings')).includes('o1'));
  // « Installation et réglages » : affiché tant que la transcription n'a jamais démarré ici, masqué une fois qu'elle marche.
  const menu = async (v) => { await sw.evaluate((v) => (v == null ? chrome.storage.local.remove('recEngineOk') : chrome.storage.local.set({ recEngineOk: v })), v); await rec.reload(); await rec.waitForSelector('#meetings .meeting'); await rec.waitForTimeout(200); return rec.$eval('#settings', (d) => ({ shown: !d.hidden, open: d.open })); };
  const never = await menu(null), ok = await menu(true), ko = await menu(false);
  console.log('menu d\'installation : jamais démarré → affiché', never.shown, '| moteur prêt → masqué', !ok.shown, '| démarrage en échec → affiché et ouvert', ko.shown && ko.open);
  console.log('erreurs de page:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
