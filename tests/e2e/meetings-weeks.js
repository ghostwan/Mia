// Mes réunions, semaines suivantes : lue dans Outlook par la fenêtre de Mia (illisible puis relue), en échec, vide, réaffichée à
// l'ouverture, gardée en entier.
const { chromium } = require('playwright');
const http = require('http'); const https = require('https');
const { EXT, ID, tmp, shot, certs, verify, same } = require('../lib');
const asks = []; let answer = () => '{"events":[]}';
// Faux Outlook : vue Semaine, une réunion par semaine, bouton « semaine suivante » (absent au début).
let button = false;
const outlook = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<!doctype html><title>Calendrier</title><h1></h1><main></main><button>Nouveau</button>${button ? '<button aria-label="Accéder à la semaine suivante" onclick="week++; setTimeout(draw, 300)">&gt;</button>' : ''}<script>
let week = 0; function draw() { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + week * 7 + 2);
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  document.querySelector('h1').textContent = day; document.querySelector('main').innerHTML = '<div role="button" aria-label="Atelier ' + week + ', 10:00 à 11:00, ' + day + ', Par Camille Martin, Occupé">Atelier ' + week + '</div>'; } draw();</script>`); });
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    asks.push(b); res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: answer() } }] })}\n\n`); res.end('data: [DONE]\n\n');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await new Promise((r) => outlook.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('meetings-weeks'), { channel: 'chromium', headless: true, viewport: { width: 470, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', `--host-resolver-rules=MAP outlook.office.com 127.0.0.1:${outlook.address().port}`, '--ignore-certificate-errors'] });
  ctx.setDefaultTimeout(15000);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const DAY = 86400000; const now = Date.now();
  const monday = new Date(now); monday.setHours(12, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const at = (week, day) => { const d = new Date(monday); d.setDate(d.getDate() + week * 7 + day); return d.getTime(); };
  await sw.evaluate(({ base, days, today }) => {
    const all = Object.fromEntries(days.map((t) => { const k = new Date(t).toDateString(); return [k, { source: 'onglet Outlook', day: k, at: Date.now(), pick: 'outlook',
      events: k === today ? [{ id: 'e1', subject: 'Point du jour', start: Date.now() + 60000, end: Date.now() + 1800000, attendees: ['Zoé Petit'], organizer: '', self: '', joinUrl: '', location: '', preview: '' }] : [] }]; }));
    const { [today]: dashboardAgenda, ...dashboardAgendaDays } = all;
    return chrome.storage.local.set({ dashboardAgenda, dashboardAgendaDays,
      settings: { provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock' }, experimental: { convFirst: true, dashboard: true }, dashboard: { source: 'outlook' } } });
  }, { base: `http://127.0.0.1:${server.address().port}/v1`, days: [0, 1, 2, 3, 4, 5, 6].map((d) => at(0, d)), today: new Date(now).toDateString() });

  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const url = `chrome-extension://${ID}/meetings/meetings.html`;
  const ready = () => p.waitForFunction(() => document.querySelector('.lrow') && !document.getElementById('refresh').disabled && !document.getElementById('progress').textContent);
  const titles = () => p.$$eval('.lrow .s', (l) => l.map((x) => x.textContent));
  const next = async () => { await p.click('#later'); await ready(); };
  await p.goto(url); await ready();

  // Outlook : lu dans la fenêtre de Mia, refermée ensuite. Semaine suivante hors d'atteinte : la page dit pourquoi, le bouton reste.
  const mine = await sw.evaluate(async () => (await chrome.windows.getAll()).map((w) => w.id).join());
  const alone = async () => mine === await sw.evaluate(async () => (await chrome.windows.getAll()).map((w) => w.id).join());
  await next();
  verify('Outlook illisible : dit pourquoi', /illisible pour la semaine du .*« semaine suivante » introuvable/.test(await p.textContent('#later-note')));
  verify('Outlook illisible : bouton gardé, semaine en cours affichée', await p.isVisible('#later') && (await titles()).includes('Point du jour'));
  same('Outlook illisible : aucun appel au modèle', asks.length, 0); verify('Outlook illisible : fenêtre refermée', await alone());
  for (const w of [380, 470]) {
    await p.setViewportSize({ width: w, height: 860 });
    verify(`${w} px : pas de débordement`, !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await p.screenshot({ path: shot(`meetings-weeks-${w}.png`) });
  }

  const read = (o) => p.evaluate(async (o) => {
    const d = await import('/lib/dashboard.js');
    const r = await d.weeksAgenda(o.dates, o.opts); return { ...r, events: r.events.map((e) => e.subject) };
  }, o);
  const none = await read({ dates: [at(0, 3), at(1, 3)], opts: { read: false } });
  same('unread : seulement la semaine inconnue', none.unread, [at(1, 3)]);

  button = true;
  answer = () => JSON.stringify({ events: [{ id: 'a1', subject: 'Atelier 1', start: new Date(at(1, 2)).toISOString(), end: new Date(at(1, 2) + 3600000).toISOString(), organizer: 'Camille Martin' }] });
  const seen = ctx.waitForEvent('page'); await p.click('#later'); const win = await seen;
  const shown = await p.evaluate(async () => { const all = await chrome.tabs.query({}); return { apart: all.find((t) => /outlook/.test(t.url || t.pendingUrl || ''))?.windowId !== all.find((t) => /meetings\.html/.test(t.url)).windowId }; });
  verify('Outlook : fenêtre à part', shown.apart);
  await ready();
  verify('Outlook : semaine suivante lue et affichée', (await titles()).includes('Atelier 1') && asks.length === 1 && asks[0].includes('Atelier 1') && !asks[0].includes('Atelier 0'), '| fenêtre refermée', win.isClosed() && await alone());

  // Semaines déjà lues : réaffichées à l'ouverture, sans relecture.
  await p.evaluate(async (weeks) => {
    const { dashboardAgendaDays } = await chrome.storage.local.get('dashboardAgendaDays');
    for (const [t, subject] of weeks) { const day = new Date(t).toDateString(); dashboardAgendaDays[day] = { source: 'Google Agenda', day, at: Date.now() - 5 * 3600000, pick: 'google', events: [{ id: subject, subject, start: t, end: t + 1800000, attendees: ['Zoé Petit'], organizer: '', self: '', joinUrl: '', location: '', preview: '' }] }; }
    await chrome.storage.local.set({ dashboardAgendaDays });
  }, [[at(1, 1), 'Semaine une'], [at(2, 6), 'Semaine deux']]);
  await p.reload(); await ready();
  same('ouverture : semaines déjà lues affichées', (await titles()).slice(-3), ['Semaine une', 'Atelier 1', 'Semaine deux']);
  verify('ouverture : rien de plus à charger, sans modèle', await p.isHidden('#later') && asks.length === 1);

  // Garde : la deuxième semaine suivante entière, quel que soit le jour ; pas au-delà.
  const kept = await p.evaluate(async ([a, b, m]) => {
    const { keepsDay } = await import('/lib/sync.js'); const k = (t) => new Date(t).toDateString();
    return [keepsDay(k(a), m), keepsDay(k(b), m), keepsDay(k(m - 16 * 86400000), m), keepsDay(k(m - 13 * 86400000), m)];
  }, [at(2, 6), at(3, 1), at(0, 0)]);
  same('jours gardés', kept, [true, false, false, true]);
  // Microsoft 365 (Graph simulé) : semaine en échec, relue au clic suivant, puis une semaine sans réunion.
  let broken = true;
  await ctx.route('https://graph.microsoft.com/**', (r) => {
    const u = new URL(r.request().url()); const from = Date.parse(u.searchParams.get('startDateTime') || '');
    if (!u.pathname.endsWith('/calendarView')) return r.fulfill({ json: {} });
    const week = Math.round((from - at(0, 0)) / (7 * DAY));
    if (week === 1 && broken) return r.fulfill({ status: 503, json: { error: { message: 'PANNE' } } });
    const ev = (id, t) => ({ id, subject: id, start: { dateTime: new Date(t).toISOString() }, end: { dateTime: new Date(t + 1800000).toISOString() }, attendees: [{ emailAddress: { name: 'Zoé Petit', address: 'z@exemple.test' } }] });
    return r.fulfill({ json: { value: week === 0 ? [ev('Graph zéro', now + 60000)] : week === 1 ? [ev('Graph un', at(1, 2))] : [] } });
  });
  await p.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.remove(['dashboardAgenda', 'dashboardAgendaDays']);
    await chrome.storage.local.set({ m365Auth: { accessToken: 'x', refreshToken: 'x', expiresAt: Date.now() + 3600000 }, settings: { ...settings, dashboard: { source: 'm365' } } });
  });
  await p.reload(); await ready(); await next();
  verify('échec : semaine et raison près du bouton, qui reste', /illisible pour la semaine du .*PANNE/.test(await p.textContent('#later-note')) && await p.isVisible('#later') && (await titles()).includes('Graph zéro'));
  broken = false; await next();
  verify('nouvel essai : semaine affichée, message retiré', (await titles()).includes('Graph un') && await p.isHidden('#later-note'));
  await next();
  verify('semaine vide : dite, plus de bouton', /Aucune réunion dans la semaine du/.test(await p.textContent('#later-note')) && await p.isHidden('#later'));
  same('erreurs de page', errors, []);
  await ctx.close(); server.close(); outlook.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
