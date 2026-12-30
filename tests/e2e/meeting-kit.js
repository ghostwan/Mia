// Animer une réunion (expérimental) : rien par défaut ; page collée une fois puis reprise, « Animer » ouvre l'appel dans un
// nouvel onglet et la page dans sa propre fenêtre (même avec l'écran partagé), board de l'invitation, même ligne dans la conversation.
const http = require('node:http');
const https = require('node:https');
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, certs, verify, same, waitFor } = require('../lib');
const server = http.createServer((req, res) => {
  req.resume();
  if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
  res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Point du jour avec l’équipe.' } }] })}\n\ndata: [DONE]\n\n`);
});
const T0 = Date.now(); const START = new Date(T0 + 5 * 60000);
const hm = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false });
const outlook = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>Calendrier</title><button aria-label="Daily Mobile, ${hm(START)} à ${hm(+START + 1800000)}, lundi ${START.getDate()} décembre 2026, Busy" onclick="document.title='ouvert'">Daily</button>`); });
(async () => {
  await new Promise((r) => outlook.listen(0, '127.0.0.1', r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('meeting-kit'), { channel: 'chromium', headless: true, viewport: { width: 1000, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', `--host-resolver-rules=MAP *.test 127.0.0.1:9, MAP outlook.* 127.0.0.1:${outlook.address().port}`, '--ignore-certificate-errors'] });
  ctx.setDefaultTimeout(15000);
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const errors = []; const watch = (p) => p.on('pageerror', (e) => errors.push(e.message));
    await sw.evaluate(({ base, now }) => {
      const ev = (id, subject, start, preview = '') => ({ id, subject, start, end: start + 30 * 60000, attendees: ['Camille Martin', 'Paul Durand'], organizer: 'Paul Durand', self: '', joinUrl: `https://meet.test/${id}`, location: '', preview });
      return chrome.storage.local.set({
        settings: { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, experimental: { dashboard: true, splitView: true }, dashboard: { autoOpen: false, notify: false } },
        dashboardAgenda: { source: 'Google Agenda', events: [ev('d1', 'Daily Mobile', now + 5 * 60000), ev('d2', 'Daily Mobile 29/12', now + 3600000), { ...ev('s1', 'Point équipe', now + 7200000), joinUrl: '' }, ev('r1', 'Rétro sprint 49', now + 60000, 'Notre board : https://miro.com/app/board/r49=/ à tout de suite')], day: new Date(now).toDateString(), at: Date.now(), pick: 'auto' },
      });
    }, { base: `http://127.0.0.1:${server.address().port}`, now: T0 });
    const p = await ctx.newPage(); watch(p);
    const sheet = async (id) => { await p.goto(`chrome-extension://${ID}/meetings/meetings.html?event=${id}`); await p.waitForFunction(() => document.querySelector('#m-people span')); };
    const save = (patch) => p.evaluate(async (x) => { await (await import('/lib/storage.js')).saveSettings(x); }, patch);
    const kit = p.locator('#m-kit');
    const fits = (pg, sel) => pg.evaluate((s) => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(`${s}, ${s} *`)].every((x) => x.getBoundingClientRect().right <= innerWidth + 1), sel);
    /** Clique sur « Animer » et rend les onglets ouverts [adresse, dans la fenêtre de Mia, au premier plan, scindé], page d'abord, puis les ferme. */
    const launch = async (pg, box) => {
      await box.locator('.kit-go').click();
      return waitFor(pg, async () => {
        const here = (await chrome.tabs.getCurrent()).windowId;
        const all = (await chrome.tabs.query({})).filter((t) => /(jira|meet)\.test/.test(t.pendingUrl || t.url));
        if (all.length < 2) return null;
        all.sort((a, b) => (a.windowId === here) - (b.windowId === here));
        await chrome.tabs.remove(all.map((t) => t.id));
        return all.map((t) => [t.pendingUrl || t.url, t.windowId === here, t.active, (t.splitViewId ?? -1) !== -1]);
      });
    };
    const BOARD = 'https://jira.test/boards/12';

    await sheet('d1');
    same('sans page : Animer déjà là, pour l’appel', await kit.locator('.kit-go').getAttribute('title'), 'Ouvrir l’appel'); await kit.locator('.kit-new').click();
    await kit.locator('input').fill('bonjour'); await p.keyboard.press('Enter'); await kit.locator('.kit-err').waitFor();
    same('adresse invalide : dite, saisie gardée', await kit.locator('input').inputValue(), 'bonjour');
    await p.setViewportSize({ width: 380, height: 900 }); verify('saisie 380 px : rien ne déborde :', await fits(p, '#m-kit')); await p.setViewportSize({ width: 1000, height: 900 });
    await kit.locator('input').fill(BOARD); await kit.locator('.kit-save').click(); await kit.locator('.kit-go').waitFor();
    same('page gardée', await kit.locator('.kit-page .t').innerText(), 'Board Jira');
    same('Animer : page dans sa fenêtre, appel devant ici', await launch(p, kit), [[BOARD, false, true, false], ['https://meet.test/d1', true, true, false]]);
    await sheet('d2'); await kit.locator('.kit-go').waitFor(); same('séance suivante : même page', await kit.locator('.kit-page').getAttribute('title'), BOARD);
    for (const width of [1000, 380]) { await p.setViewportSize({ width, height: 900 }); verify(`fiche ${width} px : rien ne déborde :`, await fits(p, '#m-kit')); await p.screenshot({ path: shot(`meeting-kit-fiche-${width}.png`) }); }

    await sheet('s1'); await kit.locator('.kit-go').click(); await kit.locator('input').waitFor(); verify('ni page ni appel : la page est demandée :', true);
    await kit.locator('input').fill(BOARD); await kit.locator('.kit-save').click(); await kit.locator('.kit-page .t').waitFor(); same('   page sans appel : Animer l’ouvre', await kit.locator('.kit-go').getAttribute('title'), 'Ouvrir « Board Jira »');
    const [alone] = await Promise.all([ctx.waitForEvent('page'), kit.locator('.kit-go').click()]);
    same('   dans sa propre fenêtre, seule', await waitFor(p, async () => { const t = (await chrome.tabs.query({})).find((x) => /jira\.test/.test(x.pendingUrl || x.url)); return t && [t.windowId === (await chrome.tabs.getCurrent()).windowId, (await chrome.tabs.query({ windowId: t.windowId })).length]; }), [false, 1]); await alone.close();
    await sheet('r1'); await kit.locator('.kit-go').waitFor(); same('board de l’invitation', await kit.locator('.kit-page').innerText().then((t) => t.replace(/\s+/g, ' ')), 'Miro dans l’invitation');
    await kit.locator('.kit-icon').click(); same('changer : adresse à corriger', await kit.locator('input').inputValue(), 'https://miro.com/app/board/r49=/');
    await kit.locator('input').fill('notes.test/retro'); await kit.locator('.kit-save').click(); await p.waitForFunction(() => document.querySelector('.kit-page .t')?.textContent === 'notes.test');
    await kit.locator('.kit-icon').click(); await kit.locator('[title="Retirer la page"]').click(); await p.waitForFunction(() => document.querySelector('.kit-page .t')?.textContent === 'Miro'); verify('retirée : revient à l’invitation :', true);

    await save({ experimental: { convFirst: true } });
    const line = await ctx.newPage(); watch(line); await line.goto(`chrome-extension://${ID}/meetings/meetings.html`);
    const [c] = await Promise.all([ctx.waitForEvent('page'), line.locator('.lrow', { hasText: 'Daily Mobile' }).first().click()]); watch(c);
    await c.setViewportSize({ width: 380, height: 860 }); await c.waitForSelector('.msg.assistant:not(.live) .actions'); await c.locator('#kit .kit-go').waitFor();
    for (const width of [470, 380]) { await c.setViewportSize({ width, height: 860 }); verify(`conversation ${width} px : rien ne déborde :`, await fits(c, '#kit')); await c.screenshot({ path: shot(`meeting-kit-conv-${width}.png`) }); }
    same('conversation : même chose, même avec l’écran partagé', await launch(c, c.locator('#kit')), [[BOARD, false, true, false], ['https://meet.test/d1', true, true, false]]);
    same('une seule ligne : réunion, page, bouton', [await c.locator('#kit .kit-title .t').innerText(), await c.locator('#context').isVisible(), await c.locator('#kit .kit-go').innerText()], ['Daily Mobile', false, 'Animer']);
    // Le nom de la réunion mène à l'événement : sa page si l'agenda l'a donnée (identifiant changé par une relecture compris).
    const opened = async (act) => { const [t] = await Promise.all([ctx.waitForEvent('page'), act()]); await t.waitForURL(/outlook/, { waitUntil: 'commit' }); return t; };
    const agenda = (link) => sw.evaluate(async (pageUrl) => { const { dashboardAgenda: a } = await chrome.storage.local.get('dashboardAgenda'); const e = a.events.find((x) => x.subject === 'Daily Mobile'); e.id = 'd1-relu'; e.pageUrl = pageUrl; a.source = 'Onglet Outlook'; await chrome.storage.local.set({ dashboardAgenda: a }); }, link);
    await agenda('https://outlook.office365.com/owa/?itemid=AA&path=/calendar/item');
    let d = await opened(() => c.click('#kit .kit-title')); verify('nom : page de l’événement :', d.url().includes('itemid=AA')); await d.close();
    await agenda(''); d = await opened(() => c.click('#kit .kit-title'));
    await d.waitForFunction(() => document.title === 'ouvert', null, { polling: 200 }); verify('sans lien : cliqué dans le calendrier d’Outlook :', /calendar\/view\/week/.test(d.url())); await d.close();
    // Sans page gardée : « Rejoindre », pour l'appel seul.
    await c.locator('#kit [title="Changer la page"]').click(); await c.locator('#kit [title="Retirer la page"]').click(); await c.waitForFunction(() => document.querySelector('#kit .kit-go')?.textContent === 'Rejoindre');
    verify('sans page 380 px : rien ne déborde :', await fits(c, '#kit')); await c.screenshot({ path: shot('meeting-kit-conv-sans-page.png') });
    await line.close(); // seul onglet de réunions encore ouvert : la fiche
    const [list] = await Promise.all([ctx.waitForEvent('page'), c.evaluate(() => document.getElementById('btn-dash').click())]);
    await list.waitForSelector('.lrow'); verify('Mes réunions : la liste, pas la fiche ouverte :', !list.url().includes('event='));
    await c.click('#btn-new'); await c.waitForFunction(() => document.getElementById('kit').hidden); verify('nouvelle conversation : plus de ligne :', true);
    same('erreurs de page', errors, []);
  } finally { await ctx.close(); server.close(); outlook.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
