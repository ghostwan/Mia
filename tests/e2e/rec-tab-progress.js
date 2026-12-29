// Avancement d'une transcription sur l'onglet (à l'essai) : anneau et pourcentage après coup et après « Terminer », point rouge
// pendant l'enregistrement, page rendue telle quelle à la fin ; cadre d'une conversation ; interrupteur coupé ; onglet gardé éveillé.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, shot, todayAgo, withTodayAgo, verify, same } = require('../lib');

(async () => {
  const profile = tmp('rec-tab');
  const reply = path.join(tmp('rec-tab-gate'), 'rend'); // absent : le moteur ne rend aucun morceau
  const launcher = path.join(tmp('launcher'), 'host-tab.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_REPLY_GATE='${reply}'\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  ctx.setDefaultTimeout(20000);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw);
  await sw.evaluate(() => chrome.storage.local.set({
    settings: { experimental: { trial: true } }, recSettings: { deferred: false, voices: false },
    recMeetings: ['m1', 'm2', 'm3'].map((id, i) => ({ id, title: id, status: 'pending', segments: [], startedAt: todayAgo((i + 1) * 3600000), durationSec: 90 })),
  }));
  await sw.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('mia-record-audio', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
    open.onsuccess = () => {
      const tx = open.result.transaction('chunks', 'readwrite');
      for (const meetingId of ['m1', 'm2', 'm3']) for (const t of [0, 30, 60, 90]) tx.objectStore('chunks').add({ meetingId, t, speaker: '', clicked: false, wav: new Uint8Array(44 + 32000), done: false });
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  const errors = [];
  const URL_ = (p) => `chrome-extension://${ID}/${p}`;
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(URL_(url)); return p; };
  const icon = (p) => p.$eval('link[rel="icon"]', (l) => l.getAttribute('href'));
  const discardable = (p) => p.evaluate(async () => (await chrome.tabs.getCurrent()).autoDiscardable);
  const titled = (p, start) => p.waitForFunction((s) => document.title.startsWith(s), start);
  const REC = '../icons/pages/recorder.svg'; const NAME = 'Mia — enregistrement de réunion';

  // ----- Après coup : 0 %, chaque morceau, puis la page telle quelle.
  const p = await open('record/recorder.html?meeting=m1');
  await p.waitForSelector('#view-transcribe:not([hidden])');
  same('au repos : icône et titre de la page', [await p.title(), await icon(p), await discardable(p)], [NAME, REC, true]);
  await p.evaluate(() => { window.seen = []; new MutationObserver(() => window.seen.push(document.title)).observe(document.querySelector('title'), { childList: true }); });
  await p.click('#view-transcribe'); await titled(p, '0 % · ');
  await p.waitForFunction(async () => !(await chrome.tabs.getCurrent()).autoDiscardable);
  verify('en cours : anneau', (await icon(p)).startsWith('data:image/svg+xml'), '| onglet gardé éveillé', !(await discardable(p)));
  fs.writeFileSync(reply, '');
  await p.waitForFunction((t) => document.title === t, NAME);
  same('chaque morceau avance le titre', [...new Set(await p.evaluate(() => window.seen))].map((t) => t.split(' · ')[0]), ['0 %', '25 %', '50 %', '75 %', '99 %', NAME]);
  await p.waitForFunction(async () => (await chrome.tabs.getCurrent()).autoDiscardable);
  verify('fin : icône rendue', (await icon(p)) === REC);

  // ----- Enregistrement : point rouge, pause, puis avancement après « Terminer ».
  fs.rmSync(reply);
  const r = await open('record/recorder.html');
  await r.click('#rec-start'); await r.waitForSelector('#rec-live:not([hidden])');
  const on = decodeURIComponent(await icon(r));
  verify('enregistrement : point rouge, titre inchangé', on.includes('#e03131') && (await r.title()) === NAME);
  await r.waitForFunction(() => Number(document.getElementById('rec-clock').textContent.split(':')[1]) >= 3);
  await r.click('#rec-pause'); verify('pause : point gris', !decodeURIComponent(await icon(r)).includes('#e03131')); await r.click('#rec-pause');
  await r.click('#rec-stop'); await titled(r, '0 % · ');
  fs.writeFileSync(reply, '');
  await r.waitForFunction((t) => document.title === t, NAME);
  verify('terminé : icône rendue', (await icon(r)) === REC);

  // ----- Cadre d'une conversation : c'est l'onglet qui est marqué, et il garde ce que la page a changé entre-temps.
  fs.rmSync(reply);
  const host = await open('changelog/changelog.html');
  await host.evaluate(() => { document.title = 'Bascule — Mia'; if (!document.querySelector('link[rel="icon"]')) document.head.append(Object.assign(document.createElement('link'), { rel: 'icon' })); document.querySelector('link[rel="icon"]').setAttribute('href', '../icons/icon48.png');
    document.body.replaceChildren(Object.assign(document.createElement('iframe'), { src: '/record/recorder.html?embed=1&dock=c1&meeting=m2', width: 460, height: 600 })); });
  const f = await (await host.waitForSelector('iframe')).contentFrame();
  await f.click('#view-transcribe'); await titled(host, '0 % · Bascule');
  await host.evaluate(() => { document.title = 'Autre — Mia'; document.querySelector('link[rel="icon"]').setAttribute('href', '../icons/icon128.png'); });
  await titled(host, '0 % · Autre'); verify('conversation : icône de l’avancement gardée', (await icon(host)).startsWith('data:'));
  await host.evaluate(() => document.querySelector('iframe').remove());
  same('cadre retiré : titre et icône de la page', [await host.title(), await icon(host)], ['Autre — Mia', '../icons/icon128.png']);

  // ----- Interrupteur coupé en cours de route : la page reprend son aspect, l'onglet reste éveillé.
  const c = await open('record/recorder.html?meeting=m3');
  await c.click('#view-transcribe'); await titled(c, '0 % · ');
  await c.evaluate(async () => { const { saveSettings } = await import('/lib/storage.js'); await saveSettings({ experimental: { trial: false } }); });
  await c.waitForFunction((t) => document.title === t, NAME);
  verify('coupé : icône rendue', (await icon(c)) === REC, '| toujours éveillé', !(await discardable(c)));

  // Planche des icônes à 16 px, sur barre claire et sombre.
  const s = await ctx.newPage(); await s.goto(URL_('changelog/changelog.html'));
  await s.evaluate(async () => {
    const { tabLook } = await import('/lib/tabprogress.js');
    const looks = [{ rec: 'on' }, { rec: 'paused' }, ...[0, 10, 25, 50, 75, 100].map((done) => ({ done, total: 100 }))];
    document.body.replaceChildren(...['#dee1e6', '#202124'].map((bg) => { const d = document.createElement('div'); d.style.cssText = `background:${bg};padding:12px;display:flex;gap:14px;align-items:center`;
      for (const size of [16, 48]) for (const l of looks) d.append(Object.assign(new Image(), { src: tabLook(l).icon, width: size, height: size })); return d; }));
  });
  await s.locator('div').first().waitFor(); await s.screenshot({ path: shot('tab-progress.png'), clip: { x: 0, y: 0, width: 850, height: 160 } });

  verify('aucune erreur de page', errors.length === 0, errors.join(' ; '));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
