// Proposition Tempo du soir : case décochée au départ, réglages, proposition lancée par le service worker (rien d'écrit), bloc
// corrigé puis saisi tel que montré, erreur en cours de route sans double saisie, temps saisi entre-temps signalé ; 380 et 470 px.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

let refuse = ''; let extra = 0; const logs = [];
const d0 = new Date(); const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
const answer = { saisies: [{ ticket: 'PROJ-12', heures: 2.5, commentaire: 'Correctif de la connexion lente', source: 'minuteur, MR 42' }, { ticket: '', heures: 1, commentaire: 'Réunion', source: 'réunion 10:00–11:00' }], note: '' };
const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/v1/models') return json({ data: [{ id: 'mock' }] });
    if (path === '/v1/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(answer) } }] })}\n\ndata: [DONE]\n\n`);
    }
    if (path === '/jira/rest/api/2/myself') return json({ name: 'lea', key: 'lea' });
    const issue = /^\/jira\/rest\/api\/2\/issue\/([^/]+)$/.exec(path)?.[1];
    if (issue) return json({ id: issue.replace(/\D/g, ''), key: issue, fields: { summary: { 'PROJ-12': 'Connexion lente au démarrage de l’application mobile', 'GEN-1': 'Activités générales' }[issue] || 'Autre' } });
    if (path === '/jira/rest/tempo-core/2/user/schedule') return json({ days: [{ date: today, requiredSeconds: 25200, type: 'WORKING_DAY' }] });
    if (path === '/jira/rest/tempo-timesheets/4/worklogs') {
      if (req.method === 'GET') return json([...logs, ...(extra ? [{ started: today, timeSpentSeconds: extra }] : [])]);
      const b = JSON.parse(raw);
      if (refuse === String(b.originTaskId)) return json({ message: 'Période close' }, 400);
      logs.push(b); return json({ ok: true });
    }
    return json({ issues: [], total: 0 });
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('tempo-evening'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2]; const errors = [];
    await sw.evaluate((s) => chrome.storage.local.set({ settings: s, panelMode: 'global' }), { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, services: { jira: { enabled: true, baseUrl: `${base}/jira` }, tempo: { enabled: true, hoursPerDay: 7, defaultIssue: 'GEN-1', comment: 'Divers' } } });
    const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
    await o.setViewportSize({ width: 1000, height: 900 });
    await o.goto(`chrome-extension://${id}/options/options.html`); await o.click('button[data-tab="services"]');
    const routine = () => sw.evaluate(async () => ((await chrome.storage.local.get('routines')).routines || [])[0]);
    await o.locator('#tempo-evening').scrollIntoViewIfNeeded();
    same('décochée au départ, détail replié', [await o.isChecked('#tempo-evening'), await o.isVisible('#tempo-evening-time'), await routine()], [false, false, undefined]);
    await o.check('#tempo-evening'); await o.locator('#tempo-evening-time').waitFor();
    same('18 h par défaut', await o.inputValue('#tempo-evening-time'), '18:00');
    await o.fill('#tempo-evening-time', '17:40'); await o.press('#tempo-evening-time', 'Tab');
    await waitFor(o, async () => ((await chrome.storage.local.get('routines')).routines || [])[0]?.time === '17:40');
    same('en semaine, à l’heure choisie', [(await routine()).days, (await routine()).enabled], [[1, 2, 3, 4, 5], true]);
    await waitFor(o, async () => !!(await chrome.alarms.get('mia-routines')));
    verify('réveil programmé sans l’option expérimentale', await sw.evaluate(async () => !!(await chrome.alarms.get('mia-routines'))));
    await o.click('#tempo-evening-run'); await o.locator('#tempo-evening-result a').waitFor();
    same('proposée, rien d’écrit', logs.length, 0);
    verify('notification', Object.keys(await sw.evaluate(() => new Promise((ok) => chrome.notifications.getAll(ok)))).some((k) => k.startsWith('routine:tempo:')));
    await o.screenshot({ path: shot('tempo-evening-reglages.png') });
    // Jira Cloud : le champ du jeton apparaît avec l'adresse ; « Tester » lit la journée chez Tempo. Tempo Data Center : pas de jeton.
    verify('Data Center : pas de champ de jeton', !(await o.isVisible('#tempo-token')));
    await o.route(/^https:\/\/(acme\.atlassian\.net|api\.tempo\.io)\//, (r) => {
      const url = r.request().url();
      if (/myself/.test(url)) return r.fulfill({ json: { accountId: 'me' } });
      if (r.request().headers().authorization !== 'Bearer TOK') return r.fulfill({ status: 401, json: {} });
      return r.fulfill({ json: { results: /schedule/.test(url) ? [{ date: today, requiredSeconds: 25200, type: 'WORKING_DAY' }] : [{ issue: { id: 1 }, startDate: today, timeSpentSeconds: 7200 }], metadata: {} } });
    });
    await o.fill('#jira-url', 'https://acme.atlassian.net'); await o.locator('#tempo-token').waitFor();
    await o.click('#tempo-test'); await o.waitForFunction(() => /demande un jeton/.test(document.querySelector('#tempo-result').textContent));
    await o.fill('#tempo-token', 'faux'); await o.click('#tempo-test'); await o.waitForFunction(() => /jeton refusé/.test(document.querySelector('#tempo-result').textContent));
    await o.fill('#tempo-token', 'TOK'); await o.click('#tempo-test'); await o.waitForFunction(() => /^✓/.test(document.querySelector('#tempo-result').textContent));
    same('jeton testé', await o.innerText('#tempo-result'), "✓ Connecté à Tempo. Aujourd'hui : 2 h saisies sur 7 h.");
    await o.locator('#tempo-token').scrollIntoViewIfNeeded(); await o.screenshot({ path: shot('tempo-cloud-reglages.png') });
    await o.fill('#tempo-token', ''); await o.press('#tempo-token', 'Tab'); await o.fill('#jira-url', `${base}/jira`); await o.press('#jira-url', 'Tab');
    await waitFor(o, async () => { const { services } = (await chrome.storage.local.get('settings')).settings; return !services.tempo.token && /127\.0\.0\.1/.test(services.jira.baseUrl); });
    const href = await o.getAttribute('#tempo-evening-result a', 'href');

    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 800 }); await p.goto(href);
    const card = p.locator('.widget-time'); await card.waitFor();
    const values = () => card.locator('li').evaluateAll((all) => all.map((li) => [...li.querySelectorAll('input')].map((i) => i.value)));
    same('lignes', await values(), [['2 h 30', 'PROJ-12', 'Correctif de la connexion lente'], ['1 h', 'GEN-1', 'Réunion'], ['3 h 30', 'GEN-1', 'Divers']]);
    same('total', [await card.locator('.w-count').innerText(), await card.locator('.w-main').innerText()], ['7 h sur 7 h', 'Saisir 7 h dans Tempo']);
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.widget-time, .widget-time *')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1));
    verify('380 px : rien ne déborde', await inside()); await p.screenshot({ path: shot('tempo-evening-380.png') });
    await p.setViewportSize({ width: 470, height: 800 }); verify('470 px : rien ne déborde', await inside()); await p.screenshot({ path: shot('tempo-evening-470.png') });

    // Correction : durée illisible retenue, ligne retirée, ligne ajoutée avec le temps restant ; gardée après rechargement.
    const cell = (n, cls) => card.locator('li').nth(n).locator(cls);
    await cell(0, '.w-time-span').fill('beaucoup'); await cell(0, '.w-time-span').press('Enter'); await card.locator('.w-main').click();
    verify('durée illisible : dite, rien d’écrit', /Durée à écrire/.test(await card.locator('.w-hint').innerText()) && !logs.length);
    await cell(0, '.w-time-span').fill('3h'); await cell(0, '.w-time-span').press('Enter');
    await cell(2, '[title="Retirer cette ligne"]').click(); await card.locator('[title="Ajouter une ligne"]').click();
    same('ligne ajoutée : temps restant', (await values())[2], ['3 h', '', '']);
    await card.locator('.w-main').click(); verify('ticket manquant : dit', /Choisissez le ticket/.test(await card.locator('.w-hint').innerText()) && !logs.length);
    await cell(2, '.w-time-issue').fill('proj-40'); await cell(2, '.w-time-issue').press('Enter');
    await cell(2, '.w-time-note').fill('Entretiens'); await cell(2, '.w-time-note').press('Enter');
    await waitFor(p, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.some((c) => /Entretiens/.test(c.messages.at(-1).text)));
    await p.reload(); await card.waitFor();
    same('corrections gardées', await values(), [['3 h', 'PROJ-12', 'Correctif de la connexion lente'], ['1 h', 'GEN-1', 'Réunion'], ['3 h', 'PROJ-40', 'Entretiens']]);

    // Échec sur la dernière ligne : les deux premières sont faites et ne repartent pas.
    // Stockage lent : l'annonce de la première saisie arrive après la deuxième ; elle ne doit pas ramener la carte en arrière.
    await p.evaluate(() => { const get = chrome.storage.local.get.bind(chrome.storage.local); chrome.storage.local.get = async (...a) => { await new Promise((r) => setTimeout(r, 60)); return get(...a); }; });
    refuse = '40'; await card.locator('.w-main').click(); await card.locator('.w-problem').waitFor();
    same('deux saisies faites', logs.map((l) => [l.timeSpentSeconds, l.originTaskId, l.comment]), [[10800, 12, 'Correctif de la connexion lente'], [3600, 1, 'Réunion']]);
    verify('échec dit', /Période close/.test(await card.locator('.w-hint').innerText()), await card.locator('.w-hint').innerText());
    same('reste à saisir', [await card.locator('li.done').count(), await card.locator('.w-main').innerText()], [2, 'Saisir 3 h dans Tempo']);
    // Entre-temps, une saisie à la main : signalée avant d'écrire.
    refuse = ''; extra = 1800; await card.locator('.w-main').click();
    await p.waitForFunction(() => /Saisir quand même/.test(document.querySelector('.widget-time .w-main').textContent));
    verify('temps en plus : averti, rien d’écrit', /4 h 30/.test(await card.locator('.w-hint').innerText()) && logs.length === 2);
    await card.locator('.w-main').dblclick(); await p.waitForFunction(() => document.querySelectorAll('.widget-time li.done').length === 3);
    same('dernière ligne saisie une seule fois', logs.map((l) => l.originTaskId), [12, 1, 40]);
    verify('plus de bouton', await card.locator('.w-bar').isHidden()); await p.screenshot({ path: shot('tempo-evening-saisi.png') });
    await waitFor(p, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.some((c) => (c.messages.at(-1).text.match(/"saisi": true/g) || []).length === 3));
    await p.reload(); await card.waitFor(); same('gardé saisi', await card.locator('li.done').count(), 3);
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
