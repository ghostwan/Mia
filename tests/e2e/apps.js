// Applications locales (expérimental) : autorisation dans les réglages, section « Applications » de « Mes pages »
// (Ouvrir lance le serveur par le vrai hôte natif puis ouvre l'onglet, Arrêter), app.json modifié = à réautoriser.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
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
  fs.writeFileSync(path.join(apps, 'demo/server.mjs'), `import { createServer } from 'node:http'; createServer((q, r) => r.end('<title>DEMO_OK</title>DEMO_OK')).listen(${port}, '127.0.0.1');`);

  const profile = tmp('apps-profile');
  const launcher = path.join(tmp('apps-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1100, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const setSettings = (patch) => sw.evaluate(async (p) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings || {}), ...p } }); }, patch);

  // Désactivée par défaut : pas de section dans « Mes pages ».
  const pages = await ctx.newPage(); pages.on('pageerror', (e) => errors.push(e.message));
  await pages.goto(`chrome-extension://${ID}/viewer/pages.html`);
  await pages.waitForTimeout(500);
  console.log('désactivée: section masquée', await pages.isHidden('#apps-sec'));

  // Réglages : la case révèle le dossier et la liste ; l'app est à autoriser, commande affichée.
  await setSettings({ apps: { dir: apps, approved: {} } });
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${ID}/options/options.html#services`);
  await opt.waitForSelector('#exp-apps'); await opt.waitForTimeout(400);
  console.log('réglages: détail masqué', await opt.isHidden('#apps-detail'));
  await opt.check('#exp-apps');
  await opt.waitForSelector('#apps li.app');
  const row = await opt.textContent('#apps li.app');
  console.log('   app listée', row.includes('Démo') && row.includes('non autorisée'), '| commande montrée', await opt.textContent('#apps .app-cmd') === 'node server.mjs');
  await opt.click('#apps li.app button:has-text("Autoriser")');
  await opt.waitForSelector('#apps li.app button:has-text("Ouvrir")');
  const approved = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.apps.approved.demo);
  console.log('   autorisée (empreinte de app.json)', /^[0-9a-f]{64}$/.test(approved || ''));

  // « Mes pages » : la section apparaît, Ouvrir lance le serveur et ouvre le site.
  await pages.reload();
  await pages.waitForSelector('#apps-grid .app');
  console.log('mes pages: section', await pages.isVisible('#apps-sec'), '| arrêtée', /Arrêtée/.test(await pages.textContent('#apps-grid .app .state')));
  await pages.screenshot({ path: shot('apps-pages.png') });
  await pages.click('#apps-grid .app button[aria-label="Retoucher avec Mia"]');
  const pend = await sw.evaluate(() => new Promise((r) => { const t = Date.now(); (function poll() { chrome.storage.session.get('pending').then(({ pending }) => (pending || Date.now() - t > 3000 ? r(pending) : setTimeout(poll, 100))); })(); }));
  console.log('   retoucher avec Mia: demande pré-remplie, non envoyée', /Retouche mon app « Démo » \(id demo\)/.test(pend?.text || '') && pend.autoSend === false);
  const [tab] = await Promise.all([ctx.waitForEvent('page'), pages.click('#apps-grid .app button:has-text("Ouvrir")')]);
  await tab.waitForLoadState();
  console.log('   ouvrir: serveur lancé et onglet ouvert', tab.url() === `http://localhost:${port}/`, '| contenu', (await tab.textContent('body')).includes('DEMO_OK'));
  await tab.close();
  await pages.waitForFunction(() => /En marche/.test(document.querySelector('#apps-grid .app .state')?.textContent || ''));
  console.log('   en marche', true, '| pid gardé hors du profil', fs.existsSync(path.join(home, '.mia/apps/demo.pid')));
  await pages.screenshot({ path: shot('apps-pages-running.png') });

  // Arrêter.
  await pages.click('#apps-grid .app button:has-text("Arrêter")');
  await pages.waitForFunction(() => /Arrêtée/.test(document.querySelector('#apps-grid .app .state')?.textContent || ''));
  let down = false; try { await fetch(`http://localhost:${port}`); } catch { down = true; }
  console.log('   arrêter: serveur arrêté', down);

  // app.json modifié (commande changée) : l'autorisation ne vaut plus, l'hôte refuserait de lancer.
  fs.writeFileSync(path.join(apps, 'demo/app.json'), JSON.stringify({ ...appJson, start: ['node', 'autre.mjs'] }));
  await pages.reload();
  await pages.waitForSelector('#apps-grid .app');
  await pages.screenshot({ path: shot('apps-pages-reauth.png') });
  console.log('app.json modifié: à réautoriser', /^À réautoriser$/.test(await pages.textContent('#apps-grid .app .state')), '| bouton Autoriser vers les apps', /options\.html#services\/apps$/.test(await pages.getAttribute('#apps-grid .app a.button', 'href') || ''), '| pas de bouton Ouvrir', !(await pages.$('#apps-grid .app button:has-text("Ouvrir")')));
  await opt.click('#apps-refresh');
  await opt.waitForFunction(() => /à autoriser de nouveau/.test(document.querySelector('#apps li.app')?.textContent || ''));
  console.log('   réglages: signalé', true, '| nouvelle commande montrée', await opt.textContent('#apps .app-cmd') === 'node autre.mjs');
  await opt.screenshot({ path: shot('apps-settings.png'), fullPage: false });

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
  const [gen, created] = await Promise.all([ctx.waitForEvent('page'), tk('create_app', { id: 'suivi', name: 'Suivi équipe', description: 'Qui fait quoi', files: [{ path: 'index.html', content: index }, { path: 'js/app.js', content: "document.title += ' OK'" }] })]);
  await gen.waitForLoadState();
  console.log('create_app: carte', created.title === 'Créer l’application « Suivi équipe » ?'.replace('’', "'"), '| aperçu des fichiers et du serveur', /index\.html/.test(created.fields) && /servis par Mia/.test(created.fields),
    '| onglet ouvert', /^http:\/\/localhost:\d+\/$/.test(gen.url()) && (await gen.textContent('#h')) === 'SUIVI_V1', '| script de l’app', (await gen.title()) === 'Suivi OK',
    '| autorisée', await sw.evaluate(async () => /^[0-9a-f]{64}$/.test((await chrome.storage.local.get('settings')).settings.apps.approved.suivi || '')), '| lien donné', created.out.includes('[Suivi équipe](http://localhost:'));
  const read = await tk('read_app', { id: 'suivi' });
  console.log('   read_app: fichiers lus', read.out.includes('===== index.html') && read.out.includes('SUIVI_V1') && read.out.includes('Servie par Mia'));
  const updated = await tk('update_app', { id: 'suivi', files: [{ path: 'index.html', content: index.replace('SUIVI_V1', 'SUIVI_V2') }] });
  await gen.waitForFunction(() => document.getElementById('h')?.textContent === 'SUIVI_V2', null, { timeout: 10000 }).catch(() => {});
  console.log('update_app: carte', /Retoucher/.test(updated.title), '| même onglet rechargé', (await gen.textContent('#h').catch(() => '')) === 'SUIVI_V2', '| pas de nouvel onglet', ctx.pages().filter((p) => p.url().startsWith(gen.url())).length === 1);
  // Retouche ciblée (edits) : seul le passage change ; aperçu en − / + ; passage introuvable ou ambigu refusé avant la carte.
  const edited = await tk('update_app', { id: 'suivi', edits: [{ path: 'index.html', old: 'SUIVI_V2', new: 'SUIVI_V3' }, { path: 'js/app.js', old: "' OK'", new: "' OK3'" }] });
  await gen.waitForFunction(() => document.getElementById('h')?.textContent === 'SUIVI_V3', null, { timeout: 10000 }).catch(() => {});
  const onDisk = fs.readFileSync(path.join(apps, 'suivi/index.html'), 'utf8');
  console.log('update_app edits: aperçu', /index\.html — retouche\n− SUIVI_V2\n\+ SUIVI_V3/.test(edited.fields), '| fichier retouché, reste intact', onDisk === index.replace('SUIVI_V1', 'SUIVI_V3'),
    '| onglet rechargé', (await gen.textContent('#h').catch(() => '')) === 'SUIVI_V3', '| 2e fichier', (await gen.title()) === 'Suivi OK3');
  const missing = await tk('update_app', { id: 'suivi', edits: [{ path: 'index.html', old: 'ABSENT', new: 'x' }] });
  const twice = await tk('update_app', { id: 'suivi', edits: [{ path: 'index.html', old: 'i', new: 'x' }] });
  const nofile = await tk('update_app', { id: 'suivi', edits: [{ path: 'inconnu.js', old: 'a', new: 'b' }] });
  console.log('   refusés avant la carte: introuvable', /apparaît 0 fois/.test(missing.refused || ''), '| ambigu', /apparaît \d+ fois.*élargir/.test(twice.refused || ''), '| fichier absent', /introuvable/.test(nofile.refused || ''),
    '| rien d’écrit', fs.readFileSync(path.join(apps, 'suivi/index.html'), 'utf8') === onDisk);
  const listed = await tk('list_apps', {});
  console.log('   list_apps', listed.out.includes('suivi | Suivi équipe') && listed.out.includes('créée par Mia'));
  await opt.click('#apps-refresh');
  await opt.waitForFunction(() => /servis par Mia/.test(document.getElementById('apps').textContent));
  console.log('   réglages: app créée listée', true);
  await gen.close();
  console.log('   serveur de l’app arrêté', await opt.evaluate(async (dir) => { const { stopApp } = await import('/lib/apps.js'); return (await stopApp({ apps: { dir } }, 'suivi')).stopped; }, apps));

  // Décochée : la section disparaît.
  await opt.uncheck('#exp-apps');
  await pages.waitForFunction(() => document.getElementById('apps-sec').hidden);
  console.log('décochée: section masquée', true);
  console.log('   outils retirés du chat', !(await tk('list_apps', {})).has);
  console.log('ERRORS:', errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
