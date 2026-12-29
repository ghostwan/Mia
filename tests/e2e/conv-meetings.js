// Tout en conversation, réunions : fil chronologique (passées, maintenant, à venir), conversation d'une réunion à venir avec
// son bloc d'enregistrement, questions pendant l'enregistrement, transcription qui rejoint la même conversation.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot } = require('../lib');
const calls = [];
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Point sur la **bascule mobile** avec Camille et Paul. La fois précédente, la date restait ouverte.' } }] })}\n\n`); res.end('data: [DONE]\n\n');
  });
});
const last = () => { const c = calls.at(-1).messages.filter((m) => m.role === 'user').at(-1).content; return typeof c === 'string' ? c : c.map((p) => p.text || '').join('\n'); };
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('conv-meetings'), { channel: 'chromium', headless: true, viewport: { width: 470, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  ctx.setDefaultTimeout(15000);
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, !!ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = []; const watch = (p, n) => p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
  const now = Date.now(); const MIN = 60000; const DAY = 86400000;
  const seg = (text) => [{ t: 0, speaker: 'Camille', text }];
  await sw.evaluate(({ base, now, MIN, DAY, seg }) => {
    const ev = (id, subject, start, attendees) => ({ id, subject, start, end: start + 45 * MIN, attendees, organizer: 'Paul Durand', self: '', joinUrl: 'https://teams.exemple.test/j', location: '', preview: 'MARQUEUR_INVITATION' });
    const day = (t, events) => ({ source: 'Google Agenda', events, day: new Date(t).toDateString(), at: Date.now(), pick: 'auto' });
    return chrome.storage.local.set({
      settings: { provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock' }, experimental: { convFirst: true, dashboard: true } },
      recSettings: { deferred: true },
      dashboardAgenda: day(now, [ev('e1', 'Bascule mobile', now + 12 * MIN, ['Camille Martin', 'Paul Durand'])]),
      dashboardAgendaDays: { [new Date(now + DAY).toDateString()]: day(now + DAY, [ev('e2', 'Revue design', now + DAY, ['Zoé Petit'])]) },
      recMeetings: [
        { id: 'm0', title: 'Bascule mobile', startedAt: now - 7 * DAY, durationSec: 1800, status: 'done', segments: seg[0] },
        { id: 'mv', title: 'Comité lointain', startedAt: now - 60 * DAY, durationSec: 1800, status: 'done', segments: seg[1] }],
    });
  }, { base: `http://127.0.0.1:${server.address().port}/v1`, now, MIN, DAY, seg: [seg('MARQUEUR_PRECEDENTE'), seg('vieux')] });

  // Fil des réunions.
  const line = await ctx.newPage(); watch(line, 'fil'); await line.goto(`chrome-extension://${ID}/meetings/meetings.html`);
  await line.waitForSelector('.lrow.next');
  const titles = () => line.$$eval('.lrow .s', (l) => l.map((x) => x.textContent));
  check('fil : semaine précédente masquée à l’ouverture :', JSON.stringify(await titles()) === '["Bascule mobile","Revue design"]' && await line.isVisible('#older'));
  await line.click('#older'); await line.waitForFunction(() => document.querySelectorAll('.lrow').length === 3);
  check('fil : passée, à venir, demain, dans l’ordre :', JSON.stringify(await titles()) === '["Bascule mobile","Bascule mobile","Revue design"]');
  check('fil : « Maintenant » entre passé et futur :', await line.evaluate(() => { const r = document.querySelectorAll('.lrow'); const n = document.getElementById('now'); return !!(r[0].compareDocumentPosition(n) & 4) && !!(n.compareDocumentPosition(r[1]) & 4); }));
  const kinds = () => line.$$eval('.lrow', (l) => l.map((x) => ['past', 'live', 'coming'].filter((c) => x.classList.contains(c)).join('+')).join());
  check('fil : cartes passées et à venir distinctes :', (await kinds()) === 'past,coming,coming' && await line.evaluate(() => { const [a, b] = [...document.querySelectorAll('.lrow')].map((x) => getComputedStyle(x).backgroundColor); return a !== b; }));
  check('aucun appel au modèle pour l’afficher :', calls.length === 0);
  for (let i = 0; i < 12 && !(await titles()).includes('Comité lointain'); i++) { await line.click('#older'); await line.waitForFunction(() => !document.getElementById('older').disabled); }
  check('plus anciennes :', (await titles())[0] === 'Comité lointain');
  await line.fill('#filter', 'zoe'); check('recherche par personne :', JSON.stringify(await titles()) === '["Revue design"]');
  await line.fill('#filter', '');
  for (const w of [380, 470]) { await line.setViewportSize({ width: w, height: 860 }); check(`fil ${w} px : pas de débordement :`, !(await line.evaluate(() => document.documentElement.scrollWidth > innerWidth))); await line.screenshot({ path: shot(`conv-meetings-fil-${w}.png`) }); }

  // Réunion à venir : conversation préparée, bloc d'enregistrement.
  const [p] = await Promise.all([ctx.waitForEvent('page'), line.click('.lrow.next')]); watch(p, 'réunion');
  await p.waitForSelector('.msg.assistant:not(.live) .actions');
  check('à venir : invitation, participants, séance précédente :', ['MARQUEUR_INVITATION', 'Camille Martin', 'MARQUEUR_PRECEDENTE'].every((x) => last().includes(x)));
  check('à venir : heure et Rejoindre :', /dans \d+ min/.test(await p.textContent('#context')) && await p.isVisible('#context .pin-text:has-text("Rejoindre")'));
  await p.waitForSelector('#dock iframe'); const f = await (await p.$('#dock iframe')).contentFrame();
  await f.waitForFunction(() => document.getElementById('people').value.includes('Camille'));
  check('bloc : prérempli, options repliées :', (await f.inputValue('#rec-title')) === 'Bascule mobile' && await f.isHidden('#opt-tab'));
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 860 }); await p.waitForTimeout(200); check(`conversation ${w} px : pas de débordement :`, !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) && !(await f.evaluate(() => document.documentElement.scrollWidth > innerWidth))); await p.screenshot({ path: shot(`conv-meetings-avant-${w}.png`) }); }

  // Enregistrement : rattaché, protégé d'un autre enregistreur, interrogeable.
  await f.click('#rec-start'); await f.waitForSelector('#rec-live:not([hidden])');
  const recs = () => sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings);
  const convId = new URL(p.url()).searchParams.get('conv');
  check('enregistrement : porte la conversation :', (await recs()).some((m) => m.convId === convId && m.status === 'recording'));
  await p.waitForTimeout(300); await p.screenshot({ path: shot('conv-meetings-pendant.png') });
  const other = await ctx.newPage(); watch(other, 'enregistreur'); await other.goto(`chrome-extension://${ID}/record/recorder.html`); await other.waitForSelector('#meetings'); await other.waitForTimeout(500); await other.close();
  check('autre enregistreur ouvert : la réunion continue :', (await recs()).some((m) => m.convId === convId && m.status === 'recording'));
  await sw.evaluate(async ([id, s]) => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); recMeetings.find((m) => m.convId === id).segments = s; await chrome.storage.local.set({ recMeetings }); }, [convId, seg('MARQUEUR_DIRECT')]);
  await p.bringToFront(); await p.fill('#input', 'Que vient-on de dire ?'); await p.press('#input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  check('question pendant la réunion : ce qui s’est dit est joint :', last().includes('MARQUEUR_DIRECT'));
  check('fil : réunion en cours d’enregistrement, ni passée ni à venir :', (await kinds()).split(',').filter((k) => k === 'live').length === 1);
  // Changer de conversation ne coupe pas l'enregistrement.
  await p.click('#btn-new'); await p.waitForSelector('#dock.away');
  check('autre conversation : enregistrement gardé et nommé :', (await p.textContent('.dock-where')).includes('Bascule mobile') && await f.isVisible('#rec-stop'));
  await p.click('.dock-where'); await p.waitForSelector('.msg.user');

  // Fin : la transcription (simulée) rejoint la conversation.
  await f.click('#rec-stop'); await f.waitForSelector('#rec-idle:not([hidden])');
  await p.waitForTimeout(1500);
  await sw.evaluate(async ([id, s, now]) => { let { recMeetings } = await chrome.storage.local.get('recMeetings');
    recMeetings = recMeetings.filter((m) => m.convId !== id); recMeetings.unshift({ id: 'mfin', convId: id, title: 'Bascule mobile', startedAt: now + 12 * 60000, durationSec: 60, status: 'done', segments: s, updatedAt: Date.now() });
    await chrome.storage.local.set({ recMeetings }); }, [convId, seg('MARQUEUR_FIN on bascule le 12.'), now]);
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 3);
  const all = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations);
  check('après : transcription lue, même conversation :', last().includes('MARQUEUR_FIN') && all.filter((c) => c.contexts?.length).length === 1 && all.find((c) => c.id === convId).contexts.map((c) => c.kind).join() === 'event,meeting');
  check('après : bloc retiré, suites proposées, une seule ligne :', await p.isHidden('#dock') && (await p.$$('.ctx-next button')).length >= 1 && (await p.$$('#context .pin-row')).length === 1);
  await p.screenshot({ path: shot('conv-meetings-apres.png') });
  await line.bringToFront(); await line.waitForFunction(() => document.querySelectorAll('.lrow.next .marks .on, .lrow .marks .on').length >= 3);
  check('fil : réunion transcrite et discutée, toujours une ligne :', (await titles()).filter((t) => t === 'Bascule mobile').length === 2);

  // Réunion qui approche : la conversation s'ouvre à la place de la fiche ; hors agenda : conversation prête à enregistrer.
  const n = calls.length;
  await sw.evaluate(async () => { const { dashboardAgenda: a, conversations } = await chrome.storage.local.get(null).then((s) => ({ dashboardAgenda: s.dashboardAgenda, conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })); a.events.push({ ...a.events[0], id: 'e3', subject: 'Point budget', start: Date.now() + 5 * 60000, end: Date.now() + 35 * 60000 }); await chrome.storage.local.set({ dashboardAgenda: a }); });
  const [auto, due] = await Promise.all([ctx.waitForEvent('page'), line.evaluate(async () => (await (await import('/lib/dashboard.js')).openDueMeetings()).map((d) => d.event.id + d.opened))]);
  await auto.waitForSelector('.msg.assistant:not(.live) .actions', { state: 'attached' });
  check('approche : conversation, pas de fiche ; déjà ouverte : seulement rappelée :', auto.url().includes('sidepanel.html') && due.join() === 'e1true,e3true' && calls.length === n + 1);
  const [free] = await Promise.all([ctx.waitForEvent('page'), line.click('#record')]); watch(free, 'libre');
  await free.waitForSelector('#dock iframe');
  check('hors agenda : prête à enregistrer, sans appel au modèle :', calls.length === n + 1 && (await free.textContent('.msg.assistant')).includes('Lancez l’enregistrement'));
  await free.click('#btn-new'); await free.waitForSelector('.nt-talk .nt-todo'); await free.screenshot({ path: shot('conv-meetings-accueil.png') });
  check('accueil : réunion à venir en tête :', /Point budget|Bascule mobile/.test(await free.textContent('.nt-talk .nt-todo')));
  check('erreurs de page :', !errors.length || console.log(errors));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
