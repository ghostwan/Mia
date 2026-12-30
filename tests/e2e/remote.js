// Mia à distance : le serveur (native/remote/server.mjs) lance Chromium avec Mia, et le panneau s'ouvre
// dans un autre navigateur, sans extension, en taille téléphone. Ses appels chrome.* passent par le serveur.
const { chromium, devices } = require('playwright');
const { EXT, ID, FIX, tmp, shot, verify, same, waitFor } = require('../lib');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

// Un autre site, sans en-tête CORS : seul le Chrome distant (droits de l'extension) peut le lire.
const site = http.createServer((req, res) => {
  if (req.url === '/lent') { res.writeHead(200, { 'content-type': 'text/plain' }); res.write('un '); setTimeout(() => res.end('deux'), 400); return; }
  if (req.url === '/echo') { let b = ''; req.on('data', (c) => b += c); req.on('end', () => { res.writeHead(201, { 'content-type': 'application/json', 'x-recu': req.headers['x-test'] || '' }); res.end(JSON.stringify({ method: req.method, body: b })); }); return; }
  // Page qui ouvre une fenêtre au toucher, puis fenêtre qui se referme au toucher (connexion en plusieurs fenêtres).
  if (req.url === '/ouvre') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<title>Départ</title><body style="margin:0;height:100vh" onclick="window.open(\'/fenetre\')">'); }
  // Page qui demande une clé d'accès au toucher et affiche l'issue dans son titre.
  if (req.url === '/cle') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<title>Clé</title><body style="margin:0;height:100vh" onclick="document.title=\'Clé clic\';navigator.credentials.get({publicKey:{challenge:new Uint8Array(32),userVerification:\'required\',timeout:60000}}).then(()=>document.title=\'Clé acceptée\',(e)=>document.title=\'Clé \'+e.name)">'); }
  if (req.url === '/fenetre') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<title>Fenêtre</title><body style="margin:0;height:100vh" onclick="window.close()">'); }
  // Faux formulaire de connexion, pour l'écran d'un onglet distant.
  if (req.url === '/login') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<meta name=viewport content="width=device-width"><title>Connexion</title><body style="margin:0;height:2000px"><form onsubmit="event.preventDefault();document.title=\'Bonjour \'+this.q.value"><input name=q onfocus="if(/^Connexion/.test(document.title))document.title=\'Champ actif\'" style="position:absolute;left:20px;top:80px;width:260px;height:44px"></form><script>document.title = \'Connexion \' + (/Headless/.test(navigator.userAgent) ? \'sans écran\' : \'ordinaire\')</script>'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<title>Page distante</title><p>contenu</p>');
});

/** Lance le serveur sur un port libre ; rend son adresse et sa clé, lues dans ce qu'il affiche. */
function startServer() {
  const dir = tmp('remote');
  // Profil d'un Chromium arrêté pendant le rechargement de Mia : elle y est restée désactivée (native/remote/profile.mjs).
  fs.mkdirSync(path.join(dir, 'profil', 'Default'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'profil', 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: { [ID]: { creation_flags: 38, disable_reasons: [4], location: 8, path: EXT } } } }));
  const launcher = path.join(tmp('launcher'), 'hote.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('home')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  // Faux « gh » : note quand le Codespace est gardé allumé (native/remote/awake.mjs) et quand il ne l'est plus.
  const bin = tmp('gh');
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho debut >> "${dir}/gh.txt"\necho mia-allumee\ncat\necho fin >> "${dir}/gh.txt"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, CODESPACE_NAME: 'essai', GITHUB_TOKEN: 'ghu_essai', MIA_REMOTE_AWAKE_EVERY: '300' };
  const child = spawn(process.execPath, [path.join(EXT, 'native/remote/server.mjs'), '--port', '0', '--dir', dir, '--host', launcher], { stdio: ['ignore', 'pipe', 'pipe'], env });
  let out = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Le serveur ne démarre pas :\n${out}`)), 40000);
    const read = (d) => {
      out += d;
      const m = /Sur cette machine : (http:\/\/127\.0\.0\.1:\d+)\/\?k=(\S+)/.exec(out);
      if (m) { clearTimeout(timer); resolve({ child, base: m[1], key: m[2], dir }); }
    };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('exit', (code) => reject(new Error(`Serveur arrêté (code ${code}) :\n${out}`)));
  });
}

(async () => {
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const other = `http://127.0.0.1:${site.address().port}`;
  const { child, base, key, dir } = await startServer();
  const browser = await chromium.launch();
  try {
    // --- Accès : rien sans la clé, ni les pages, ni les appels.
    same('sans clé : page refusée', (await fetch(`${base}/sidepanel/sidepanel.html`)).status, 401);
    same('mauvaise clé refusée', (await fetch(`${base}/?k=nimportequoi`)).status, 401);
    same('sans clé : appels refusés', (await fetch(`${base}/__mia/ops`, { method: 'POST', body: '{}' })).status, 401);
    verify('clé gardée dans un fichier privé', (fs.statSync(path.join(dir, 'cle')).mode & 0o077) === 0);

    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    const errors = [];
    const open = async (p) => { const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); await page.goto(`${base}${p}`); return page; };
    const phone = await open(`/?k=${key}`);
    same('la clé quitte l’adresse', phone.url(), `${base}/sidepanel/sidepanel.html`);
    // Le chat servi par défaut est l'affichage de la page tenue par le Chrome distant (scénario plus bas) ;
    // ?direct=1 garde la page qui tourne sur le téléphone, avec ses appels chrome.* relayés.
    const DIRECT = '/sidepanel/sidepanel.html?direct=1';
    await phone.goto(base + DIRECT);
    same('outillage non servi', (await phone.request.get(`${base}/native/remote/server.mjs`)).status(), 404);
    same('une autre page web ne pilote pas Mia', (await phone.request.post(`${base}/__mia/ops`, { data: {} })).status(), 403);

    // --- Réglages écrits depuis le téléphone, lus par la vraie Mia.
    await phone.evaluate(() => chrome.storage.local.set({ settings: { provider: 'copilot-cli' } }));
    await phone.reload();
    await phone.waitForSelector('#model option', { state: 'attached' });
    verify('pleine page sur le téléphone', await phone.evaluate(() => document.body.classList.contains('full')));
    same('pastille de session à distance sur le logo', await phone.evaluate(() => { const st = getComputedStyle(document.querySelector('.brand .logo'), '::after'); return [st.backgroundColor, st.width, document.querySelector('.topbar .brand').title.slice(0, 14)]; }), ['rgb(18, 184, 134)', '9px', 'Mia à distance']);
    // Icône de l'onglet : celle de Mia, avec la même pastille verte en bas à droite.
    await phone.waitForFunction(() => document.querySelector('link[rel="icon"]').href.startsWith('data:image/png'));
    const tabIcon = () => phone.evaluate(async () => { const img = new Image(); img.src = document.querySelector('link[rel="icon"]').href; await img.decode(); const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 64, 64); return [[...g.getImageData(49, 49, 1, 1).data].join(), g.getImageData(8, 8, 1, 1).data[3] > 0]; });
    same('pastille sur l’icône de l’onglet', await tabIcon(), ['18,184,134,255', true]);
    await phone.evaluate(() => { document.querySelector('link[rel="icon"]').href = '/icons/pages/options.svg'; });
    await phone.waitForFunction(() => document.querySelector('link[rel="icon"]').href.startsWith('data:image/png'));
    same('pastille remise quand l’icône change', (await tabIcon())[0], '18,184,134,255');
    same('version de Mia', await phone.evaluate(() => chrome.runtime.getManifest().version), JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version);

    // --- Une question : l'agent local (faux Copilot) répond par l'hôte natif du Chrome distant, outil compris.
    await phone.fill('#input', 'Combien ai-je d’onglets ?'); await phone.press('#input', 'Enter');
    await phone.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1, null, { timeout: 30000 });
    same('réponse de l’agent local', await phone.$eval('.msg.assistant .body', (e) => e.textContent), /^Tour 1\. Outils: \d{2}.*Onglets: \d/);
    same('étape de l’outil', await phone.$$eval('.steps div', (e) => e.map((x) => x.textContent)), ['› Onglets ouverts']);

    // --- Un second téléphone voit la conversation enregistrée et les changements du premier.
    const second = await open(DIRECT);
    await second.waitForSelector('#model option', { state: 'attached' });
    same('conversation enregistrée dans Mia', await second.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.[0]?.messages?.[0]?.text), 'Combien ai-je d’onglets ?');
    await second.evaluate(() => { window.seen = []; chrome.storage.onChanged.addListener((ch, area) => { if (ch.sonde) window.seen.push([area, ch.sonde.newValue]); }); });
    await phone.evaluate(() => chrome.storage.local.set({ sonde: 1 }));
    await second.waitForFunction(() => window.seen.length === 1);
    same('changement reçu par l’autre téléphone', await second.evaluate(async () => [window.seen, (await chrome.storage.local.get('sonde')).sonde]), [[['local', 1]], 1]);

    // --- Réseau coupé : ce qui s'est passé entre-temps arrive à la reconnexion, sans recharger la page.
    await second.evaluate(() => { window.mark = 'même page'; });
    await ctx.setOffline(true);
    const pendingWrite = second.evaluate(() => chrome.storage.local.set({ horsLigne: 'écrit sans réseau' })); // rejoué au retour du réseau
    await new Promise((r) => setTimeout(r, 1500));
    const elsewhere = await browser.newContext(); const third = await elsewhere.newPage();
    await third.goto(`${base}/?k=${key}`);
    await third.goto(base + DIRECT);
    await third.evaluate(() => chrome.storage.local.set({ sonde: 2 }));
    await ctx.setOffline(false);
    await pendingWrite;
    await second.waitForFunction(() => window.seen.length === 2, null, { timeout: 20000 });
    same('changement manqué rattrapé', await second.evaluate(async () => [window.seen[1], (await chrome.storage.local.get('sonde')).sonde, window.mark]), [['local', 2], 2, 'même page']);
    same('écriture faite sans réseau arrivée', await third.evaluate(async () => { for (let i = 0; i < 50; i++) { const v = (await chrome.storage.local.get('horsLigne')).horsLigne; if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; }), 'écrit sans réseau');
    await elsewhere.close();

    // --- Requêtes vers un autre site : faites par le Chrome distant, réponse reçue au fil de l'eau.
    same('lecture d’un autre site', await phone.evaluate(async (u) => { const r = await fetch(`${u}/echo`, { method: 'POST', headers: { 'x-test': 'oui' }, body: 'bonjour' }); return [r.status, r.ok, r.headers.get('x-recu'), await r.json()]; }, other), [201, true, 'oui', { method: 'POST', body: 'bonjour' }]);
    const streamed = await phone.evaluate(async (u) => { const r = await fetch(`${u}/lent`); const reader = r.body.getReader(); const dec = new TextDecoder(); const first = dec.decode((await reader.read()).value); let rest = ''; for (;;) { const { done, value } = await reader.read(); if (done) break; rest += dec.decode(value); } return [first, rest]; }, other);
    same('réponse reçue par morceaux', streamed, ['un ', 'deux']);
    same('requête interrompue', await phone.evaluate(async (u) => { const c = new AbortController(); const p = fetch(`${u}/lent`, { signal: c.signal }).then((r) => r.text()).catch((e) => e.name); c.abort(); return p; }, other), 'AbortError');

    // --- Onglet ouvert par un outil (pas par un toucher) : il s'ouvre dans le Chrome distant, et Mia le lit.
    const read = await phone.evaluate(async (u) => {
      const tab = await chrome.tabs.create({ url: `${u}/page`, active: false });
      for (let i = 0; i < 100 && (await chrome.tabs.get(tab.id)).status !== 'complete'; i++) await new Promise((r) => setTimeout(r, 50));
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (suffix) => document.title + suffix, args: [' !'] });
      await chrome.tabs.remove(tab.id);
      return [tab.id > 0, result];
    }, other);
    same('page lue dans le Chrome distant', read, [true, 'Page distante !']);
    const failed = await phone.evaluate(() => chrome.tabs.get(99999999).then(() => 'trouvé', (e) => e.message));
    same('erreur de Chrome transmise', failed, /No tab with id/);

    // --- Les autres pages de Mia s'ouvrent sur le téléphone (réglages, to-do).
    const [options] = await Promise.all([ctx.waitForEvent('page'), phone.evaluate(() => chrome.runtime.openOptionsPage())]);
    await options.waitForSelector('input[name="provider"], #provider, [data-tab]', { state: 'attached' });
    same('réglages ouverts sur le téléphone', options.url().replace(/[#?].*/, ''), `${base}/options/options.html`);
    verify('affichage adapté au téléphone', await options.evaluate(() => document.querySelector('meta[name=viewport]') !== null && document.documentElement.scrollWidth <= window.innerWidth + 1), '| largeur', await options.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));

    // --- Empreintes vocales : elles restent dans le Chrome distant (ni lues ni écrasées depuis le téléphone).
    await phone.evaluate(() => chrome.storage.local.set({ voices: { Alice: [1, 2, 3] }, autre: 'gardé' }));
    same('empreintes vocales non écrites du téléphone', await phone.evaluate(() => chrome.tabs.query({}).then(() => chrome.storage.local.getBytesInUse('voices'))), 0);
    const fresh = await open('/todo/todo.html');
    same('ni lues par un téléphone', await fresh.evaluate(() => chrome.storage.local.get(['voices', 'autre'])), { autre: 'gardé' });
    await fresh.close();

    await phone.bringToFront();
    await phone.screenshot({ path: shot('remote-telephone.png') });

    // --- Réglages lisibles dès le chargement (copie jointe à la page), application installable, taille du texte.
    const opts = await ctx.newPage();
    await opts.goto(`${base}/options/options.html#perso`);
    same('copie des réglages jointe à la page', await opts.evaluate(() => [typeof window.__MIA_REMOTE.client, 'snap' in window.__MIA_REMOTE]), ['string', false]);
    same('application web installable', await opts.evaluate(async () => { const m = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json(); const icon = await fetch(m.icons[1].src); return [m.name, m.display, m.start_url, m.icons.map((i) => i.sizes).join(), icon.headers.get('content-type')]; }), ['Mia à distance', 'standalone', '/sidepanel/sidepanel.html', '192x192,512x512', 'image/png']);
    // Fichiers de Mia sous une adresse à empreinte, gardés par le navigateur : rien à redemander à la visite suivante.
    same('scripts et styles gardés par le navigateur', await opts.evaluate(async () => {
      const src = document.querySelector('script[type="module"]').src; const stale = src.replace(/\/v\/[0-9a-f]{12}\//, '/v/000000000000/');
      const head = async (u) => { const r = await fetch(u, { cache: 'no-store' }); return r.status === 200 ? r.headers.get('cache-control') : r.status; };
      return [/\/v\/[0-9a-f]{12}\/options\/options\.js$/.test(src), /\/v\/[0-9a-f]{12}\//.test(document.querySelector('link[rel="stylesheet"]').href), document.querySelectorAll('link[rel="modulepreload"]').length > 5,
        await head(src), await head(stale), await head(src.replace('options/options.js', 'native/mia-host.mjs'))];
    }), [true, true, true, 'public, max-age=31536000, immutable', 'no-store', 404]);
    await opts.waitForSelector('#mia-remote-text');
    const width = () => opts.evaluate(() => [window.innerWidth, document.getElementById('mia-remote-text-value').textContent, localStorage.getItem('mia-remote-text')]);
    same('taille du texte par défaut', await width(), [412, '100 %', null]);
    await opts.click('#mia-remote-text [data-step="1"]'); await opts.click('#mia-remote-text [data-step="1"]');
    await opts.waitForFunction(() => window.innerWidth < 400);
    same('texte agrandi : page plus étroite, donc plus grosse', await width(), [343, '120 %', '1.2']);
    await opts.reload(); await opts.waitForSelector('#mia-remote-text');
    same('taille gardée sur cet appareil', await width(), [343, '120 %', '1.2']);
    await phone.waitForFunction(() => window.innerWidth === 343); // le chat déjà ouvert suit
    same('rien d’écrit dans les réglages partagés', await opts.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)).includes('mia-remote-text')), false);
    await opts.screenshot({ path: shot('remote-texte.png') });
    await opts.click('#mia-remote-text [data-step="-1"]'); await opts.click('#mia-remote-text [data-step="-1"]'); await opts.click('#mia-remote-text [data-step="-1"]');
    same('retour à la taille normale', await width(), [412, '100 %', '1']);
    await opts.close();

    // Onglet de travail (arrière-plan) ouvert juste après un appui : dans le Chrome distant, pas sur le téléphone.
    same('onglet de travail ouvert à distance', await phone.evaluate(async (url) => { document.body.click(); const t = await chrome.tabs.create({ url, active: false }); const real = t.id > 0; if (real) await chrome.tabs.remove(t.id); return real; }, `${other}/travail`), true);

    // --- Dictée : sur le téléphone, la reconnaissance vocale du navigateur (ici simulée) écrit dans la saisie.
    const talk = await ctx.newPage();
    await talk.addInitScript(() => {
      window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.heard = this; } stop() { this.onend(); }
        say(text) { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] }); } };
    });
    await talk.goto(base + DIRECT);
    await talk.waitForSelector('#model option', { state: 'attached' });
    await talk.click('#btn-dictate');
    await talk.waitForFunction(() => window.heard && document.getElementById('btn-dictate').classList.contains('on'));
    await talk.evaluate(() => window.heard.say(' quelles sont mes réunions demain '));
    await talk.waitForFunction(() => document.getElementById('input').value.length > 5);
    same('dictée par la reconnaissance vocale du téléphone', await talk.evaluate(() => [document.getElementById('input').value, window.heard.lang.slice(0, 2), window.heard.continuous]), ['quelles sont mes réunions demain', 'fr', true]);
    await talk.click('#btn-dictate');
    await talk.waitForFunction(() => !document.getElementById('btn-dictate').classList.contains('on'));
    await talk.close();

    // --- Onglets distants : un onglet du Chromium distant affiché sur le téléphone, pour s'y connecter.
    await phone.reload();
    await phone.click('#btn-remote');
    await phone.waitForSelector('#home:not([hidden])');
    verify('accueil des onglets distants', await phone.isVisible('[data-open*="outlook"]'), '| clavier masqué', !(await phone.isVisible('#keys')));
    await phone.fill('#url', `${other}/login`); await phone.press('#url', 'Enter');
    await phone.waitForFunction(() => document.getElementById('view')?.src.length > 1000, null, { timeout: 20000 });
    const tabs = async () => (await (await phone.request.get(`${base}/__mia/screen/tabs`)).json()).filter((t) => t.url.endsWith('/login'));
    same('le site voit un navigateur ordinaire', (await tabs())[0]?.title, 'Connexion ordinaire');
    const box = await phone.locator('#view').boundingBox();
    // Le champ du formulaire, dans l'image. Chrome ignore les touchers reçus juste après le chargement d'une page : nouvel essai tant que le champ n'est pas actif.
    for (let i = 0; i < 8 && (await tabs())[0]?.title !== 'Champ actif'; i++) {
      await phone.touchscreen.tap(box.x + 100, box.y + 100);
      await waitFor(phone, async (u) => (await (await fetch(u)).json()).some((t) => t.title === 'Champ actif'), `${base}/__mia/screen/tabs`, { timeout: 1500 }).catch(() => {});
    }
    same('toucher rejoué : champ actif', (await tabs())[0]?.title, 'Champ actif');
    await phone.fill('#text', 'alixe@exemple.fr');
    await phone.fill('#text', 'alice@exemple.fr'); // correction du clavier : seule la différence part
    await phone.click('#enter');
    await waitFor(phone, async (u) => (await (await fetch(u)).json()).some((t) => t.title.startsWith('Bonjour')), `${base}/__mia/screen/tabs`, { timeout: 15000 }).catch(() => {});
    same('toucher et saisie rejoués dans l’onglet distant', (await tabs())[0]?.title, 'Bonjour alice@exemple.fr');
    await phone.screenshot({ path: shot('remote-onglet.png') });
    same('adresse non web refusée', (await phone.request.post(`${base}/__mia/screen/open`, { headers: { 'x-mia-remote': '1' }, data: { url: 'file:///etc/passwd' } })).status(), 400);
    await phone.click('#tabs');
    // La flèche de la barre revient à la page précédente de l'onglet, pas à la liste.
    await phone.fill('#url', `${other}/`);
    await phone.press('#url', 'Enter');
    await waitFor(phone, async (u) => (await (await fetch(u)).json()).some((t) => t.title === 'Page distante'), `${base}/__mia/screen/tabs`);
    await phone.click('#back');
    await waitFor(phone, async (u) => (await (await fetch(u)).json()).some((t) => /\/login$/.test(t.url)), `${base}/__mia/screen/tabs`);
    verify('flèche : page précédente de l’onglet distant', /screen\.html\?t=/.test(phone.url()));
    // Fenêtre ouverte par la page affichée : l'écran la suit, puis revient à la page quand elle se referme.
    await phone.fill('#url', `${other}/ouvre`);
    await phone.press('#url', 'Enter');
    await phone.waitForFunction(() => document.getElementById('view')?.src.length > 500);
    const start = new URL(phone.url()).searchParams.get('t');
    const tapView = async () => { const b = await phone.locator('#view').boundingBox(); await phone.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
    const shown = async (title) => { for (let i = 0; i < 40; i++) { const id = new URL(phone.url()).searchParams.get('t'); if ((await (await phone.request.get(`${base}/__mia/screen/tabs`)).json()).find((t) => t.id === id)?.title === title) return id; if (i % 8 === 7) await tapView(); await phone.waitForTimeout(250); } return null; };
    await tapView();
    const popup = await shown('Fenêtre');
    verify('fenêtre ouverte par la page : l’écran la suit', !!popup && popup !== start);
    await phone.waitForFunction(() => document.getElementById('view')?.src.length > 500);
    await tapView();
    same('fenêtre refermée : retour à la page', await shown('Départ'), start);
    // Demande de clé d'accès : elle échoue aussitôt au lieu d'attendre une fenêtre que personne ne verra.
    const keyTab = (await (await phone.request.post(`${base}/__mia/screen/open`, { headers: { 'x-mia-remote': '1' }, data: { url: `${other.replace('127.0.0.1', 'mia.localhost')}/cle` } })).json()).id;
    await phone.goto(`${base}/__mia/screen.html?t=${keyTab}`);
    await phone.waitForFunction(() => document.getElementById('view')?.src.length > 500);
    await phone.waitForTimeout(500);
    await tapView();
    const keyTitle = async () => { for (let i = 0; i < 24; i++) { const t = (await (await phone.request.get(`${base}/__mia/screen/tabs`)).json()).find((x) => x.title.startsWith('Clé '))?.title; if (t) return t; if (i % 8 === 7) await tapView(); await phone.waitForTimeout(250); } return 'toujours en attente'; };
    same('clé d’accès : la demande échoue aussitôt', await keyTitle(), 'Clé NotAllowedError');
    await phone.goto(`${base}/__mia/screen.html`);
    await phone.waitForSelector('#list li');
    for (let i = 0; i < 6 && await phone.$('#list li .icon'); i++) { await phone.click('#list li .icon'); await phone.waitForTimeout(400); } // une fenêtre a pu s'ouvrir en double
    await phone.waitForSelector('#empty:not([hidden])');
    same('onglet distant fermé', (await tabs()).length, 0);
    // --- Chat tenu par le Chrome distant : la réponse arrive même si le téléphone ferme la page entre-temps.
    let chat = await ctx.newPage();
    chat.on('pageerror', (e) => errors.push(e.message));
    await chat.addInitScript(() => {
      window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.heard = this; } stop() { this.onend(); }
        say(text) { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] }); } };
    });
    await chat.goto(`${base}/sidepanel/sidepanel.html`);
    await chat.waitForSelector('#input');
    verify('chat distant : aucun appel chrome.* sur le téléphone', await chat.evaluate(() => !window.chrome?.storage));
    same('chat distant : mise en page de Mia', await chat.$eval('#btn-send', (b) => getComputedStyle(b).borderRadius !== '0px' && b.getBoundingClientRect().width > 20), true);
    verify('chat distant : pastille et onglets distants', await chat.evaluate(() => document.documentElement.classList.contains('mia-remote') && !!document.getElementById('btn-remote')));
    await chat.click('#btn-dictate');
    await chat.waitForFunction(() => window.heard);
    const store = await ctx.newPage(); await store.goto(base + DIRECT); // accès au stockage de Mia
    await store.waitForSelector('#model option', { state: 'attached' });
    await store.evaluate(async () => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, transcription: { ...settings.transcription, lexicon: { enabled: true, entries: [{ term: 'ZHA', variants: ['zed hache a'] }] } } } }); });
    // Android redonne la phrase à chaque mot : écrite une seule fois.
    await chat.evaluate(() => { const r = ['Question', 'Question dictée'].map((transcript) => [{ transcript }]); window.heard.onresult({ results: r }); });
    same('chat distant : langue de Mia, pas celle du téléphone', await chat.evaluate(() => window.heard.lang), 'fr-FR');
    same('chat distant : dictée dans la saisie', await chat.inputValue('#input'), 'Question dictée');
    // Envoyer pendant la dictée : un seul appui arrête le micro et envoie.
    await chat.evaluate(() => window.heard.onresult({ results: [[{ transcript: 'Question dictée' }], [{ transcript: 'sur zed hache a' }]] }));
    await chat.click('#btn-send');
    await chat.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Question dictée')) && !document.getElementById('btn-dictate').classList.contains('on'));
    verify('chat distant : envoi direct pendant la dictée', true);
    verify('chat distant : lexique appliqué à la dictée', await chat.evaluate(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Question dictée sur ZHA'))));
    verify('chat distant : le modèle sait que c\'est dicté', await waitFor(store, async () => JSON.stringify(await chrome.storage.local.get(null)).includes('Message dicté')));
    await store.close();
    await chat.waitForFunction(() => document.querySelector('.msg.assistant:not(.live) .body') && !document.querySelector('.msg.assistant.live'), null, { timeout: 20000 });
    // Le navigateur du téléphone n'annonce pas la fin de l'écoute : la flèche envoie quand même, et le micro s'éteint.
    await chat.click('#btn-dictate');
    await chat.waitForFunction(() => document.getElementById('btn-dictate').classList.contains('on'));
    await chat.evaluate(() => { window.heard.say('Micro muet'); window.heard.stop = () => {}; });
    await chat.click('#btn-send');
    await chat.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Micro muet')) && !document.getElementById('btn-dictate').classList.contains('on'));
    verify('chat distant : envoi même si la fin de la dictée n\'est jamais annoncée', true);
    await chat.waitForFunction(() => document.querySelector('.msg.assistant:not(.live) .body') && !document.querySelector('.msg.assistant.live'), null, { timeout: 20000 });
    await chat.fill('#input', 'Reste-t-il du café ?');
    // Le téléphone passe en arrière-plan juste avant l'envoi (ce que sa page signale d'elle-même en vrai).
    await chat.evaluate(() => fetch('/__mia/mirror/input', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: JSON.stringify({ me: window.miaMirror.id, visible: false }) }));
    await chat.press('#input', 'Enter');
    await chat.waitForSelector('.msg.user');
    // Notifications : un appareil abonné est réveillé quand la réponse se termine sans personne devant le chat.
    // Le message est vide et signé par la clé du serveur ; le texte se lit ensuite derrière la clé.
    const pushed = [];
    const pushSite = http.createServer((req, res) => { pushed.push({ auth: req.headers.authorization, length: req.headers['content-length'] }); res.writeHead(201); res.end(); });
    await new Promise((r) => pushSite.listen(0, '127.0.0.1', r)); pushSite.unref(); // un échec en route ne doit pas retenir le test
    same('notifications : abonnement accepté', (await chat.request.post(`${base}/__mia/push/subscribe`, { headers: { 'x-mia-remote': '1' }, data: { endpoint: `http://127.0.0.1:${pushSite.address().port}/envoi` } })).status(), 200);
    same('notifications : service worker servi pour tout le site', (await chat.request.get(`${base}/__mia/sw.js`)).headers()['service-worker-allowed'], '/');
    await chat.close(); // le téléphone s'en va pendant la réponse
    await waitFor(second, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.some((c) => c.messages?.some((m, i) => m.text === 'Reste-t-il du café ?' && c.messages[i + 1]?.role === 'assistant')), null, { timeout: 20000 });
    for (let i = 0; i < 80 && !pushed.length; i++) await new Promise((r) => setTimeout(r, 250)); // la réponse se termine sans personne devant le chat
    chat = await ctx.newPage();
    chat.on('pageerror', (e) => errors.push(e.message));
    await chat.goto(`${base}/sidepanel/sidepanel.html`);
    await chat.waitForSelector('.msg.assistant .body');
    await chat.waitForFunction(() => /^Tour \d+\./.test([...document.querySelectorAll('.msg.assistant:not(.live) .body')].at(-1)?.textContent || ''), null, { timeout: 20000 });
    same('chat distant : question et réponse retrouvées au retour', [await chat.$$eval('.msg.user', (e) => e.at(-1).textContent.trim()), await chat.$$eval('.msg.assistant .body', (e) => /^Tour \d+\./.test(e.at(-1).textContent))], ['Reste-t-il du café ?', true]);
    {
      const [, t, k] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(pushed[0]?.auth || '') || [];
      const [h, c, sig] = (t || '').split('.');
      const raw = Buffer.from(k || '', 'base64url');
      const pub = raw.length === 65 ? require('crypto').createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' }) : null;
      verify('notifications : envoi signé par la clé du serveur, sans contenu', !!pub && pushed[0].length === '0' && require('crypto').verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), pushed);
      same('notifications : clé publique annoncée au téléphone', await (await chat.request.get(`${base}/__mia/push/key`)).text(), k);
      const last = await (await chat.request.get(`${base}/__mia/push/last`)).json();
      same('notifications : texte lu derrière la clé', [last.title, /^Tour \d+\./.test(last.body)], ['Mia a répondu', true]);
      same('notifications : texte refusé sans la clé', (await fetch(`${base}/__mia/push/last`)).status, 401);
      // Chat affiché : pas de notification.
      const before = pushed.length;
      await chat.fill('#input', 'Et du thé ?');
      await chat.press('#input', 'Enter');
      await chat.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .body').length >= 2 && !document.querySelector('.msg.assistant.live'), null, { timeout: 20000 });
      await chat.waitForTimeout(1200);
      same('notifications : rien quand le chat est affiché', pushed.length, before);
      pushSite.close();
    }
    same('chat distant : saisie vidée après l’envoi', await chat.inputValue('#input'), '');
    // Nouveauté touchée sur le téléphone : sa conversation s'ouvre dans le chat distant ; retouchée, elle est reprise.
    {
      const back = await second.evaluate(async () => { const s = await chrome.storage.local.get(null); return [s.settings || {}, (s.conversations || s.convIndex.map((i) => s['conv:' + i])).find((c) => c.messages?.some((m) => m.text === 'Et du thé ?')).id]; });
      const news = await open('/changelog/changelog.html');
      const line = news.locator('.askable', { hasText: 'Minuteur pour mesurer' }).first();
      for (const label of ['nouveauté touchée : conversation où elle est accrochée', 'retouchée : même conversation']) {
        const [talk] = await Promise.all([ctx.waitForEvent('page'), line.tap()]);
        await talk.waitForFunction(() => document.querySelector('#context .t')?.textContent.includes('Minuteur pour mesurer') && document.querySelector('.msg.assistant:not(.live) .body'), null, { timeout: 20000 });
        same(label, await talk.locator('.msg.user').count(), 1);
        await talk.screenshot({ path: shot('remote-nouveaute.png') });
        await talk.close();
      }
      await news.close();
      // Boutons de la to-do : la demande va au chat distant, dans une conversation neuve, et le téléphone s'y rend.
      await second.evaluate(async (convId) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, todoSources: { ids: ['chats'] }, features: { ...settings?.features, todo: true } }, todos: [{ id: 't1', title: 'Relire le contrat', source: 'chat', createdAt: Date.now(), updatedAt: Date.now(), convId }] }); }, back[1]);
      const list = await open('/todo/todo.html');
      const inChat = async (button, label, ready, arg) => {
        await list.locator(button).first().tap();
        await list.waitForURL(/sidepanel\/sidepanel\.html/);
        await list.waitForFunction(ready, arg, { timeout: 20000 }).catch(async (e) => { console.log(await list.evaluate(() => [location.href, document.body.innerText.slice(0, 1500)])); throw e; });
        verify(`to-do, ${label}`, true);
        await list.screenshot({ path: shot(`remote-todo-${button.replace(/\W/g, '')}.png`) });
        await list.goBack();
        await list.waitForSelector('.fix');
      };
      const answered = (text) => { const u = [...document.querySelectorAll('.msg.user')]; return u.length === 1 && u[0].textContent.includes(text) && !!document.querySelector('.msg.assistant:not(.live) .body'); };
      await inChat('#refresh', '« Actualiser » : demande envoyée', answered, '/todo');
      await inChat('.treat', '« Traiter » : demande envoyée', answered, 'Relire le contrat');
      await inChat('.fix', '« Corriger » : tâche citée au-dessus de la saisie', () => !document.querySelector('.msg.user') && document.getElementById('chips')?.textContent.includes('Relire le contrat'));
      await inChat('.conv-link', '« Ouvrir la conversation » : conversation d’origine', () => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Et du thé ?')));
      await list.close();
      await second.evaluate((s) => chrome.storage.local.set({ settings: s }), back[0]);
      await chat.goto(`${base}/sidepanel/sidepanel.html?conv=${back[1]}`);
      await chat.waitForFunction(() => [...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('Et du thé ?')));
    }
    // Place dans la conversation gardée sur l'appareil : retrouvée quand la page est rechargée (retour sur le téléphone).
    await chat.setViewportSize({ width: 412, height: 420 });
    await chat.waitForFunction(() => { const l = document.getElementById('messages'); return l.scrollHeight - l.clientHeight > 300; });
    await chat.$eval('#messages', (l) => { l.scrollTop = 120; });
    await chat.waitForFunction(() => JSON.parse(localStorage.getItem('mia-remote-place') || '{}').top === 120);
    await chat.reload();
    await chat.waitForSelector('.msg.assistant .body');
    await chat.waitForFunction(() => Math.abs(document.getElementById('messages').scrollTop - 120) < 3, null, { timeout: 8000 });
    verify('chat distant : place retrouvée après rechargement', true);
    await chat.evaluate(() => localStorage.removeItem('mia-remote-place'));
    await chat.reload();
    await chat.waitForSelector('.msg.assistant .body');
    await chat.waitForFunction(() => { const l = document.getElementById('messages'); return l.scrollTop > 100 && l.scrollHeight - l.scrollTop - l.clientHeight < 80; }, null, { timeout: 8000 });
    verify('chat distant : sans place gardée, ouvert sur le dernier message', true);
    await chat.setViewportSize({ width: 412, height: 915 });
    // Mise à jour depuis le téléphone : état lisible derrière la clé, application refusée à une autre page web
    // (le déroulé complet, sur un vrai dépôt, est dans unit/remote-update.mjs).
    const upd = await (await chat.request.get(`${base}/__mia/update`)).json();
    verify('mise à jour : état de la branche annoncé', typeof upd.available === 'boolean' && typeof upd.behind === 'number', upd);
    same('mise à jour : refusée sans l’en-tête de Mia', (await chat.request.post(`${base}/__mia/update`)).status(), 403);
    same('mise à jour : état refusé sans la clé', (await fetch(`${base}/__mia/update`)).status, 401);
    // Un bouton qui ouvre une page de Mia l'ouvre sur le téléphone.
    await Promise.all([chat.waitForURL(/options\/options\.html/), chat.click('#btn-settings')]);
    verify('chat distant : réglages ouverts sur le téléphone', /options\/options\.html/.test(chat.url()));
    await chat.goto(`${base}/sidepanel/sidepanel.html`);
    await chat.waitForSelector('.msg.assistant .body');
    await chat.screenshot({ path: shot('remote-chat.png') });

    // --- Codespace gardé allumé : seulement avec les « Fonctions à l'essai », et tant que le chat est affiché.
    {
      const seen = () => (fs.existsSync(path.join(dir, 'gh.txt')) ? fs.readFileSync(path.join(dir, 'gh.txt'), 'utf8').trim().split('\n') : []);
      const until = async (want) => { for (let i = 0; i < 60 && seen().join() !== want.join(); i++) await new Promise((r) => setTimeout(r, 200)); return seen(); };
      const trial = (on) => second.evaluate(async (v) => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, trial: v } } }); }, on);
      const visible = (v) => chat.evaluate((on) => fetch('/__mia/mirror/input', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: JSON.stringify({ me: window.miaMirror.id, visible: on }) }), v);
      same('gardé allumé : rien sans les fonctions à l’essai', seen(), []);
      await trial(true);
      same('gardé allumé : chat affiché', await until(['debut']), ['debut']);
      await visible(false);
      same('gardé allumé : relâché quand le chat est masqué', await until(['debut', 'fin']), ['debut', 'fin']);
      await visible(true);
      same('gardé allumé : repris au retour', await until(['debut', 'fin', 'debut']), ['debut', 'fin', 'debut']);
      await trial(false);
      same('gardé allumé : coupé avec le réglage', await until(['debut', 'fin', 'debut', 'fin']), ['debut', 'fin', 'debut', 'fin']);
    }

    await phone.goto(base + DIRECT);
    await phone.waitForSelector('#model option', { state: 'attached' });

    // --- Mia rechargée (mise à jour) : le pont se rouvre, le téléphone recharge sa page et reprend.
    await phone.evaluate(() => { window.mark = 'avant'; chrome.runtime.reload(); });
    await phone.waitForFunction(() => window.mark === undefined && document.querySelector('#model option'), null, { timeout: 30000 });
    same('reprise après rechargement de Mia', await phone.evaluate(async () => (await chrome.storage.local.get('autre')).autre), 'gardé');
    // Le chat distant aussi : sa page est rouverte dans le Chromium relancé.
    await chat.waitForFunction(() => document.querySelector('#model option') && !document.querySelector('.msg'), null, { timeout: 30000 });
    await chat.fill('#input', 'Encore là ?');
    await chat.press('#input', 'Enter');
    await chat.waitForSelector('.msg.assistant .body', { timeout: 20000 });
    verify('chat distant : reprise après rechargement de Mia', true);
    verify('aucune erreur de page', !errors.length, errors);
  } finally {
    await browser.close();
    child.removeAllListeners('exit'); child.kill();
    site.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exitCode = 1; });
