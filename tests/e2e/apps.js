// Applications locales (expérimental) : autorisation dans les réglages, section « Applications » de « Mes pages »
// (Ouvrir lance le serveur par le vrai hôte natif puis ouvre l'onglet, Arrêter), app.json modifié = à réautoriser.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
const fs = require('fs');
const net = require('net');
const path = require('path');

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
(async () => {
  const port = await freePort();
  const apps = tmp('apps-dir');
  const home = tmp('apps-home');
  fs.mkdirSync(path.join(apps, 'demo'));
  const appJson = { name: 'Démo', description: 'Serveur de test', start: ['node', 'server.mjs'], url: `http://localhost:${port}` };
  fs.writeFileSync(path.join(apps, 'demo/app.json'), JSON.stringify(appJson));
  fs.writeFileSync(path.join(apps, 'demo/server.mjs'), `import { createServer } from 'node:http'; createServer((q, r) => setTimeout(() => r.end('<title>DEMO_OK</title>DEMO_OK'), q.headers['sec-fetch-mode'] === 'navigate' ? 1000 : 0)).listen(${port}, '127.0.0.1');`); // page lente à s'ouvrir, serveur qui répond aussitôt à l'hôte

  const profile = tmp('apps-profile');
  const launcher = path.join(tmp('apps-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1100, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  // Page d'une app, repérée par son adresse : le panneau latéral, qui s'affiche avec l'onglet, est aussi une « page » nouvelle.
  const appPage = async (url) => { for (let i = 0; i < 150; i++) { const p = ctx.pages().find((x) => url.test(x.url())); if (p) return p; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`Aucun onglet ${url}`); };
  const demoUrl = new RegExp(`^http://localhost:${port}/$`);
  const demoTabs = () => sw.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => (t.pendingUrl || t.url).startsWith(u)).length, `http://localhost:${port}/`);
  const setSettings = (patch) => sw.evaluate(async (p) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings || {}), ...p } }); }, patch);

  // Désactivée par défaut : pas de section dans « Mes pages ».
  const pages = await ctx.newPage(); pages.on('pageerror', (e) => errors.push(e.message));
  await pages.goto(`chrome-extension://${ID}/viewer/pages.html`);
  await pages.waitForTimeout(500);
  verify('désactivée: section masquée', await pages.isHidden('#apps-sec'));

  // Réglages : la case révèle le dossier et la liste ; l'app est à autoriser, commande affichée.
  await setSettings({ apps: { dir: apps, approved: {} } });
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${ID}/options/options.html#functions`);
  await opt.waitForSelector('#exp-apps'); await opt.waitForTimeout(400);
  verify('réglages: détail masqué', await opt.isHidden('#apps-detail'));
  await opt.check('#exp-apps');
  await opt.waitForSelector('#apps li.app');
  const row = await opt.textContent('#apps li.app');
  verify('   app listée', row.includes('Démo') && row.includes('non autorisée'), '| commande montrée', await opt.textContent('#apps .app-cmd') === 'node server.mjs');
  await opt.click('#apps li.app button:has-text("Autoriser")');
  await opt.waitForSelector('#apps li.app button:has-text("Ouvrir")');
  const approved = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.apps.approved.demo);
  verify('   autorisée (empreinte de app.json)', /^[0-9a-f]{64}$/.test(approved || ''));

  // « Mes pages » : la section apparaît, Ouvrir lance le serveur et ouvre le site.
  await pages.reload();
  await pages.waitForSelector('#apps-grid .app');
  verify('mes pages: section', await pages.isVisible('#apps-sec'), '| arrêtée', /Arrêtée/.test(await pages.textContent('#apps-grid .app .state')));
  await pages.screenshot({ path: shot('apps-pages.png') });
  await pages.click('#apps-grid .app button[aria-label="Retoucher avec Mia"]');
  const pend = await sw.evaluate(() => new Promise((r) => { const t = Date.now(); (function poll() { chrome.storage.session.get('pending').then(({ pending }) => (pending || Date.now() - t > 3000 ? r(pending) : setTimeout(poll, 100))); })(); }));
  verify('   retoucher avec Mia: demande pré-remplie, non envoyée', /Retouche mon app « Démo » \(id demo\)/.test(pend?.text || '') && pend.autoSend === false);
  await pages.click('#apps-grid .app button:has-text("Ouvrir")');
  const tab = await appPage(demoUrl);
  verify('   ouvrir: serveur lancé et onglet ouvert', tab.url() === `http://localhost:${port}/`, '| contenu', (await tab.textContent('body')).includes('DEMO_OK'));
  await tab.close();
  await pages.waitForFunction(() => /En marche/.test(document.querySelector('#apps-grid .app .state')?.textContent || ''));
  verify('   en marche', true, '| pid gardé hors du profil', fs.existsSync(path.join(home, '.mia/apps/demo.pid')));
  await pages.screenshot({ path: shot('apps-pages-running.png') });

  // Arrêter.
  await pages.click('#apps-grid .app button:has-text("Arrêter")');
  await pages.waitForFunction(() => /Arrêtée/.test(document.querySelector('#apps-grid .app .state')?.textContent || ''));
  let down = false; try { await fetch(`http://localhost:${port}`); } catch { down = true; }
  verify('   arrêter: serveur arrêté', down);

  // Raccourci sur le chat du nouvel onglet : case décochée par défaut, réglages sans newTabShortcuts.apps.
  const home2 = await ctx.newPage(); home2.on('pageerror', (e) => errors.push(e.message));
  await home2.setViewportSize({ width: 380, height: 800 });
  await home2.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await home2.waitForSelector('.empty h2');
  const pin = '.nt-shortcut[data-shortcut="app:demo"]';
  verify('raccourci: aucun par défaut', !(await home2.$(pin)) && !(await opt.isChecked('#apps .app-pin input')));
  await opt.check('#apps .app-pin input');
  await home2.waitForSelector(pin);
  verify('   coché: bouton au nom de l’app', await home2.textContent(pin) === 'Démo');
  await home2.click(pin);
  await home2.waitForFunction((s) => !document.querySelector(s).disabled, pin);
  verify('   premier clic: un onglet', await demoTabs() === 1);
  await home2.click(pin);
  await home2.waitForFunction((s) => !document.querySelector(s).disabled, pin);
  verify('   second clic, page encore en train de s’ouvrir: même onglet', await demoTabs() === 1);
  const viaPin = await appPage(demoUrl);
  verify('   clic: serveur démarré et app ouverte', (await viaPin.textContent('body')).includes('DEMO_OK'));
  await home2.click(pin);
  await home2.waitForFunction((s) => !document.querySelector(s).disabled, pin);
  verify('   page ouverte: toujours le même onglet', await demoTabs() === 1);
  await viaPin.close();
  // Plusieurs raccourcis, nom très long : rien ne déborde à 380 px.
  await opt.evaluate(async () => {
    const { saveSettings } = await import('/lib/storage.js');
    await saveSettings({ apps: { approved: { x1: 'a', x2: 'a', x3: 'a' } }, features: { todo: true }, newTabShortcuts: { todo: true, record: true, apps: { x1: 'Suivi de l’équipe au nom vraiment très long', x2: 'Arbre git', x3: 'Budget' } } });
  });
  await home2.waitForFunction(() => document.querySelectorAll('.nt-shortcut').length === 6);
  verify('   six raccourcis à 380 px: rien ne déborde', await home2.$eval('.nt-shortcuts', (n) => n.scrollWidth <= n.clientWidth + 1 && [...n.children].every((b) => b.scrollWidth <= b.clientWidth && b.offsetHeight < 40)));
  await home2.screenshot({ path: shot('apps-shortcuts-380.png') });
  await home2.setViewportSize({ width: 470, height: 800 });
  await home2.screenshot({ path: shot('apps-shortcuts-470.png') });
  // App absente de l'ordinateur : signalée dans les réglages, raccourci retirable.
  await opt.reload();
  await opt.waitForSelector('#apps li:has-text("Arbre git")');
  await opt.locator('#apps').screenshot({ path: shot('apps-shortcuts-settings.png') });
  await opt.click('#apps li:has-text("Arbre git") button');
  await home2.waitForFunction(() => !document.querySelector('.nt-shortcut[data-shortcut="app:x2"]'));
  verify('   app absente: raccourci retiré', true);

  // app.json modifié (commande changée) : l'autorisation ne vaut plus, l'hôte refuserait de lancer.
  fs.writeFileSync(path.join(apps, 'demo/app.json'), JSON.stringify({ ...appJson, start: ['node', 'autre.mjs'] }));
  await pages.reload();
  await pages.waitForSelector('#apps-grid .app');
  await pages.screenshot({ path: shot('apps-pages-reauth.png') });
  verify('app.json modifié: à réautoriser', /^À réautoriser$/.test(await pages.textContent('#apps-grid .app .state')), '| bouton Autoriser vers les apps', /options\.html#services\/apps$/.test(await pages.getAttribute('#apps-grid .app a.button', 'href') || ''), '| pas de bouton Ouvrir', !(await pages.$('#apps-grid .app button:has-text("Ouvrir")')));
  await opt.click('#apps-refresh');
  await opt.waitForFunction(() => /à autoriser de nouveau/.test(document.querySelector('#apps li.app')?.textContent || ''));
  verify('   réglages: signalé', true, '| nouvelle commande montrée', await opt.textContent('#apps .app-cmd') === 'node autre.mjs');
  await opt.screenshot({ path: shot('apps-settings.png'), fullPage: false });
  await home2.click(pin);
  await home2.waitForSelector('#banner:not([hidden])');
  verify('   raccourci: erreur expliquée, lien vers les apps', /autorisez-la/.test(await home2.textContent('#banner')) && !!(await home2.$('#banner a')));
  await home2.screenshot({ path: shot('apps-shortcuts-error.png') });
  await home2.close();

  // Créée depuis le chat (outil create_app, après validation) : fichiers écrits par l'hôte, servis par Mia,
  // autorisée d'office, ouverte dans un onglet ; retouchée par update_app (même adresse, onglet rechargé).
  const tk = (name, args) => opt.evaluate(async ([n, a]) => {
    const { getToolkit } = await import('/lib/tools.js');
    const { getSettings } = await import('/lib/storage.js');
    const kit = await getToolkit(await getSettings());
    const refused = await kit.check(n, a);
    if (refused) return { refused };
    const card = await kit.confirmation(n, a);
    return { has: kit.names.includes(n), title: card?.title || '', fields: (card?.fields || []).map((f) => (f.show ? f.show(a) : a[f.key])).join(' / '), out: await kit.run(n, a) };
  }, [name, args]);
  const index = '<!doctype html><title>Suivi</title><h1 id="h">SUIVI_V1</h1><script src="js/app.js"></script>';
  const created = await tk('create_app', { id: 'suivi', name: 'Suivi équipe', description: 'Qui fait quoi', files: [{ path: 'index.html', content: index }, { path: 'js/app.js', content: "document.title += ' OK'" }] });
  const gen = await appPage(/^http:\/\/localhost:4[89]\d\d\/$/);
  await gen.waitForLoadState();
  verify('create_app: carte', created.title === 'Créer l’application « Suivi équipe » ?'.replace('’', "'"), '| aperçu des fichiers et du serveur', /index\.html/.test(created.fields) && /servis par Mia/.test(created.fields),
    '| onglet ouvert', /^http:\/\/localhost:\d+\/$/.test(gen.url()) && (await gen.textContent('#h')) === 'SUIVI_V1', '| script de l’app', (await gen.title()) === 'Suivi OK',
    '| autorisée', await sw.evaluate(async () => /^[0-9a-f]{64}$/.test((await chrome.storage.local.get('settings')).settings.apps.approved.suivi || '')), '| lien donné', created.out.includes('[Suivi équipe](http://localhost:'));
  const read = await tk('read_app', { id: 'suivi' });
  verify('   read_app: fichiers lus', read.out.includes('===== index.html') && read.out.includes('SUIVI_V1') && read.out.includes('Servie par Mia'));
  const updated = await tk('update_app', { id: 'suivi', files: [{ path: 'index.html', content: index.replace('SUIVI_V1', 'SUIVI_V2') }] });
  await gen.waitForFunction(() => document.getElementById('h')?.textContent === 'SUIVI_V2', null, { timeout: 10000 }).catch(() => {});
  verify('update_app: carte', /Retoucher/.test(updated.title), '| même onglet rechargé', (await gen.textContent('#h').catch(() => '')) === 'SUIVI_V2', '| pas de nouvel onglet', ctx.pages().filter((p) => p.url().startsWith(gen.url())).length === 1);
  // Retouche ciblée (edits) : seul le passage change ; aperçu en − / + ; passage introuvable ou ambigu refusé avant la carte.
  const edited = await tk('update_app', { id: 'suivi', edits: [{ path: 'index.html', old: 'SUIVI_V2', new: 'SUIVI_V3' }, { path: 'js/app.js', old: "' OK'", new: "' OK3'" }] });
  await gen.waitForFunction(() => document.getElementById('h')?.textContent === 'SUIVI_V3', null, { timeout: 10000 }).catch(() => {});
  const onDisk = fs.readFileSync(path.join(apps, 'suivi/index.html'), 'utf8');
  verify('update_app edits: aperçu', /index\.html — retouche\n− SUIVI_V2\n\+ SUIVI_V3/.test(edited.fields), '| fichier retouché, reste intact', onDisk === index.replace('SUIVI_V1', 'SUIVI_V3'),
    '| onglet rechargé', (await gen.textContent('#h').catch(() => '')) === 'SUIVI_V3', '| 2e fichier', (await gen.title()) === 'Suivi OK3');
  // Code long : la carte le montre jusqu'au bout (valider autorise l'app à s'exécuter).
  const long = `// ${'x'.repeat(5000)}\nFIN_DU_FICHIER`;
  const whole = await opt.evaluate(async (a) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    return (await (await getToolkit(await getSettings())).confirmation('update_app', a)).fields.map((f) => f.show(a)).join(' / ');
  }, { id: 'suivi', files: [{ path: 'js/long.js', content: long }], edits: [{ path: 'index.html', old: 'SUIVI_V3', new: long }] });
  verify('update_app: code montré en entier', whole.includes(long) && whole.split('FIN_DU_FICHIER').length - 1 === 2);
  const missing = await tk('update_app', { id: 'suivi', edits: [{ path: 'index.html', old: 'ABSENT', new: 'x' }] });
  const twice = await tk('update_app', { id: 'suivi', edits: [{ path: 'index.html', old: 'i', new: 'x' }] });
  const nofile = await tk('update_app', { id: 'suivi', edits: [{ path: 'inconnu.js', old: 'a', new: 'b' }] });
  verify('   refusés avant la carte: introuvable', /apparaît 0 fois/.test(missing.refused || ''), '| ambigu', /apparaît \d+ fois.*élargir/.test(twice.refused || ''), '| fichier absent', /introuvable/.test(nofile.refused || ''),
    '| rien d’écrit', fs.readFileSync(path.join(apps, 'suivi/index.html'), 'utf8') === onDisk);
  const listed = await tk('list_apps', {});
  verify('   list_apps', listed.out.includes('suivi | Suivi équipe') && listed.out.includes('créée par Mia'));
  await opt.click('#apps-refresh');
  await opt.waitForFunction(() => /servis par Mia/.test(document.getElementById('apps').textContent));
  verify('   réglages: app créée listée', true);
  await gen.close();
  verify('   serveur de l’app arrêté', await opt.evaluate(async (dir) => { const { stopApp } = await import('/lib/apps.js'); return (await stopApp({ apps: { dir } }, 'suivi')).stopped; }, apps));

  // Décochée : la section disparaît.
  await opt.uncheck('#exp-apps');
  await pages.waitForFunction(() => document.getElementById('apps-sec').hidden);
  verify('décochée: section masquée', true);
  verify('   outils retirés du chat', !(await tk('list_apps', {})).has);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
