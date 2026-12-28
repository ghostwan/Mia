// Animer une réunion (expérimental) : rien par défaut ; dans la fiche, lien du board gardé pour la série, lancement (board puis
// appel), sprint Jira lu en direct, panne dite ; même bloc, replié, dans la conversation de la réunion.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same, waitFor } = require('../lib');

let base, down = false; const writes = [], agile = [];
const st = (id, key) => ({ id, statusCategory: { key } });
const issue = (n, title, status, who) => ({ key: `PROJ-${n}`, fields: { summary: title, status, assignee: who ? { displayName: who } : null } });
const ISSUES = [issue(11, 'Écran de connexion en mode sombre', st('1', 'new')), issue(12, 'Connexion lente depuis la mise à jour du serveur de recette, à reproduire', st('2', 'indeterminate'), 'Camille de La Rochefoucauld'), issue(13, 'Paiement en un clic', st('3', 'indeterminate'), 'Paul Durand'), issue(14, 'Page d’aide', st('4', 'done'), 'Léa Martin')];
const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/v1/models') return json({ data: [{ id: 'mock' }] });
    if (pathname === '/v1/chat/completions') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Point du jour avec l’équipe.' } }] })}\n\ndata: [DONE]\n\n`); }
    if (pathname.startsWith('/jira/rest/')) {
      agile.push(pathname); if (req.method !== 'GET') writes.push(req.url);
      if (down) return json({ errorMessages: ['Maintenance en cours'] }, 503);
      if (pathname.endsWith('/configuration')) return json({ type: 'scrum', columnConfig: { columns: [{ name: 'À faire', statuses: [{ id: '1' }] }, { name: 'En cours', statuses: [{ id: '2' }] }, { name: 'En revue', statuses: [{ id: '3' }] }, { name: 'Terminé', statuses: [{ id: '4' }] }] } });
      if (pathname.endsWith('/sprint')) return json({ values: [{ id: 5, name: 'Sprint 49 – Paiement', endDate: '2027-01-08T10:00:00.000Z' }] });
      if (pathname.endsWith('/sprint/5/issue')) return json({ total: ISSUES.length, maxResults: 100, issues: ISSUES });
      return json({}, 404);
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<title>${pathname}</title>`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  const BOARD = `${base}/jira/software/projects/PROJ/boards/12`;
  const ctx = await chromium.launchPersistentContext(tmp('meeting-kit'), { channel: 'chromium', headless: true, viewport: { width: 1000, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP *.test 127.0.0.1:9'] });
  ctx.setDefaultTimeout(15000);
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const errors = []; const watch = (p) => p.on('pageerror', (e) => errors.push(e.message));
    await sw.evaluate(({ base, now }) => {
      const ev = (id, subject, start, preview = '') => ({ id, subject, start, end: start + 30 * 60000, attendees: ['Camille Martin', 'Paul Durand'], organizer: 'Paul Durand', self: '', joinUrl: `https://meet.test/${id}`, location: '', preview });
      return chrome.storage.local.set({
        settings: { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, experimental: { dashboard: true }, dashboard: { autoOpen: false, notify: false } },
        dashboardAgenda: { source: 'Google Agenda', events: [ev('d1', 'Daily Mobile', now + 5 * 60000), ev('r1', 'Rétro sprint 49', now + 60000, 'Notre board : https://miro.com/app/board/r49=/ à tout de suite')], day: new Date(now).toDateString(), at: Date.now(), pick: 'auto' },
      });
    }, { base, now: Date.now() });
    const p = await ctx.newPage(); watch(p);
    const sheet = async (id) => { await p.goto(`chrome-extension://${ID}/meetings/meetings.html?event=${id}`); await p.waitForFunction(() => document.querySelector('#m-people span')); };
    const save = (patch) => p.evaluate(async (x) => { await (await import('/lib/storage.js')).saveSettings(x); }, patch);
    const kit = p.locator('#m-kit');
    const fits = (pg, sel) => pg.evaluate((s) => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(`${s}, ${s} *`)].every((x) => x.getBoundingClientRect().right <= innerWidth + 1), sel);

    await sheet('d1'); verify('décoché par défaut :', !(await kit.isVisible()));
    await save({ experimental: { meetingKit: true } }); await sheet('d1'); await kit.locator('.kit-form').waitFor();
    same('daily reconnu', [await kit.locator('select').inputValue(), await kit.locator('.kit-go').innerText(), await kit.locator('[name="kit-url"]').getAttribute('placeholder')], ['daily', 'Lancer le standup', 'Lien du board du sprint']);
    await kit.locator('[name="kit-url"]').fill('bonjour'); await kit.locator('.kit-save').click();
    await kit.locator('.err').waitFor(); same('adresse invalide : dite, saisie gardée', await kit.locator('[name="kit-url"]').inputValue(), 'bonjour');
    await kit.locator('[name="kit-url"]').fill(BOARD); await kit.locator('.kit-save').click();
    await kit.locator('.kit-link').waitFor(); same('lien gardé, nommé', await kit.locator('.kit-link .t').innerText(), 'Board Jira');
    verify('sans service Jira : dit comment l’avoir :', /service Jira/.test(await kit.locator('.kit-note').innerText()), '| rien lu', agile.length === 0);

    // Lancement : board puis appel, l'appel au premier plan.
    const before = ctx.pages().length; await kit.locator('.kit-go').click();
    const tabs = await waitFor(p, async () => { const t = (await chrome.tabs.query({})).map((x) => [x.pendingUrl || x.url, x.active]); return t.some(([u]) => /meet\.test/.test(u)) && t; });
    verify('lancer : deux onglets, l’appel devant :', tabs.some(([u, a]) => /boards\/12/.test(u) && !a), tabs.some(([u, a]) => /meet\.test\/d1/.test(u) && a), before + 2 === tabs.length, JSON.stringify(tabs));
    for (const x of ctx.pages()) if (x !== p && /boards|meet\.test|chrome-error/.test(x.url())) await x.close();

    // Service Jira : sprint lu en direct.
    await save({ services: { jira: { enabled: true, baseUrl: `${base}/jira` } } }); await sheet('d1'); await kit.locator('.kit-sprint strong').waitFor();
    verify('sprint :', /Sprint 49/.test(await kit.locator('.kit-sprint').innerText()), /1 sur 4 terminés/.test(await kit.locator('.kit-sprint').innerText()), /vendredi 8 janv/.test(await kit.locator('.kit-sprint').innerText()));
    same('colonnes en cours dépliées', await kit.locator('details').evaluateAll((l) => l.map((d) => [d.querySelector('summary .t').textContent, d.open])), [['À faire', false], ['En cours', true], ['En revue', true], ['Terminé', false]]);
    same('ticket : lien Jira', await kit.locator('details[open] a').first().getAttribute('href'), `${base}/jira/browse/PROJ-12`);
    await kit.locator('summary').first().click(); await kit.locator('.kit-again').click(); await p.waitForFunction(() => !document.querySelector('.kit-wait'));
    verify('relu : colonne dépliée à la main gardée :', await kit.locator('details').first().evaluate((d) => d.open));
    down = true; await kit.locator('.kit-again').click(); await kit.locator('.err').waitFor();
    verify('panne dite, dernier état gardé :', /Maintenance en cours/.test(await kit.locator('.err').innerText()), await kit.locator('details').count() === 4);
    down = false; await kit.locator('.err button').click(); await p.waitForFunction(() => !document.querySelector('#m-kit .err, .kit-wait'));
    for (const width of [1000, 380]) { await p.setViewportSize({ width, height: 900 }); verify(`fiche ${width} px : rien ne déborde :`, await fits(p, '#m-kit')); await p.screenshot({ path: shot(`meeting-kit-fiche-${width}.png`) }); }

    // Rétro : board de l'invitation, à garder d'un clic.
    await sheet('r1'); await kit.locator('.kit-link').waitFor();
    verify('rétro : board de l’invitation :', /Miro/.test(await kit.locator('.kit-link').innerText()), /dans l’invitation/.test(await kit.locator('.kit-link').innerText()), await kit.locator('.kit-go').innerText() === 'Lancer la rétro');
    await kit.locator('.kit-links .kit-icon').click(); await p.waitForFunction(() => /ajouté le/.test(document.querySelector('.kit-link').textContent));
    await kit.locator('.kit-links .kit-icon').click(); await p.waitForFunction(() => /dans l’invitation/.test(document.querySelector('.kit-link').textContent));
    await kit.locator('select').selectOption('planning'); await p.waitForFunction(() => document.querySelector('.kit-go').textContent === 'Lancer le planning'); verify('type corrigé à la main :', true);

    // Conversation de la réunion : même bloc, replié.
    await save({ experimental: { convFirst: true } });
    const line = await ctx.newPage(); watch(line); await line.goto(`chrome-extension://${ID}/meetings/meetings.html`);
    const [c] = await Promise.all([ctx.waitForEvent('page'), line.locator('.lrow', { hasText: 'Daily' }).click()]); watch(c);
    await c.setViewportSize({ width: 380, height: 860 }); await c.waitForSelector('.msg.assistant:not(.live) .actions');
    const read = agile.length; const block = c.locator('#kit');
    verify('conversation : replié, bouton visible :', await block.locator('.kit-go').isVisible(), !(await block.locator('.kit-body').isVisible()), '| Jira pas lu', agile.length === read);
    await block.locator('.kit-fold').click(); await block.locator('details').first().waitFor();
    for (const width of [380, 470]) { await c.setViewportSize({ width, height: 860 }); verify(`conversation ${width} px : rien ne déborde :`, await fits(c, '#kit')); await c.screenshot({ path: shot(`meeting-kit-conv-${width}.png`) }); }
    await c.click('#btn-new'); await c.waitForFunction(() => document.getElementById('kit').hidden); verify('nouvelle conversation : plus de bloc :', true);
    same('aucune écriture dans Jira', writes, []); same('erreurs de page', errors, []);
  } finally { await ctx.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
