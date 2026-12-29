// Repères de l'en-tête : décochés au départ, activés dans les réglages, sprint lu dans Jira, effacés un à un sans masquer de bouton.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

let hits = 0;
const server = http.createServer((req, res) => {
  hits++;
  const path = new URL(req.url, 'http://x').pathname;
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (path === '/rest/api/2/field') return json([{ id: 'customfield_9', name: 'Team', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:atlassian-team' } }, { id: 'customfield_7', schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } }]);
  const q = new URL(req.url, 'http://x').searchParams;
  if (path === '/rest/api/2/issue/PROJ-3') return json({ fields: { customfield_9: { id: 'u3', name: 'Data' } } });
  if (q.get('fields') === 'customfield_9') return json({ issues: [{ fields: { customfield_9: { id: 'u1', name: 'Paiement' } } }, { fields: { customfield_9: { id: 'u2', name: 'Mobile' } } }] });
  if (/cf\[9\]/.test(q.get('jql'))) return json({ issues: [43, 44, 44].map((id) => ({ fields: { customfield_7: [{ id, state: 'active', name: `Sprint ${id}`, goal: 'Paiement' }] } })) });
  if (path === '/rest/api/2/search/jql') return json({ issues: [{ fields: { customfield_7: [{ id: 42, state: 'active', name: 'Sprint 42', goal: 'Fiabiliser la synchronisation hors ligne et préparer le paiement', startDate: '2026-12-21T09:00:00Z', endDate: '2099-01-08T18:00:00Z' }] } }] });
  return json({}, 404);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('head-info'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const errors = []; ctx.on('page', (x) => x.on('pageerror', (e) => errors.push(e.message)));
    const p = await ctx.newPage(); await p.setViewportSize({ width: 1400, height: 800 });
    await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#app-version:not([hidden])');
    verify('décoché au départ :', await p.isHidden('#head-info'));

    const o = await ctx.newPage(); await o.setViewportSize({ width: 1100, height: 800 });
    await o.goto(`chrome-extension://${id}/options/options.html#perso`); await o.waitForSelector('#head-info', { state: 'attached' });
    await o.evaluate(() => document.querySelector('[data-tab="perso"]').click());
    verify('réglages : détail replié :', await o.isHidden('#head-detail'));
    for (const k of ['time', 'date', 'week', 'sprint', 'goal']) { await o.locator(`#head-${k}`).check(); await waitFor(o, async (x) => (await chrome.storage.local.get('settings')).settings?.headInfo?.[x], k); }
    await o.locator('#head-detail').waitFor();
    await o.waitForFunction(() => document.getElementById('head-status').textContent.includes('activez le service Jira'));
    await p.locator('.hi-time').waitFor();
    same('sans Jira : heure, date et semaine', await p.locator('#head-info > span').evaluateAll((l) => l.map((x) => x.className)), ['hi-time', 'hi-date', 'hi-week']);
    same('sans Jira : aucune requête', hits, 0);

    await sw.evaluate(async (baseUrl) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, services: { jira: { enabled: true, baseUrl } } } }); }, `http://127.0.0.1:${server.address().port}`);
    await p.bringToFront(); await p.locator('.hi-sprint').waitFor();
    same('sprint lu dans Jira', await p.locator('.hi-sprint').innerText(), 'Sprint 42');
    verify('thème et dates au survol :', /Thème : Fiabiliser[\s\S]*Du 21 décembre/.test(await p.locator('.hi-goal').getAttribute('title')));

    // En rétrécissant : dans l'ordre, avant tout bouton, et rien ne déborde.
    // Équipes : proposées d'après le champ Team ; cochées, leur sprint remplace celui de mes tickets.
    await o.bringToFront(); await o.locator('#head-team-list label', { hasText: 'Mobile' }).waitFor();
    same('une seule lecture du sprint (2 requêtes) et des équipes (2)', hits, 4);
    await o.waitForFunction(() => /^Sprint trouvé : Sprint 42, 1 ticket à vous/.test(document.getElementById('head-status').textContent));
    await o.locator('#head-team-list label', { hasText: 'Mobile' }).locator('input').check();
    await o.waitForFunction(() => /^Sprint trouvé : Sprint 44, 2 tickets de votre équipe/.test(document.getElementById('head-status').textContent));
    await o.fill('#head-team-ticket', 'PROJ-3'); await o.click('#head-team-add');
    await o.locator('#head-team-list label', { hasText: 'Data' }).waitFor();
    same('équipes', await o.locator('#head-team-list label').evaluateAll((l) => l.map((x) => [x.textContent.trim(), x.querySelector('input').checked])), [['Data', true], ['Mobile', true], ['Paiement', false]]);
    await o.waitForFunction(() => /de vos équipes/.test(document.getElementById('head-status').textContent));
    await p.bringToFront(); await p.waitForFunction(() => document.querySelector('.hi-sprint')?.textContent === 'Sprint 44');
    await o.bringToFront(); for (const t of ['Data', 'Mobile']) await o.locator('#head-team-list label', { hasText: t }).locator('input').uncheck();
    await p.bringToFront(); await p.waitForFunction(() => document.querySelector('.hi-sprint')?.textContent === 'Sprint 42');
    // La fenêtre à 470 px garde l'heure : « Quoi de neuf » et la version partent avant elle.
    await p.setViewportSize({ width: 470, height: 800 }); await p.locator('.hi-time').waitFor(); await p.setViewportSize({ width: 1400, height: 800 }); await p.locator('.hi-goal').waitFor();
    const gone = []; let button = false, over = false;
    const look = () => p.evaluate(() => { const t = document.querySelector('header.topbar'); return { shown: ['goal', 'week', 'date', 'sprint', 'time'].filter((k) => document.querySelector(`.hi-${k}`)?.offsetWidth), more: !document.getElementById('btn-more').hidden, over: t.scrollWidth > t.clientWidth }; });
    same('large : tout est visible', (await look()).shown.length, 5);
    for (let w = 1400; w >= 160; w -= 10) {
      await p.setViewportSize({ width: w, height: 800 }); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const s = await look();
      for (const k of ['goal', 'week', 'date', 'sprint', 'time']) if (!s.shown.includes(k) && !gone.includes(k)) gone.push(k);
      if (s.more && s.shown.length) button = true;
      // Sous 240 px, les boutons qui restent toujours visibles débordent d’eux-mêmes : les repères n’y sont plus.
      if (s.over && (w >= 240 || s.shown.length)) over = true;
    }
    same('ordre d’effacement', gone, ['goal', 'week', 'date', 'sprint', 'time']);
    verify('jamais à la place d’un bouton :', !button, '| rien ne déborde :', !over);

    await o.bringToFront(); await o.locator('#head-week').uncheck();
    await p.bringToFront(); await p.setViewportSize({ width: 1400, height: 800 });
    await p.waitForFunction(() => !document.querySelector('.hi-week') && document.querySelector('.hi-goal')?.offsetWidth);
    await o.bringToFront(); await o.locator('#head-week').check();
    await p.waitForFunction(() => document.querySelector('.hi-week')); await o.reload();
    await o.evaluate(() => document.querySelector('[data-tab="perso"]').click());
    await o.waitForFunction(() => document.getElementById('head-status').textContent.startsWith('Sprint trouvé : Sprint 42'));
    same('aucune erreur', errors, []);
    await o.locator('#head-team-list label', { hasText: 'Mobile' }).locator('input').check(); await o.waitForFunction(() => /Sprint 44/.test(document.getElementById('head-status').textContent));
    await o.locator('#head-status').scrollIntoViewIfNeeded(); await o.screenshot({ path: shot('head-info-options.png') });
    await p.bringToFront(); await p.waitForSelector('.hi-week');
    // Pleine page, puis panneau latéral (fenêtre compagne : même en-tête).
    const snap = async (page, name) => { await page.waitForTimeout(150); await page.screenshot({ path: shot(name), clip: { x: 0, y: 0, width: page.viewportSize().width, height: 60 } }); };
    for (const w of [1400, 1000, 700, 470, 380]) { await p.setViewportSize({ width: w, height: 300 }); await snap(p, `head-info-${w}.png`); }
    const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
    const side = await ctx.newPage(); await side.setViewportSize({ width: 560, height: 300 });
    await side.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${win}`); await side.locator('.hi-time').waitFor({ state: 'attached' });
    for (const w of [560, 470, 380]) {
      await side.setViewportSize({ width: w, height: 300 }); await snap(side, `head-info-panel-${w}.png`);
      verify(`panneau ${w} px : rien ne déborde :`, await side.evaluate(() => { const t = document.querySelector('header.topbar'); return t.scrollWidth <= t.clientWidth; }));
    }
  } finally { await ctx.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
