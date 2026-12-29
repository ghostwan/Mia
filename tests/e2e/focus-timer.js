// Minuteur de focus : décoché au départ ; /focus, outil du modèle et carte de ticket le lancent ; pause, reprise, clôture sans
// Tempo puis avec (ce qui est écrit = ce qui est montré, une seule fois), erreur Tempo sans perte ; 380 et 470 px.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

let base, turns = [], offered = [], refuse = false; const logs = [];
const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/v1/models') return json({ data: [{ id: 'mock' }] });
    if (path === '/v1/chat/completions') {
      offered = (JSON.parse(raw).tools || []).map((t) => t.function.name);
      const next = turns.shift() ?? 'Entendu.';
      const delta = typeof next === 'string' ? { content: next } : { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: next.tool, arguments: JSON.stringify(next.args || {}) } }] };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    }
    if (path === '/jira/rest/api/2/myself') return json({ name: 'lea', key: 'lea' });
    if (path.startsWith('/jira/rest/api/2/issue/')) return json({ id: '10012', key: 'PROJ-12', fields: { summary: 'Connexion lente', status: { name: 'En cours' } }, transitions: [] });
    if (path === '/jira/rest/tempo-timesheets/4/worklogs') { if (refuse) return json({ message: 'Période close' }, 400); logs.push(JSON.parse(raw)); return json({ ok: true }); }
    return json({}, 404);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('focus-timer'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const put = (more) => sw.evaluate(async (m) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, ...m }, panelMode: 'global' }); }, more);
    const focus = () => sw.evaluate(async () => (await chrome.storage.local.get('focus')).focus || []);
    await put({ provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } });
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 800 });
    await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
    const ask = async (text, ...then) => { const n = await p.locator('.msg.assistant:not(.live) .actions').count(); turns = then; await p.fill('#input', text); await p.press('#input', 'Enter'); await p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n + 1); };
    const bar = p.locator('#focus'); const name = async () => (await bar.locator('.t').innerText()).trim();
    const inside = () => p.evaluate(() => [...document.querySelectorAll('#focus, #focus *')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1));
    // Recule le début : le temps passé, sans attendre.
    const spend = (min) => sw.evaluate(async (m) => { const { focus: list } = await chrome.storage.local.get('focus'); await chrome.storage.local.set({ focus: list.map((f) => (f.since ? { ...f, since: f.since - m * 60000 } : f)) }); }, min);

    await put({ experimental: { focusTimer: false } }); await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return !(await getSettings()).experimental.focusTimer; });
    await ask('Bonjour'); verify('coupé : ni outil ni bandeau :', !offered.includes('focus_start') && await bar.isHidden());
    await put({ experimental: { focusTimer: true, ticketCard: true } });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).experimental.focusTimer; });

    // La commande apparaît dès la case cochée, panneau ouvert.
    await p.click('#input'); await p.keyboard.type('/foc'); await p.waitForFunction(() => /Lancer le minuteur/.test(document.body.innerText));

    // Commande directe, sans modèle ; pause, reprise, clôture sans Tempo.
    await p.fill('#input', '/focus Préparer la rétro de l’équipe et la suite des actions'); await p.press('#input', 'Escape'); await p.press('#input', 'Enter');
    await bar.locator('.focus-time').waitFor();
    same('lancé par /focus', await name(), 'Préparer la rétro de l’équipe et la suite des actions');
    await spend(85); await p.waitForFunction(() => /^1:25:/.test(document.querySelector('.focus-time').textContent));
    verify('380 px : rien ne déborde :', await inside()); await p.screenshot({ path: shot('focus-380.png') });
    await bar.locator('[title="Mettre en pause"]').click(); await bar.locator('[title="Reprendre"]').waitFor();
    same('en pause', await bar.locator('.pin-state').innerText(), 'en pause');
    await bar.locator('[title="Reprendre"]').click(); await bar.locator('[title="Arrêter et noter la durée"]').click();
    await bar.locator('.focus-form').waitFor();
    same('sans Tempo : durée et ticket, pas de saisie', [await bar.locator('.focus-form input').count(), await bar.locator('.focus-form input').first().inputValue(), await bar.locator('.w-main').innerText()], [2, '1 h 25', 'Terminer']);
    await bar.locator('.focus-form input').first().fill('blabla'); await bar.locator('.w-main').click();
    verify('durée illisible : dit :', (await bar.locator('.focus-note').innerText()).startsWith('Durée à écrire'));
    await bar.locator('.focus-form input').first().fill('1h15'); await bar.locator('.w-main').click();
    await waitFor(p, async () => (await chrome.storage.local.get('focus')).focus[0].endedAt);
    same('durée corrigée gardée', [(await focus())[0].ms, (await focus())[0].logged, await bar.isHidden()], [75 * 60000, undefined, true]);

    // Tempo activé : lancé par la carte, arrêté par le modèle, saisi tel que montré.
    await put({ services: { jira: { enabled: true, baseUrl: `${base}/jira` }, tempo: { enabled: true, hoursPerDay: 7, defaultIssue: 'PROJ-1', comment: 'Développement' } } });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).services.tempo.enabled; });
    await ask('PROJ-12 ?', '```ticket\n{"cle":"PROJ-12"}\n```');
    await p.locator('.w-title').waitFor(); await p.locator('[title="Démarrer le minuteur sur ce ticket"]').click();
    await bar.locator('.focus-time').waitFor(); same('lancé par la carte', await name(), 'PROJ-12 · Connexion lente');
    await spend(40);
    await ask('Je m\'arrête', { tool: 'focus_stop' }, 'Vérifiez la durée en haut.');
    await bar.locator('.focus-form').waitFor();
    const inputs = () => bar.locator('.focus-form input').evaluateAll((all) => all.map((x) => x.value));
    same('formulaire', [await inputs(), await bar.locator('.w-main').innerText(), logs.length], [['40 min', 'PROJ-12', 'Développement'], 'Saisir dans Tempo', 0]);
    verify('380 px : rien ne déborde :', await inside()); await p.screenshot({ path: shot('focus-tempo-380.png') });
    await p.setViewportSize({ width: 470, height: 800 }); verify('470 px : rien ne déborde :', await inside()); await p.screenshot({ path: shot('focus-tempo-470.png') });
    refuse = true; await bar.locator('.focus-form input').first().fill('45 min'); await bar.locator('.w-main').click();
    await bar.locator('.focus-note.bad').waitFor();
    same('refus de Tempo : dit, rien de perdu', [await bar.locator('.focus-note').innerText(), await inputs(), !!(await focus())[0].endedAt], ['Tempo a répondu 400 : Période close', ['45 min', 'PROJ-12', 'Développement'], false]);
    refuse = false; await bar.locator('.w-main').dblclick();
    await waitFor(p, async () => (await chrome.storage.local.get('focus')).focus[0].logged);
    const today = await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    same('saisi une seule fois, tel que montré', logs, [{ worker: 'lea', started: today, timeSpentSeconds: 2700, comment: 'Développement', originTaskId: 10012 }]);
    await p.waitForFunction(() => document.querySelector('#focus').hidden);

    // Changement de sujet : le précédent est clos et signalé ; suppression.
    await ask('Je démarre', { tool: 'focus_start', args: { issue: 'PROJ-3' } }, 'C\'est parti.'); await bar.locator('.focus-time').waitFor();
    await p.fill('#input', '/focus PROJ-4 Revue'); await p.press('#input', 'Escape'); await p.press('#input', 'Enter');
    await p.waitForFunction(() => /PROJ-4/.test(document.querySelector('#focus').textContent));
    verify('précédent clos, signalé :', (await p.locator('#banner').innerText()).includes('PROJ-3'), await name());
    await bar.locator('[title="Arrêter et noter la durée"]').click(); await bar.locator('[title="Supprimer cette session"]').click();
    await p.waitForFunction(() => document.querySelector('#focus').hidden);
    same('supprimée', (await focus()).map((f) => f.issue), ['PROJ-3', 'PROJ-12', '']);
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})();
