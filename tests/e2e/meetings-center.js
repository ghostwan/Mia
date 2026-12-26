// Mes réunions, ouverture : la page se place sur la réunion en cours, sinon sur la prochaine, au milieu de la fenêtre ; le
// défilement reste libre ensuite (plus de replacement), et « Maintenant » y ramène. Passé : la semaine en cours seulement.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('meetings-center'), { channel: 'chromium', headless: true, viewport: { width: 470, height: 700 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  ctx.setDefaultTimeout(15000);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const seed = (live) => sw.evaluate(({ live }) => {
    const now = Date.now(); const MIN = 60000; const DAY = 86400000;
    const ev = (id, subject, start) => ({ id, subject, start, end: start + 30 * MIN, attendees: ['Zoé Petit'], organizer: '', self: '', joinUrl: '', location: '', preview: '' });
    const day = (t, events) => ({ source: 'Google Agenda', events, day: new Date(t).toDateString(), at: Date.now(), pick: 'auto' });
    return chrome.storage.local.set({
      settings: { provider: 'custom', custom: { baseUrl: 'http://127.0.0.1:9/v1' }, model: { custom: 'mock' }, experimental: { convFirst: true, dashboard: true } },
      dashboardAgenda: day(now, [...(live ? [ev('e0', 'En cours', now - 10 * MIN)] : []), ev('e1', 'Prochaine', now + 40 * MIN)]),
      dashboardAgendaDays: Object.fromEntries([1, 2, 3].map((d) => [new Date(now + d * DAY).toDateString(), day(now + d * DAY, [0, 1, 2, 3].map((i) => ev(`f${d}${i}`, `Future ${d}.${i}`, now + d * DAY + i * 45 * MIN)))])),
      recMeetings: Array.from({ length: 90 }, (_, i) => ({ id: `m${i}`, title: `Passée ${i}`, startedAt: now - (i + 1) * DAY / 2, durationSec: 1800, status: 'done', segments: [{ t: 0, speaker: 'Zoé', text: 'x' }] })),
    });
  }, { live });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const ready = () => p.waitForFunction(() => document.querySelector('.lrow.next') && !document.getElementById('refresh').disabled && !document.getElementById('progress').textContent);
  // Écart entre le milieu de la carte et celui de la fenêtre.
  const off = (title) => p.evaluate((title) => { const r = [...document.querySelectorAll('.lrow')].find((x) => x.querySelector('.s').textContent === title).getBoundingClientRect(); return Math.round(Math.abs((r.top + r.bottom) / 2 - innerHeight / 2)); }, title);
  const open = async (live) => { await seed(live); await p.goto(`chrome-extension://${ID}/meetings/meetings.html`); await ready(); };

  await open(false);
  verify('ouverture : prochaine réunion au milieu de la fenêtre', (await off('Prochaine')) <= 2, await off('Prochaine'));
  verify('ouverture : d’autres réunions au-dessous', await p.evaluate(() => document.documentElement.scrollHeight - scrollY - innerHeight > 300));
  // Passé : la semaine en cours seulement ; les semaines d'avant attendent « Réunions plus anciennes ».
  const monday = await p.evaluate(() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); });
  const starts = () => p.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); const by = Object.fromEntries(recMeetings.map((m) => [m.title, m.startedAt])); return [...document.querySelectorAll('.lrow.past .s')].map((x) => by[x.textContent]).filter(Boolean); });
  const first = await starts();
  verify('ouverture : aucune réunion des semaines précédentes', first.every((t) => t >= monday) && await p.isVisible('#older'), first.length);
  await p.screenshot({ path: shot('meetings-center-470.png') });

  // Défilement libre : un nouveau rendu (réunion ajoutée) ne ramène pas la page.
  const y0 = await p.evaluate(() => scrollY);
  await p.mouse.move(200, 400); await p.mouse.wheel(0, 300);
  await p.waitForFunction((y0) => scrollY >= y0 + 250, y0);
  await sw.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); recMeetings.push({ id: 'mx', title: 'Passée de plus', startedAt: Date.now() - 3600000, durationSec: 600, status: 'done', segments: [{ t: 0, speaker: 'Zoé', text: 'x' }] }); await chrome.storage.local.set({ recMeetings }); });
  await p.waitForFunction(() => [...document.querySelectorAll('.lrow .s')].some((x) => x.textContent === 'Passée de plus'));
  verify('défilement libre : la page ne se replace pas seule', (await off('Prochaine')) > 200, await off('Prochaine'));
  await p.click('#older');
  const more = await starts();
  verify('« plus anciennes » : quatre semaines de plus, sans ramener la page', more.length > first.length && more.some((t) => t < monday) && more.every((t) => t >= monday - 28 * 86400000) && (await off('Prochaine')) > 200, more.length);
  await p.click('#go-now'); await p.waitForFunction(() => { const r = document.querySelector('.lrow.next').getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - innerHeight / 2) <= 2; });
  verify('« Maintenant » : retour sur la prochaine réunion', (await off('Prochaine')) <= 2);

  // Une réunion en cours passe avant la prochaine.
  await open(true);
  verify('ouverture : réunion en cours au milieu de la fenêtre', (await off('En cours')) <= 2, await off('En cours'));
  await p.setViewportSize({ width: 380, height: 700 }); await p.screenshot({ path: shot('meetings-center-380.png') });
  verify('380 px : pas de débordement', !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  verify('aucune erreur de page', !errors.length, errors.join(' | '));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
