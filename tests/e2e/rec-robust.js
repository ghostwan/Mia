// L'enregistreur ne perd rien : deux pages ouvertes en même temps, disque plein, double-clic sur « Enregistrer », micro débranché.
const { chromium } = require('playwright');
const { EXT, ID, tmp, verify, waitFor } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('recrobust'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const day = Date.now() - 1000;
  await sw.evaluate((day) => chrome.storage.local.set({ recSettings: { tab: false }, recMeetings: [{ id: 'old', title: 'Ancienne', status: 'done', segments: [{ t: 0, speaker: 'Ana', text: 'Bonjour' }], startedAt: day, durationSec: 60 }] }), day);
  const meetings = () => sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings);
  const open = async () => {
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      window.mics = [];
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => { if (window.noMic) throw new Error('aucun micro'); await new Promise((r) => setTimeout(r, 200)); const s = await real(c); window.mics.push(s); return s; };
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...a) { if (window.full) throw new DOMException('plein', 'QuotaExceededError'); return add.apply(this, a); };
    });
    await p.goto(`chrome-extension://${ID}/record/recorder.html`);
    await p.waitForSelector('#meetings .meeting');
    return p;
  };
  const stored = (p) => p.evaluate(() => new Promise((res) => { const o = indexedDB.open('mia-record-audio', 1); o.onsuccess = () => { const r = o.result.transaction('chunks').objectStore('chunks').count(); r.onsuccess = () => { o.result.close(); res(r.result); }; }; }));

  // Double-clic : une seule capture.
  const a = await open();
  await a.evaluate(() => { document.getElementById('rec-start').click(); document.getElementById('rec-start').click(); });
  await waitFor(a, async () => (await chrome.storage.local.get('recMeetings')).recMeetings.length === 2);
  await a.waitForTimeout(400);
  verify('double-clic : un seul micro ouvert', (await a.evaluate(() => window.mics.length)) === 1, '| une seule réunion créée', (await meetings()).length === 2);

  // Une autre page de l'enregistreur modifie une réunion : l'enregistrement en cours reste, la modification aussi.
  const b = await open();
  await b.bringToFront();
  const rec = (await meetings()).find((m) => m.id !== 'old').id;
  await sw.evaluate(async (id) => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); const m = recMeetings.find((x) => x.id === id); m.notes = [{ text: 'précision du chat', at: 5 }]; m.updatedAt = Date.now() + 1; await chrome.storage.local.set({ recMeetings }); }, rec);
  await a.waitForTimeout(300);

  // Disque plein pendant la réunion : dit, gardé en mémoire, puis rangé quand la place revient.
  await a.bringToFront();
  await a.evaluate(() => { window.full = true; });
  await a.waitForFunction(() => /Plus de place/.test(document.getElementById('rec-error').textContent), null, { timeout: 40000 });
  verify('disque plein : dit tout de suite', true);
  const before = await stored(a);
  await a.evaluate(() => { window.full = false; });
  await a.waitForFunction(() => document.getElementById('rec-error').hidden, null, { timeout: 40000 });
  verify('   place revenue : le son gardé en mémoire est rangé', (await stored(a)) >= before + 2);

  // Micro débranché : l'enregistrement reprend avec un autre, puis s'arrête en le disant s'il n'y en a plus.
  const unplug = () => a.evaluate(() => { const t = window.mics.at(-1).getAudioTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); });
  await unplug();
  await a.waitForFunction(() => /continue avec le micro disponible/.test(document.getElementById('rec-status').textContent));
  verify('micro débranché : repris avec un autre', (await a.evaluate(() => window.mics.length)) === 2);
  await a.evaluate(() => { window.noMic = true; }); await unplug();
  await a.waitForFunction(() => /micro s’est coupé/.test(document.getElementById('rec-error').textContent));
  const end = await meetings();
  const m = end.find((x) => x.id === rec);
  verify('   plus aucun micro : arrêté et dit, son gardé', m?.status === 'pending' && m.durationSec > 0, '| précision du chat gardée', m?.notes?.[0]?.text === 'précision du chat', '| autre réunion intacte', end.some((x) => x.id === 'old' && x.segments.length === 1));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
