// Tableau de bord (expérimental) : agenda lu dans un onglet Outlook ouvert (faux), onglet sur mesure ouvert
// avant la réunion importante (une seule fois), participants « Prénom Nom », fiche de préparation, module de
// transcription pré-rempli ; liste du jour (fiches consultables à l'avance) ; ouverture automatique optionnelle ;
// autre jour de la semaine (barre des jours, adresse ?day=, onglet de réunion de ce jour) ;
// source Google indisponible signalée ; rien quand la fonction est désactivée.
const { chromium } = require('playwright'); const https = require('https'); const http = require('http');
const { EXT, ID, tmp, shot, certs, verify, same } = require('../lib');

const calls = [];
let slow = 0; let failAgenda = false; // délai de la lecture de l'agenda, pour voir l'animation d'attente
const sse = (res, t) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`); res.end('data: [DONE]\n\n'); };
const T0 = Date.now(); // heure de référence fixe : le faux libellé Outlook et les réunions du modèle gardent la même heure
const e1 = new Date(T0 + 10 * 60000); const e1hm = e1.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false }); const e1dd = String(e1.getDate()).padStart(2, '0');
const at = (min) => new Date(T0 + min * 60000).toISOString();
// Un autre jour de la semaine en cours (lundi, ou mardi si l'on est lundi), à 10 h locale.
const monday = new Date(); monday.setHours(10, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
const other = new Date(monday); if (other.toDateString() === new Date().toDateString()) other.setDate(other.getDate() + 1);
const otherKey = `${other.getFullYear()}-${String(other.getMonth() + 1).padStart(2, '0')}-${String(other.getDate()).padStart(2, '0')}`;
const model = http.createServer((q, r) => { let b = ''; q.on('data', (c) => b += c); q.on('end', () => {
  if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[{"id":"mock"}]}'); }
  const body = JSON.parse(b); calls.push(body);
  const all = body.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  if (all.includes('<calendrier>') && failAgenda) return sse(r, 'Je ne peux pas lire ce calendrier.');
  // Une seule lecture pour la semaine : réunions d'aujourd'hui et d'un autre jour.
  if (all.includes('<calendrier>')) {
    return setTimeout(() => sse(r, '```json\n' + JSON.stringify({ events: [
      { id: 'e1', subject: 'Point roadmap avec le produit', start: at(10), end: at(70), organizer: 'Durand, Paul', attendees: ['Martin, Camille', 'Durand, Paul'], joinUrl: 'https://teams.exemple.test/j/1', location: 'Salle Everest; Réunion Microsoft Teams', preview: 'Ordre du jour : MARQUEUR_ODJ' },
      { id: 'e2', subject: 'Déjeuner équipe', start: at(12), end: at(60), attendees: ['Camille Martin'] },
      { id: 'e3', subject: 'Focus', start: at(5), end: at(30), attendees: [] },
      { id: 'w1', subject: 'Revue hebdo', start: other.toISOString(), end: new Date(+other + 3600000).toISOString(), attendees: ['Camille Martin'] },
    ] }) + '\n```'), slow);
  }
  if (all.includes('<evenement>')) return sse(r, '{"attendees":["Alice Dupont","Bob Martin"]}');
  if (all.includes('Tu prépares une fiche')) return sse(r, '### Objectif\n- OBJECTIF_TEST');
  sse(r, 'ok');
}); });
const cal = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>Calendrier - Outlook</title><main>Point roadmap avec le produit · Déjeuner équipe · Focus
<button aria-label="Point roadmap avec le produit, ${e1hm} à 23:59, Lundi ${e1dd} novembre 2026, Salle Everest, Par Paul Durand, Busy" onclick="const b=document.createElement('button');b.setAttribute('aria-label','Afficher l\\'événement');b.onclick=()=>{document.body.append(Object.assign(document.createElement('section'),{innerHTML:'Participants : Alice Dupont, Bob Martin <a href=https://teams.microsoft.com/l/meetup-join/19%3aOUTLOOK/0>Rejoindre</a>'}))};document.body.append(b)">x</button></main>`); });

(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${model.address().port}`;
  await new Promise((r) => cal.listen(8444, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('dashboard'), { channel: 'chromium', headless: true, viewport: { width: 1100, height: 1300 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP outlook.office.com 127.0.0.1:8444, MAP teams.microsoft.com 127.0.0.1:8444', '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const settings = { provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock' }, userName: 'Erwan' };
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  const errors = [];
  const outlook = await ctx.newPage(); await outlook.goto('https://outlook.office.com/calendar/view/day');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const due = () => ext.evaluate(async () => (await (await import('/lib/dashboard.js')).openDueMeetings()).map((d) => `${d.event.id}${d.opened ? '' : ':fermé'}`));

  verify('désactivé: aucun onglet', (await due()).length === 0, '| aucun appel au modèle', calls.length === 0);
  // Par saveSettings, comme les réglages : la page des options, à peine ouverte, écrit encore ses combinaisons de transcription.
  await ext.evaluate(async () => (await import('/lib/storage.js')).saveSettings({ experimental: { dashboard: true } }));
  const first = await due();
  // Échec : l'état de l'agenda, sinon rien ne dit pourquoi aucun onglet ne s'ouvre.
  if (JSON.stringify(first) !== '["e1"]') console.log('DIAGNOSTIC', JSON.stringify({ first, calls: calls.length, ms: Date.now() - T0, ...(await sw.evaluate(async () => ({ ...(await chrome.storage.local.get(['settings', 'dashboardAgenda', 'dashboardOpened'])), tabs: (await chrome.tabs.query({})).map((t) => `${t.status} ${t.url}`) }))) }));
  verify('activé: réunion importante seule', JSON.stringify(first) === '["e1"]');
  const sheet = () => ctx.pages().find((x) => /meetings\.html\?event=/.test(x.url()));
  for (let i = 0; i < 50 && !sheet(); i++) await ext.waitForTimeout(100);
  const page = sheet(); page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForLoadState();
  verify('   onglet sur mesure:', page.url().endsWith('meetings/meetings.html?event=e1'));
  verify('   une seule fois:', (await due()).length === 0, '| agenda gardé en cache (un seul appel)', calls.filter((c) => JSON.stringify(c).includes('<calendrier>')).length === 1);

  await page.waitForFunction(() => /OBJECTIF_TEST/.test(document.getElementById('m-prep').textContent));
  const info = await page.evaluate(() => ({
    subject: document.getElementById('m-subject').textContent, people: [...document.querySelectorAll('#m-people span')].map((s) => s.textContent),
    join: document.getElementById('m-join').href, countdown: document.getElementById('m-countdown').textContent, desc: document.getElementById('m-desc').textContent,
    meta: document.getElementById('m-meta').textContent,
  }));
  verify('   infos:', info.subject === 'Point roadmap avec le produit', '| participants', info.people.join() === 'Erwan,Camille Martin,Paul Durand', '| rejoindre', info.join === 'https://teams.exemple.test/j/1',
    '| compte à rebours', /dans (9|10) min/.test(info.countdown), '| description', info.desc.includes('MARQUEUR_ODJ'), '| organisateur', info.meta.includes('Paul Durand'));
  const prepCall = calls.find((c) => JSON.stringify(c).includes('Tu prépares une fiche'));
  verify('   fiche: participants transmis au modèle', JSON.stringify(prepCall).includes('Camille Martin'));

  // Module de transcription intégré, pré-rempli.
  const frame = page.frames().find((f) => f.url().includes('record/recorder.html'));
  await frame.waitForFunction(() => document.getElementById('rec-title').value && document.getElementById('people').value);
  const rec = await frame.evaluate(() => ({ title: document.getElementById('rec-title').value, people: document.getElementById('people').value, embed: document.body.classList.contains('embed'), list: getComputedStyle(document.getElementById('meetings').closest('section')).display }));
  verify('transcription: titre', rec.title === 'Point roadmap avec le produit', '| participants', rec.people === 'Erwan\nCamille\nPaul', '| affichage intégré', rec.embed && rec.list === 'none');
  await page.screenshot({ path: shot('dashboard-meeting.png'), fullPage: true });

  // Liste du jour.
  const day = await ctx.newPage(); day.on('pageerror', (e) => errors.push(e.message));
  await day.goto(`chrome-extension://${ID}/dashboard/dashboard.html`);
  await day.waitForSelector('#events .event');
  const rows = await day.$$eval('#events .event', (e) => e.map((x) => `${x.querySelector('.s').textContent}=${x.querySelector('.badge').textContent}`));
  same('liste du jour', rows, ['Focus=ignorée', 'Point roadmap avec le produit=fiche prête', 'Déjeuner équipe=ignorée']); same('   source', await day.textContent('#source'), 'Source : onglet Outlook');
  verify('   fiche consultable avant la réunion:', rows.includes('Point roadmap avec le produit=fiche prête'));
  same('   salle sur la carte', await day.$$eval('#events .event .room', (e) => e.map((x) => x.textContent)), ['Salle Everest']);
  await day.screenshot({ path: shot('dashboard-day.png') });

  // Actualiser : lecture lente de l'agenda, animation d'attente visible puis remplacée par la liste.
  slow = 1500;
  await day.click('#refresh');
  const busy = await day.evaluate(() => ({ spin: !!document.querySelector('#source .loading .spinner'), kept: document.querySelectorAll('#events .event').length, skel: document.querySelectorAll('#events .skeleton').length, off: document.getElementById('refresh').disabled }));
  verify('actualiser: réunions gardées', busy.kept === 3 && busy.skel === 0, '| roue « Mise à jour »', busy.spin, '| Actualiser bloqué', busy.off);
  await day.waitForFunction(() => !document.querySelector('#source .loading'));
  verify('   puis la mise à jour:', await day.$$eval('#events .event', (e) => e.length) === 3, '| source', (await day.textContent('#source')) === 'Source : onglet Outlook', '| Actualiser rendu', !(await day.$eval('#refresh', (b) => b.disabled)));
  // Première lecture (rien d'affiché, pas de cache) : roue et cartes fantômes.
  await sw.evaluate(() => chrome.storage.local.remove('dashboardAgenda'));
  await day.reload();
  await day.waitForSelector('#events .skeleton');
  verify('première lecture: roue', !!(await day.$('#events .loading .spinner')), '| cartes fantômes', (await day.$$('#events .skeleton')).length === 3);
  await day.waitForSelector('#events .event');
  slow = 0;

  // Ouverture automatique décochée : la fiche est préparée, sans onglet.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { autoOpen: false } }, dashboardOpened: {}, dashboardPreps: {} }); });
  const pages = ctx.pages().length; const before = calls.length;
  const quiet = await due();
  verify('sans ouverture auto:', JSON.stringify(quiet) === '["e1:fermé"]', '| aucun onglet', ctx.pages().length === pages,
    '| fiche rédigée', calls.length === before + 1 && !!(await sw.evaluate(async () => (await chrome.storage.local.get('dashboardPreps')).dashboardPreps.e1?.text)));

  // Fiche déjà consultée par l'utilisateur : préparée mais plus ouverte d'elle-même.
  const seenPage = await ctx.newPage(); await seenPage.goto(`chrome-extension://${ID}/meetings/meetings.html?event=e1`);
  await seenPage.waitForFunction(() => document.getElementById('m-subject').textContent.length > 0);
  const seen = await sw.evaluate(async () => (await chrome.storage.local.get('dashboardSeen')).dashboardSeen || {});
  await seenPage.close();
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { autoOpen: true } }, dashboardOpened: {} }); });
  const pages2 = ctx.pages().length;
  verify('fiche déjà consultée: marquée', !!seen.e1, '| pas rouverte', JSON.stringify(await due()) === '["e1:fermé"]', '| aucun onglet', ctx.pages().length === pages2);

  // Autre jour de la semaine : barre des sept jours, lecture de l'agenda de ce jour, adresse et onglet de réunion.
  await day.reload(); await day.waitForSelector('#events .event');
  const week = await day.$$eval('#week .wday', (b) => ({ n: b.length, cur: b.filter((x) => x.getAttribute('aria-current')).length, today: b.filter((x) => x.classList.contains('today')).length }));
  verify('semaine: 7 jours', week.n === 7, '| un jour choisi', week.cur === 1, '| aujourd\'hui marqué', week.today === 1);
  const idx = (other.getDay() + 6) % 7;
  const weekCalls = calls.filter((c) => JSON.stringify(c).includes('<calendrier>')).length;
  await day.click(`#week .wday:nth-child(${idx + 1})`);
  await day.waitForFunction(() => document.querySelector('#events .event .s')?.textContent === 'Revue hebdo');
  const o = await day.evaluate(() => ({ url: location.search, title: document.getElementById('day-title').textContent, n: document.querySelectorAll('#events .event').length, href: document.querySelector('#events .event').getAttribute('href') }));
  verify('   semaine lue en une fois: aucun nouvel appel', calls.filter((c) => JSON.stringify(c).includes('<calendrier>')).length === weekCalls,
    '| onglet Outlook de l’utilisateur laissé en vue Jour', (await outlook.evaluate(() => location.pathname)) === '/calendar/view/day');
  verify('   autre jour:', o.n === 1, '| adresse', o.url === `?view=day&day=${otherKey}`, '| titre', o.title !== "Aujourd'hui", JSON.stringify(o.title),
    '| lien de la réunion', o.href.endsWith(`?event=w1&day=${otherKey}`), '| gardé en cache', !!(await sw.evaluate(async (k) => (await chrome.storage.local.get('dashboardAgendaDays')).dashboardAgendaDays?.[k], other.toDateString())));
  await day.screenshot({ path: shot('dashboard-week.png') });
  const wPage = await ctx.newPage(); wPage.on('pageerror', (e) => errors.push(e.message));
  await wPage.goto(o.href);
  await wPage.waitForFunction(() => document.getElementById('m-subject').textContent.length > 0);
  verify('   onglet de cette réunion:', await wPage.textContent('#m-subject') === 'Revue hebdo', '| retour vers ce jour', /^← \S+ \d+ \S+/.test(await wPage.textContent('#to-day')));
  await wPage.close();
  await day.click('#week .wday.today');
  await day.waitForFunction(() => document.querySelectorAll('#events .event').length === 3);
  verify('   retour à aujourd\'hui:', await day.evaluate(() => location.search === '?view=day' && document.getElementById('day-title').textContent === "Aujourd'hui"));

  // Actualisation en échec : l'agenda déjà lu reste affiché.
  failAgenda = true;
  await day.click('#refresh');
  await day.waitForFunction(() => !document.querySelector('#source .loading') && !document.getElementById('refresh').disabled);
  verify('actualisation en échec: réunions gardées', await day.$$eval('#events .event', (e) => e.length) === 3, '| pas de message', await day.$eval('#day-note', (n) => n.hidden));
  // Agenda illisible et cache périmé : le modèle n'est pas rappelé à chaque réveil.
  const reads = () => calls.filter((c) => JSON.stringify(c).includes('<calendrier>')).length;
  await sw.evaluate(async () => { const { dashboardAgenda } = await chrome.storage.local.get('dashboardAgenda'); await chrome.storage.local.set({ dashboardAgenda: { ...dashboardAgenda, at: Date.now() - 3600000 } }); });
  const asked = reads();
  const again = () => ext.evaluate(async () => (await (await import('/lib/dashboard.js')).todayEvents()).events.length);
  const counts = [await again(), await again(), await again()];
  verify('agenda en panne : pas relu à chaque vérification', reads() === asked, '| réunions connues gardées', counts.every((n) => n === 3), counts);
  failAgenda = false;

  // Semaine de travail : cinq jours dans la barre.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { ...settings.dashboard, weekDays: 'work' } } }); });
  await day.reload(); await day.waitForSelector('#events .event');
  const wd = await day.$$eval('#week .wday', (b) => b.length);
  verify('semaine de travail: jours', wd === 5 || (wd === 7 && [0, 6].includes(new Date().getDay())), wd);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { ...settings.dashboard, weekDays: 'full' } } }); });

  // Barre des jours décochée dans les réglages : masquée, et ?day= ramène à aujourd'hui.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { week: false } } }); });
  await day.goto(`chrome-extension://${ID}/meetings/meetings.html?day=${otherKey}`);
  await day.waitForFunction(() => document.querySelectorAll('#events .event').length === 3);
  verify('semaine décochée: barre masquée', await day.evaluate(() => document.getElementById('weeknav').hidden && !document.querySelector('#week .wday')),
    '| aujourd\'hui', await day.evaluate(() => location.search === '?view=day' && document.getElementById('day-title').textContent === "Aujourd'hui"));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { week: true } } }); });

  // Aucun onglet Outlook : avec l'option cochée, Mia en ouvre un, lit les libellés des événements puis le referme.
  await outlook.close();
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { source: 'outlook' } }, dashboardAgenda: null }); });
  const readAgenda = () => ext.evaluate(async () => { const a = await (await import('/lib/dashboard.js')).dayEvents({ refresh: true }); return { missing: !!a.missing, n: a.events.length }; });
  const noTab = await readAgenda(); const n0 = calls.length;
  verify('sans onglet, option décochée: rien ouvert', noTab.missing, ctx.pages().length);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { source: 'outlook', openCalendar: true } } }); });
  const opened = await readAgenda();
  verify('option cochée: agenda lu', !opened.missing && opened.n > 0, '| libellé transmis', JSON.stringify(calls.slice(n0)).includes('Salle Everest, Par Paul Durand'),
    '| onglet refermé', (await sw.evaluate(() => chrome.tabs.query({ url: 'https://outlook.office.com/*' }))).length === 0);

  // Bouton « Lire dans Outlook » : ouvre l'événement en grand, le modèle en lit les participants, la fiche et la transcription suivent.
  const pm = await ctx.newPage(); pm.on('pageerror', (e) => errors.push(e.message));
  await pm.goto(`chrome-extension://${ID}/meetings/meetings.html?event=e1`);
  await pm.waitForSelector('#m-people span');
  verify('participants déjà connus: pas de bouton', await pm.$eval('#m-read-people', (b) => b.hidden));
  await sw.evaluate(async () => { const { dashboardAgenda } = await chrome.storage.local.get('dashboardAgenda'); dashboardAgenda.events = dashboardAgenda.events.map((e) => (e.id === 'e1' ? { ...e, attendees: [] } : e)); await chrome.storage.local.set({ dashboardAgenda }); });
  await pm.reload();
  // Liste vide : lue d'elle-même dans Outlook à l'ouverture, sans clic.
  await pm.waitForFunction(() => [...document.querySelectorAll('#m-people span')].some((s) => s.textContent === 'Alice Dupont'), null, { timeout: 30000 });
  verify('   lien pour rejoindre lu dans l\'invitation', (await pm.getAttribute('#m-join', 'href')) === 'https://teams.microsoft.com/l/meetup-join/19%3aOUTLOOK/0', '| affiché', await pm.isVisible('#m-join'));
  verify('lire les participants (automatique): fiche', (await pm.$$eval('#m-people span', (e) => e.map((x) => x.textContent))).join() === 'Erwan,Alice Dupont,Bob Martin', '| bouton masqué', await pm.$eval('#m-read-people', (b) => b.hidden),
    '| transcription', decodeURIComponent(await pm.$eval('#m-rec', (f) => f.src)).includes('Alice Dupont'),
    '| onglet Outlook refermé', (await sw.evaluate(() => chrome.tabs.query({ url: 'https://outlook.office.com/*' }))).length === 0);
  await pm.close();

  // Teams pour la fiche : dans un onglet de Mia, réutilisé ensuite ; rien si décoché.
  const teams = (on) => ext.evaluate(async (open) => { const { ensureTeamsTab } = await import('/lib/dashboard.js'); const t = await ensureTeamsTab({ dashboard: { openTeams: open } }); return t ? { id: t.id, hidden: !t.active } : null; }, on);
  const tOff = await teams(false);
  const t1 = await teams(true); const t2 = await teams(true);
  verify('onglet Teams: décoché rien', tOff === null, '| en arrière-plan', !!t1?.hidden, '| réutilisé', t2?.id === t1?.id,
    '| un seul', (await sw.evaluate(() => chrome.tabs.query({ url: 'https://teams.microsoft.com/*' }))).length === 1);

  // Préparation : les étapes de Mia remontent en direct (en cours, puis terminées).
  const steps = await ext.evaluate(async () => {
    const { prepareMeeting } = await import('/lib/dashboard.js');
    const seen = [];
    await prepareMeeting({ id: 'x', subject: 'Point', start: Date.now(), end: Date.now() + 1800000, organizer: '', attendees: [], preview: '' },
      { gather: async (e, { step }) => { const done = step('Comptes rendus Confluence : Point'); done(); return ''; }, onStep: (s) => seen.push(`${s.text}:${s.state}`) });
    return seen;
  });
  verify('préparation en direct: étapes', JSON.stringify(steps) === '["Comptes rendus Confluence : Point:run","Comptes rendus Confluence : Point:ok"]');

  // Google Agenda choisi sans le connecteur : message explicite.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, dashboard: { source: 'google' } } }); });
  await day.reload(); await day.waitForSelector('#day-note:not([hidden])');
  verify('source Google sans connecteur:', /connecteur Google/.test(await day.textContent('#day-note')));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); model.close(); cal.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
