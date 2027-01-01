// Onglets de Mia en arrière-plan : recherche dans Outlook sans changer l'onglet affiché ni ouvrir de fenêtre, outils en parallèle
// sur un seul onglet, case décochée (onglet de l'utilisateur), onglet fermé en route, page de Mia fermée ou plantée en pleine tâche,
// connexion demandée (notification, bandeau, page neuve au clic, retour à l'onglet d'avant), page « déconnecté » de Microsoft, agenda.
const { chromium } = require('playwright'); const https = require('https');
const { EXT, ID, tmp, shot, certs, verify, same } = require('../lib');
let needLogin = false;
const site = https.createServer(certs(), (q, r) => { if (needLogin && q.headers.host.startsWith('outlook')) { r.writeHead(302, { location: 'https://login.microsoftonline.com/common/oauth2/authorize' }); return r.end(); } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>Courrier</title><div role="search"><input id="topSearchInput" aria-label="Rechercher"></div><main id="list">Boîte de réception</main><script>
const i = document.querySelector('input'); i.onkeydown = (e) => { if (e.key === 'Enter') { document.getElementById('list').innerText = 'Résultats pour ' + i.value + ' : mail de Camille Martin sur le budget'; history.pushState({}, '', '/mail/search'); } };</script>`); });
(async () => {
  await new Promise((r) => site.listen(0, '127.0.0.1', r)); const to = `127.0.0.1:${site.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('miawindow'), { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=MAP outlook.office.com ${to}, MAP teams.microsoft.com ${to}, MAP login.microsoftonline.com ${to}`, '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const mine = await ctx.newPage(); await mine.goto('https://outlook.office.com/mail/');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const search = (settings, query) => ext.evaluate(async ([settings, query]) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    return (await getToolkit({ ...await getSettings(), ...settings }, {})).run('tab_search', query);
  }, [settings, query]);
  const close = () => ext.evaluate(async () => (await import('/lib/worktabs.js')).closeOpenedWorkTabs());
  const myId = await ext.evaluate(async () => (await chrome.tabs.query({ url: 'https://outlook.office.com/*' }))[0].id);

  // Ce que l'utilisateur verrait bouger : fenêtre créée, changement de fenêtre, onglet affiché.
  await ext.evaluate(() => { globalThis.moved = []; chrome.windows.onCreated.addListener(() => moved.push('fenêtre')); chrome.windows.onFocusChanged.addListener((id) => { if (id !== -1) moved.push('focus'); }); chrome.tabs.onActivated.addListener(() => moved.push('onglet')); });
  const moved = () => ext.evaluate(() => moved.splice(0));
  const miaTabs = () => ext.evaluate(async (id) => (await chrome.tabs.query({ url: ['https://outlook.office.com/*', 'https://login.microsoftonline.com/*'] })).filter((t) => t.id !== id).map((t) => ({ active: t.active, muted: t.mutedInfo.muted, grouped: t.groupId !== -1 })), myId);

  const both = await Promise.all([search({}, { app: 'outlook', query: 'budget' }), search({}, { app: 'outlook', query: 'budget' })]);
  verify('recherche : résultats lus', both.every((t) => /Résultats pour budget/.test(t)), '| onglet de Mia nommé', /onglet \d+ de Mia/.test(both[0]));
  same('un seul onglet, en arrière-plan, muet, dans son groupe', await miaTabs(), [{ active: false, muted: true, grouped: true }]);
  same('   groupe replié', await ext.evaluate(async () => (await chrome.tabGroups.query({})).map((g) => g.collapsed)), [true]);
  same('   rien n’a bougé à l’écran', await moved(), []);
  verify('onglet du modèle : remplacé par celui de Mia', /de Mia/.test(await search({}, { tab_id: myId, query: 'autre' })));
  same('onglet de l’utilisateur intact', new URL(mine.url()).pathname, '/mail/');
  await close(); same('onglet refermé', (await miaTabs()).length, 0);

  verify('case décochée : dans son onglet', !/de Mia/.test(await search({ todoTabs: false }, { app: 'outlook', query: 'budget' })) && new URL(mine.url()).pathname === '/mail/search', '| pas d’autre onglet', (await miaTabs()).length === 0);

  // L'onglet qu'il a sous les yeux : le bon en chat, jamais pour une tâche (to-do, fiche).
  const front = (title) => ext.evaluate(async ([id, title]) => {
    const w = await import('/lib/worktabs.js'); w.setWorkTabsTitle(title);
    await chrome.tabs.update(id, { active: true }); const tab = await chrome.tabs.get(id);
    const real = chrome.windows.getLastFocused; chrome.windows.getLastFocused = async () => ({ id: tab.windowId });
    try { return (await w.searchTab(tab)).tab.id === id; } finally { chrome.windows.getLastFocused = real; }
  }, [myId, title]);
  same('onglet sous les yeux : chat, puis tâche', [await front(''), await front('Mia · Fiche')], [true, false]);
  await close();

  // Onglet fermé par l'utilisateur : un autre s'ouvre à la recherche suivante.
  const drop = () => ext.evaluate(async (id) => { for (const t of await chrome.tabs.query({ url: 'https://outlook.office.com/*' })) if (t.id !== id) await chrome.tabs.remove(t.id); }, myId);
  await search({}, { app: 'outlook', query: 'un' }); await drop();
  verify('onglet fermé : rouvert au besoin', /Résultats pour deux/.test(await search({}, { app: 'outlook', query: 'deux' })) && (await miaTabs()).length === 1);
  await close();

  // Page de Mia refermée en pleine tâche : son onglet part avec elle. Plantée (plus personne ne le prolonge) : le service worker s'en charge.
  const other = await ctx.newPage(); await other.goto(`chrome-extension://${ID}/options/options.html`);
  await other.evaluate(async () => { await (await import('/lib/worktabs.js')).openHidden('https://outlook.office.com/mail/', { title: 'Mia · Test' }); });
  same('tâche en cours', (await miaTabs()).length, 1);
  await other.goto('about:blank'); await other.close();
  for (let i = 0; i < 40 && (await miaTabs()).length; i++) await ext.waitForTimeout(100);
  same('   page de Mia fermée : onglet refermé', (await miaTabs()).length, 0);
  await ext.evaluate(async () => { const w = await import('/lib/worktabs.js'); const t = await w.openHidden('https://outlook.office.com/mail/', {}); await w.sweepMiaTabs(); await chrome.tabs.get(t.id); await w.sweepMiaTabs(Date.now() + 9e5); await chrome.tabs.get(t.id); await w.sweepMiaTabs(Date.now() + 9e5); });
  same('   abandonné : refermé au deuxième passage', (await miaTabs()).length, 0);

  // Connexion demandée hors to-do : une notification, aucun onglet laissé ; au clic, page neuve ; connecté, retour à l'onglet d'avant.
  needLogin = true; await moved();
  const panel = await ctx.newPage(); await panel.setViewportSize({ width: 380, height: 700 }); await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await panel.waitForSelector('#input');
  await ext.bringToFront(); await moved();
  const asked = await search({}, { app: 'outlook', query: 'x' }); await close();
  const state = () => sw.evaluate(async () => ({ notes: Object.keys(await chrome.notifications.getAll()).filter((k) => /^mia-login:/.test(k)).length, tabs: (await chrome.tabs.query({})).filter((t) => /login\.microsoftonline/.test(t.url)).map((t) => ({ id: t.id, active: t.active })), windows: (await chrome.windows.getAll()).length }));
  await search({}, { app: 'outlook', query: 'x' }); await close();
  const wait = await state();
  verify('connexion : dite au modèle', /demande une connexion.*notification/.test(asked), '| une notification', wait.notes === 1, '| aucun onglet laissé', wait.tabs.length === 0, '| rien n’a bougé', !(await moved()).length);
  await panel.bringToFront(); await panel.waitForSelector('#login-note .go');
  same('   bandeau du panneau', await panel.textContent('#login-note .t'), 'Outlook : session expirée');
  await panel.screenshot({ path: shot('login-note-380.png') });
  await panel.click('#login-note .go');
  let shown = []; for (let i = 0; i < 40 && !shown.length; i++) { await ext.waitForTimeout(200); shown = (await state()).tabs; }
  same('   au clic : page de connexion affichée', shown.map((t) => t.active), [true]);
  needLogin = false;
  await sw.evaluate((id) => chrome.tabs.update(id, { url: 'https://outlook.office.com/mail/' }), shown[0].id);
  for (let i = 0; i < 40 && (await miaTabs()).length; i++) await ext.waitForTimeout(250);
  const done = await state();
  same('   connexion faite : tout se referme', [done.notes, (await miaTabs()).length, done.windows], [0, 0, 1]);
  verify('   retour à l’onglet d’avant', await panel.evaluate(async () => (await chrome.tabs.getCurrent()).active), '| bandeau retiré', await panel.isHidden('#login-note'));

  // « Vous vous êtes déconnecté de votre compte » : page sans issue, dans l'onglet de connexion comme dans celui d'où venait l'utilisateur.
  const OUT = 'https://login.microsoftonline.com/common/oauth2/v2.0/logoutsession?x=1';
  same('page « déconnecté » reconnue', await ext.evaluate(async (urls) => { const { signedOut } = await import('/lib/worktabs.js'); return urls.map(signedOut); },
    [OUT, 'https://login.microsoftonline.com/common/oauth2/logout', 'https://login.live.com/logout.srf?id=1', 'https://login.microsoftonline.com/common/oauth2/authorize?next=/logout', 'https://outlook.office.com/mail/', undefined]), [true, true, true, false, false, false]);
  needLogin = true; const dead = await ctx.newPage(); await dead.goto(OUT); await dead.bringToFront();
  const opening = ctx.waitForEvent('page');
  await ext.evaluate(async () => { const w = await import('/lib/worktabs.js'); await w.askLogin('outlook', null); await w.showLogin('outlook'); });
  const signIn = await opening; await signIn.waitForURL(/authorize/);
  await signIn.goto(OUT); await signIn.waitForURL(/authorize/, { timeout: 15000 });
  verify('   après la connexion : Outlook rouvert, connexion redemandée', /authorize/.test(signIn.url()));
  await signIn.goto(OUT); await signIn.waitForTimeout(3500);
  verify('   une seule fois, pas de boucle', /logoutsession/.test(signIn.url()));
  await ext.evaluate(async () => (await import('/lib/worktabs.js')).showLogin('outlook')); await signIn.waitForURL(/authorize/, { timeout: 15000 });
  verify('   nouveau clic : page de connexion, pas « déconnecté »', /authorize/.test(signIn.url()));
  needLogin = false; const closed = signIn.waitForEvent('close'); await signIn.goto('https://outlook.office.com/mail/'); await closed;
  await dead.waitForURL('https://outlook.office.com/mail/', { timeout: 15000 });
  verify('   connecté : l’onglet « déconnecté » d’avant rouvre Outlook', await dead.evaluate(() => document.visibilityState) === 'visible');
  await dead.close();

  // Agenda : même invitation, et relu tout seul une fois la connexion faite.
  needLogin = true;
  const day = (opts) => ext.evaluate(async (opts) => {
    const { saveSettings } = await import('/lib/storage.js'); await saveSettings({ services: { m365: { enabled: true, session: false } }, experimental: { dashboard: true }, dashboard: { source: 'outlook', openCalendar: true } });
    return (await import('/lib/dashboard.js')).dayEvents(opts).then(() => 'lu', (e) => e.message);
  }, opts);
  verify('agenda : connexion demandée, dite', /Outlook demande une connexion/.test(await day({ refresh: true })) && /Outlook demande une connexion/.test(await day({ refresh: true })));
  const cal = await state(); same('   une notification, aucun onglet laissé', [cal.notes, cal.tabs.length], [1, 0]);
  // Reconnecté de lui-même, dans son propre onglet : Mia le voit, relit l'agenda et ne ferme rien.
  needLogin = false; await moved(); const reopened = ctx.waitForEvent('page');
  await mine.goto('https://outlook.office.com/mail/');
  const again = await reopened; await again.waitForURL(/calendar\/view\/week/);
  same('   connexion faite ailleurs : agenda relu', (await state()).notes, 0);
  verify('   en arrière-plan', !(await moved()).length, '| son onglet reste', !mine.isClosed());
  await ctx.close(); site.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
