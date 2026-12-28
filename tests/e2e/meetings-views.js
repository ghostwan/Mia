// Mes réunions, une seule page pour Mia normale et « Tout en conversation » : passage du fil au jour par jour (vue retenue),
// semaines passées et à venir dans les deux vues, salle dans le fil, ancienne adresse du tableau de bord. Seul le clic sur
// une réunion change avec le mode : la fiche, ou la conversation.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot, verify, same, waitFor } = require('../lib');
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Fiche : points à aborder.' } }] })}\n\n`); res.end('data: [DONE]\n\n');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('meetings-views'), { channel: 'chromium', headless: true, viewport: { width: 470, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  ctx.setDefaultTimeout(15000);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  // Trois semaines d'agenda en cache (la précédente, celle en cours, la suivante) : une réunion il y a sept jours, une dans 40 minutes, une dans sept jours.
  const seed = (talk) => sw.evaluate(({ base, talk }) => {
    const now = Date.now(); const MIN = 60000; const DAY = 86400000;
    const ev = (id, subject, start, location = '') => ({ id, subject, start, end: start + 30 * MIN, attendees: ['Zoé Petit', 'Paul Durand'], organizer: 'Paul Durand', self: '', joinUrl: '', location, preview: '' });
    const at10 = (d) => { const t = new Date(now + d * DAY); t.setHours(10, 0, 0, 0); return t.getTime(); };
    const monday = new Date(now); monday.setHours(12, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - 7);
    const events = [ev('p1', 'Revue passée', at10(-7), 'Salle Annapurna'), ev('e1', 'Point produit', now + 40 * MIN, 'Salle Everest'), ev('f1', 'Atelier futur', at10(7))];
    const days = {};
    for (let i = 0; i < 21; i++) { const d = new Date(monday); d.setDate(d.getDate() + i); const k = d.toDateString(); days[k] = { source: 'Google Agenda', day: k, at: now, pick: 'auto', events: events.filter((e) => new Date(e.start).toDateString() === k) }; }
    const today = new Date(now).toDateString(); const { [today]: dashboardAgenda, ...dashboardAgendaDays } = days;
    return chrome.storage.local.set({ dashboardAgenda, dashboardAgendaDays,
      settings: { provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock' }, experimental: { dashboard: true, convFirst: talk }, dashboard: { autoOpen: false, notify: false } } });
  }, { base, talk });
  const errors = [];
  const url = `chrome-extension://${ID}/meetings/meetings.html`;
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const idle = () => p.waitForFunction(() => !document.getElementById('refresh').disabled && !document.getElementById('progress').textContent && !document.querySelector('#source .loading, #events .loading'));
  const view = () => p.evaluate(() => [...document.querySelectorAll('#views button')].filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.view).join());
  const dayRows = () => p.$$eval('#events .event .s', (l) => l.map((x) => x.textContent));
  const lineRows = () => p.$$eval('.lrow .s', (l) => l.map((x) => x.textContent));
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  // ----- Mia normale -----
  await seed(false);
  await p.goto(url); await p.waitForSelector('#events .event'); await idle();
  verify('normal : jour par jour par défaut, sous l’intitulé « mes réunions »', (await view()) === 'day' && /mes réunions/.test(await p.textContent('.brand')) && (await p.title()) === 'Mia — mes réunions');
  same('normal, jour : réunions du jour', await dayRows(), ['Point produit']);
  // Semaines suivante et précédente, par les flèches.
  const num = async () => +(await p.textContent('#week-num')).slice(1);
  const n0 = await num();
  await p.click('#week-next'); await p.waitForFunction(() => document.querySelector('#events .event .s')?.textContent === 'Atelier futur');
  verify('jour : semaine suivante par la flèche', /view=day&day=\d{4}-\d\d-\d\d/.test(p.url()) && (await num()) !== n0, await num());
  await p.click('#week-prev'); await p.click('#week-prev'); await p.waitForFunction(() => document.querySelector('#events .event .s')?.textContent === 'Revue passée');
  verify('jour : semaine précédente par la flèche', (await p.textContent('#day-title')) !== "Aujourd'hui");
  await p.click('#week-next'); await p.waitForFunction(() => document.querySelector('#events .event .s')?.textContent === 'Point produit');
  same('jour : retour à la semaine en cours', [await num(), await p.textContent('#day-title')], [n0, "Aujourd'hui"]);
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 760 }); verify(`jour ${w} px : pas de débordement`, await fits()); await p.screenshot({ path: shot(`meetings-views-jour-${w}.png`) }); }
  await p.setViewportSize({ width: 380, height: 760 });
  same('en-tête à 380 px : « Enregistrer une réunion », sur une ligne, Actualiser en icône', await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return [document.getElementById('record').textContent, r('.brand').height < 40, r('#record').right <= innerWidth, getComputedStyle(document.querySelector('#refresh .lbl')).display, document.getElementById('refresh').getAttribute('aria-label')]; }), ['Enregistrer une réunion', true, true, 'none', 'Actualiser']);
  await p.setViewportSize({ width: 470, height: 760 });

  // Passage au fil : vue retenue, salle affichée, semaine précédente à la demande.
  await p.click('#views [data-view="line"]'); await p.waitForSelector('.lrow.next'); await idle();
  verify('fil : affiché à la place du jour par jour', (await view()) === 'line' && await p.isHidden('#day') && /view=line/.test(p.url()));
  same('fil : semaine en cours et suivante', await lineRows(), ['Point produit', 'Atelier futur']);
  same('fil : salle à côté des personnes', await p.$eval('.lrow.next .meta', (m) => [m.querySelector('.room').textContent, m.querySelector('.who').textContent]), ['Salle Everest', 'Zoé Petit, Paul Durand']);
  verify('fil : pas de salle quand l’agenda n’en donne pas', !(await p.$$eval('.lrow', (l) => l.at(-1).querySelector('.room'))));
  await waitFor(p, async () => (await chrome.storage.local.get('settings')).settings.dashboard.view === 'line');
  await p.click('#older'); await p.waitForFunction(() => document.querySelectorAll('.lrow').length === 3);
  same('fil : semaine précédente lue dans l’agenda en cache', [(await lineRows())[0], await p.$eval('.lweek', (x) => x.firstChild.textContent)], ['Revue passée', 'Semaine dernière']);
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 760 }); verify(`fil ${w} px : pas de débordement`, await fits()); await p.screenshot({ path: shot(`meetings-views-fil-${w}.png`) }); }

  // Clic sur une réunion : sa fiche, dans le même onglet.
  await p.click('.lrow.next'); await p.waitForFunction(() => document.getElementById('m-subject')?.textContent === 'Point produit');
  verify('normal, fil : le clic ouvre la fiche', /meetings\/meetings\.html\?event=e1$/.test(p.url()) && await p.isHidden('#views') && await p.isHidden('#line-view'));
  await p.waitForFunction(() => /points à aborder/.test(document.getElementById('m-prep').textContent));
  await p.click('#to-day'); await p.waitForSelector('#events .event');
  verify('fiche : retour au jour par jour', (await view()) === 'day');
  await p.click('#events .event'); await p.waitForFunction(() => document.getElementById('m-subject')?.textContent === 'Point produit');
  verify('normal, jour : le clic ouvre la fiche', /\?event=e1$/.test(p.url()));
  // Réouverture : la dernière vue choisie. Ancienne adresse du tableau de bord : le jour par jour, sur le jour demandé.
  await p.goto(url); await p.waitForSelector('.lrow.next');
  verify('réouverture : dernière vue choisie (fil)', (await view()) === 'line');
  await p.goto(`chrome-extension://${ID}/dashboard/dashboard.html`); await p.waitForSelector('#events .event');
  verify('ancienne adresse du tableau de bord : jour par jour de Mes réunions', /meetings\/meetings\.html\?view=day$/.test(p.url()) && (await view()) === 'day');

  // ----- Tout en conversation : même page, mêmes vues ; le clic ouvre la conversation de la réunion -----
  await p.goto('about:blank'); await seed(true); // la page ouverte se rechargerait d'elle-même au changement de mode
  await p.goto(url); await p.waitForSelector('.lrow.next'); await idle();
  verify('conversation : fil par défaut, jour par jour disponible', (await view()) === 'line' && await p.isVisible('#views [data-view="day"]'));
  const talkOpen = async (selector) => {
    const [conv] = await Promise.all([ctx.waitForEvent('page'), p.click(selector)]);
    const ok = conv.url().includes('sidepanel/sidepanel.html') && !/\?event=/.test(p.url()); await conv.close(); return ok;
  };
  verify('conversation, fil : le clic ouvre la conversation, pas la fiche', await talkOpen('.lrow.next'));
  await p.click('#views [data-view="day"]'); await p.waitForSelector('#events .event'); await idle();
  verify('conversation, jour : le clic ouvre la conversation, pas la fiche', await talkOpen('#events .event'));
  verify('aucune erreur de page', !errors.length, errors.join(' | '));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
