// Fenêtre de Mia : recherche dans Outlook sans toucher à l'onglet de l'utilisateur, outils en parallèle sur un seul onglet, case
// décochée (onglet de l'utilisateur), tâche de fond (fenêtre réduite), fenêtre fermée en route.
const { chromium } = require('playwright'); const https = require('https');
const { EXT, ID, tmp, certs, verify, same } = require('../lib');
const site = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>Courrier</title><div role="search"><input id="topSearchInput" aria-label="Rechercher"></div><main id="list">Boîte de réception</main><script>
const i = document.querySelector('input'); i.onkeydown = (e) => { if (e.key === 'Enter') { document.getElementById('list').innerText = 'Résultats pour ' + i.value + ' : mail de Camille Martin sur le budget'; history.pushState({}, '', '/mail/search'); } };</script>`); });
(async () => {
  await new Promise((r) => site.listen(0, '127.0.0.1', r)); const to = `127.0.0.1:${site.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('miawindow'), { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=MAP outlook.office.com ${to}, MAP teams.microsoft.com ${to}`, '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const mine = await ctx.newPage(); await mine.goto('https://outlook.office.com/mail/');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const search = (settings, query) => ext.evaluate(async ([settings, query]) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    return (await getToolkit({ ...await getSettings(), ...settings }, {})).run('tab_search', query);
  }, [settings, query]);
  const windows = () => ext.evaluate(async () => (await chrome.windows.getAll({ populate: true })).map((w) => w.tabs.length));
  const close = () => ext.evaluate(async () => (await import('/lib/worktabs.js')).closeOpenedWorkTabs());
  const myId = await ext.evaluate(async () => (await chrome.tabs.query({ url: 'https://outlook.office.com/*' }))[0].id);

  const both = await Promise.all([search({}, { app: 'outlook', query: 'budget' }), search({}, { app: 'outlook', query: 'budget' })]);
  verify('recherche : résultats lus', both.every((t) => /Résultats pour budget/.test(t)), '| onglet de Mia nommé', /onglet \d+ de Mia/.test(both[0]));
  same('un seul onglet, dans une seule fenêtre à part', (await windows()).length, 2); same('   un onglet', (await windows())[1], 1);
  verify('onglet du modèle : remplacé par celui de Mia', /de Mia/.test(await search({}, { tab_id: myId, query: 'autre' })));
  same('onglet de l’utilisateur intact', new URL(mine.url()).pathname, '/mail/');
  await close(); same('fenêtre refermée', (await windows()).length, 1);

  verify('case décochée : dans son onglet', !/de Mia/.test(await search({ todoTabs: false }, { app: 'outlook', query: 'budget' })) && new URL(mine.url()).pathname === '/mail/search', '| pas de fenêtre', (await windows()).length === 1);

  // L'onglet qu'il a sous les yeux : le bon en chat, jamais pour une tâche (to-do, fiche).
  const front = (title) => ext.evaluate(async ([id, title]) => {
    const w = await import('/lib/worktabs.js'); w.setWorkTabsTitle(title);
    await chrome.tabs.update(id, { active: true }); const tab = await chrome.tabs.get(id);
    const real = chrome.windows.getLastFocused; chrome.windows.getLastFocused = async () => ({ id: tab.windowId });
    try { return (await w.searchTab(tab)).tab.id === id; } finally { chrome.windows.getLastFocused = real; }
  }, [myId, title]);
  same('onglet sous les yeux : chat, puis tâche', [await front(''), await front('Mia · Fiche')], [true, false]);
  await close();

  // Fenêtre fermée par l'utilisateur : une autre s'ouvre à la recherche suivante.
  await search({}, { app: 'outlook', query: 'un' });
  await ext.evaluate(async () => { const me = (await chrome.tabs.getCurrent()).windowId; for (const w of await chrome.windows.getAll()) if (w.id !== me) await chrome.windows.remove(w.id); });
  verify('fenêtre fermée : rouverte au besoin', /Résultats pour deux/.test(await search({}, { app: 'outlook', query: 'deux' })) && (await windows()).length === 2);
  await close();

  // Le code de l'extension n'est pas importable depuis l'extérieur du service worker : même appel que lui.
  const min = await sw.evaluate(async () => { const w = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: false, state: 'minimized' }); const s = !!w.id && w.tabs.length === 1; await chrome.windows.remove(w.id); return s; });
  verify('tâche de fond : Chrome accepte une fenêtre réduite', min);
  await ctx.close(); site.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
