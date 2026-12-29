// Icône et nom d'un onglet choisis par l'utilisateur : clic droit (atelier au-dessus de la saisie), outils tab_icon,
// rename_tab et rename_conversation du chat. Tenus face à un site qui les change, retrouvés au rechargement, rendus sur demande.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const { join } = require('path');
const { EXT, ID, FIX, tmp, shot } = require('../lib');

const ROCKET = 'M12 3c3 2 4.5 5 4.5 8.5v5h-9v-5C7.5 8 9 5 12 3Z', BOAT = 'M3 15h18l-3 5H6ZM12 3v12M12 4l6 8h-6';
let path = ROCKET, call = null, toolResult = '';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url.endsWith('.png') || req.url === '/favicon.ico') { res.setHeader('content-type', 'image/svg+xml'); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>'); }
    if (req.method === 'GET') {
      // Images intégrées (data:) interdites par la page « stricte », seulement signalées par « /signale ».
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(req.url.startsWith('/strict') ? { 'content-security-policy': "default-src 'none'; img-src 'self'" } : req.url.startsWith('/signale') ? { 'content-security-policy-report-only': "img-src 'self'" } : {}) });
      return res.end(`<!doctype html><html><head><title>Site ${req.url}</title>${req.url.startsWith('/nu') ? '' : '<link rel="shortcut icon" href="/site.png">'}</head><body>Page ${req.url}</body></html>`);
    }
    const { messages } = JSON.parse(body);
    let delta;
    if (Array.isArray(messages.at(-1).content)) delta = { content: 'OK' };
    else if (/Tu dessines une icône/.test(JSON.stringify(messages[0]))) delta = { content: `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>` };
    else if (messages.at(-1).role === 'tool') { toolResult = messages.at(-1).content; delta = { content: `Fait ${call[0]}.` }; } else delta = { tool_calls: [{ index: 0, id: 'c1', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = tmp('tabmarks'), icons = join(EXT, 'icons', 'onglets');
  const before = fs.existsSync(icons) ? fs.readdirSync(icons) : null;
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 }, colorScheme: 'light' });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' } } }), base);
  const errors = [];
  const open = async (url) => { const s = await ctx.newPage(); await s.goto(base + url); return s; };
  const site = await open('/a?x=1');
  const other = await open('/b');
  const strict = await open('/strict');
  const bare = await open('/nu');
  const tabOf = (url) => sw.evaluate(async (u) => { let t; for (let i = 0; i < 50 && !(t = (await chrome.tabs.query({})).find((x) => x.url === u)); i++) await new Promise((r) => setTimeout(r, 100)); return { id: t.id, title: t.title, fav: t.favIconUrl || '', windowId: t.windowId }; }, base + url);
  // Icône vue par Chrome (barre d'onglets) : attente d'une condition sur tab.favIconUrl.
  const fav = async (url, re, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (re.test(decodeURIComponent((await tabOf(url)).fav))) return true; console.log('   favicon :', (await tabOf(url)).fav.slice(0, 80)); return false; };
  const marks = () => sw.evaluate(async () => (await chrome.storage.local.get('tabMarks')).tabMarks || []);
  const rocket = new RegExp(ROCKET), boat = new RegExp(BOAT);

  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${(await tabOf("/b")).windowId}`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const button = (name) => `.icon-studio button:text-is("${name}"):visible`;
  const fits = (sel) => p.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return n.scrollWidth <= n.clientWidth && r.left >= 0 && r.right <= innerWidth && [...n.querySelectorAll('button, label')].filter((b) => b.offsetWidth).every((b) => { const q = b.getBoundingClientRect(); return q.left >= r.left + 4 && q.right <= r.right - 4; }); });
  // Le clic droit de Chrome n'est pas pilotable : même demande que celle déposée par background.js.
  const rightClick = async (url) => { const { id } = await tabOf(url); await sw.evaluate((tabId) => chrome.storage.session.set({ pending: { id: crypto.randomUUID(), tabId, tabIcon: true } }), id); await p.waitForSelector('.tab-icon .icon-studio'); };
  const dup = await sw.evaluate(() => new Promise((r) => setTimeout(() => chrome.contextMenus.create({ id: 'tab-icon', title: 'x' }, () => r(chrome.runtime.lastError?.message || '')), 300)));
  check('menu du clic droit présent', /duplicate/i.test(dup));

  // ---------- Clic droit ----------
  check('au départ : icône du site', await fav('/a?x=1', /site\.png/));
  await rightClick('/a?x=1');
  await p.fill('.icon-studio input[type="text"]', 'une fusée');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.icon-studio .swatches');
  await p.click('.icon-studio .swatch[title="Vert"]');
  check('atelier : couleur, « Tout le site » décoché, pas de Retirer', (await p.getAttribute('.icon-studio .swatch[title="Vert"]', 'aria-checked')) === 'true' && !(await p.isChecked('.icon-site input')) && !(await p.$(button('Retirer'))));
  check('   rien ne déborde à 380 px', await fits('.tab-icon'));
  await p.screenshot({ path: shot('tab-icon.png') });
  await p.setViewportSize({ width: 470, height: 760 });
  await p.screenshot({ path: shot('tab-icon-470.png') });
  await p.setViewportSize({ width: 380, height: 760 });
  await p.click(button('Adopter'));
  check('adoptée : posée dans l\'onglet, en vert', await fav('/a?x=1', rocket) && /1e8e3e/.test(decodeURIComponent((await tabOf('/a?x=1')).fav)));
  await p.waitForSelector('.tab-icon', { state: 'detached' });
  check('   autre page du site : inchangée', /site\.png/.test((await tabOf('/b')).fav) && !(await p.$('.tab-icon')));

  await site.evaluate(() => { const l = document.createElement('link'); l.rel = 'icon'; l.href = '/compteur.png'; document.head.append(l); });
  await site.waitForFunction(() => document.querySelector('link[href="/compteur.png"]').rel === 'mia-off');
  check('le site change son icône : celle choisie tient', await fav('/a?x=1', rocket));
  await site.reload();
  check('rechargement : retrouvée', await fav('/a?x=1', rocket));
  await site.evaluate(() => history.pushState({}, '', '/c'));
  check('navigation interne : icône du site rendue', await fav('/c', /site\.png/));
  await site.evaluate(() => history.back());
  check('   retour : reposée', await fav('/a?x=1', rocket));

  // Tout le site, page à la politique stricte et page sans icône comprises.
  await rightClick('/b');
  await p.fill('.icon-studio input[type="text"]', 'un bateau'); path = BOAT;
  await p.click(button('Dessiner'));
  await p.waitForSelector('.icon-studio .swatches');
  await p.check('.icon-site input');
  await p.click(button('Adopter'));
  check('tout le site : onglets déjà ouverts', await fav('/b', boat) && await fav('/nu', boat));
  check('   la page qui a la sienne la garde', await fav('/a?x=1', rocket));

  await rightClick('/b');
  check('retouche : icône et description reprises', (await p.inputValue('.icon-studio input[type="text"]')) === 'un bateau' && await p.isChecked('.icon-site input') && !!(await p.$(button('Retirer'))) && !!(await p.$(button('Adopter'))));
  check('   rien ne déborde avec Retirer', await fits('.tab-icon'));
  await p.screenshot({ path: shot('tab-icon-edit.png') });
  await p.click(button('Retirer'));
  check('retirer : icône du site rendue partout', await fav('/b', /site\.png/) && await fav('/strict', /site\.png/) && await fav('/nu', /favicon\.ico/));
  check('   l\'autre reste', (await marks()).length === 1 && await fav('/a?x=1', rocket));

  // Site qui interdit les images intégrées, sans hôte natif : son icône reste, et Mia le dit.
  await rightClick('/strict');
  await p.fill('.icon-studio input[type="text"]', 'un bateau');
  await p.click(button('Dessiner'));
  await p.click(button('Adopter'));
  await p.waitForSelector('.tab-icon .note:has-text("ne s\'affiche pas")', { timeout: 15000 });
  check('icône interdite par le site : dit clairement, icône du site gardée', /ne s'affiche pas/.test(await p.innerText('.tab-icon')) && await strict.evaluate(() => document.querySelector('link').rel === 'shortcut icon' && !document.querySelector('[data-mia-icon]')) && await fav('/strict', /site\.png/));
  await p.screenshot({ path: shot('tab-icon-blocked.png') });
  await p.click('.tab-icon button:has-text("Compris")');
  await rightClick('/strict');
  await p.click(button('Retirer'));
  await p.waitForSelector('.tab-icon', { state: 'detached' });

  // Avec l'hôte natif : l'image est écrite dans le dossier de Mia, et s'affiche.
  const launcher = join(tmp('tabmarks-bin'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('tabmarks-home')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  fs.mkdirSync(join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const adopt = async (url) => {
    await rightClick(url);
    await p.fill('.icon-studio input[type="text"]', 'un bateau');
    await p.click(button('Dessiner'));
    await p.click(button('Adopter'));
    await p.waitForSelector('.tab-icon', { state: 'detached', timeout: 15000 });
  };
  const file = /^chrome-extension:\/\/[a-p]{32}\/icons\/onglets\/[0-9a-f]{64}\.svg$/;
  await adopt('/strict');
  check('site strict, avec l\'hôte natif : icône affichée', await fav('/strict', file));
  const url = (await tabOf('/strict')).fav;
  check('   c\'est bien le dessin', boat.test(await sw.evaluate((u) => fetch(u).then((r) => r.text()), url)));
  await strict.reload();
  check('   rechargement : retrouvée', await fav('/strict', file));
  await strict.evaluate(() => { document.querySelector('link[data-mia-icon]').remove(); });
  check('   retirée par le site : reposée', await strict.waitForFunction(() => document.querySelector('link[data-mia-icon]')?.href.includes('/icons/onglets/')).then(() => true, () => false));
  await rightClick('/strict');
  await p.click(button('Retirer'));
  await p.waitForSelector('.tab-icon', { state: 'detached' });
  check('   retirer : icône du site rendue', await fav('/strict', /site\.png/));
  // Politique seulement signalée : l'image intégrée s'affiche, aucun fichier.
  const report = await open('/signale');
  await adopt('/signale');
  check('politique en mode signalement : méthode habituelle', await fav('/signale', /^data:.*M3 15h18/));
  await rightClick('/signale');
  await p.click(button('Retirer'));
  await p.waitForSelector('.tab-icon', { state: 'detached' });
  await report.close();

  // ---------- Chat ----------
  const ask = async (name, args, during) => {
    call = [name, args]; toolResult = '';
    const n = await p.$$eval('.msg.user', (l) => l.length);
    await p.fill('#input', `Demande ${n}`);
    await p.keyboard.press('Enter');
    if (during) await during();
    await p.waitForFunction((k) => document.querySelectorAll('.msg.user').length === k + 1 && !document.querySelector('.msg.live') && /Fait /.test([...document.querySelectorAll('.msg.assistant')].at(-1)?.textContent), n);
    return toolResult;
  };
  const b = await tabOf('/b');
  await ask('tab_icon', { description: 'un bateau', tab_id: b.id }, async () => {
    await p.waitForSelector(`.confirm ${button('Adopter')}`);
    check('chat : carte de l\'onglet visé', /Site \/b/.test(await p.innerText('.confirm .icon-for')) && await fits('.confirm') && !(await marks()).some((m) => m.key.endsWith('/b')));
    await p.screenshot({ path: shot('tab-icon-chat.png') });
    await p.click(`.confirm ${button('Adopter')}`);
  });
  check('   adoptée', /^Icône posée sur cette page/.test(toolResult) && await fav('/b', boat));
  check('page de Mia : refus expliqué', /pas une page web/.test(await ask('tab_icon', { description: 'x' })));

  await ask('rename_tab', { name: 'Mon tableau', tab_id: b.id });
  await other.waitForFunction(() => document.title === 'Mon tableau');
  check('onglet renommé, icône gardée', (await tabOf('/b')).title === 'Mon tableau' && (await marks()).find((m) => m.key.endsWith('/b')).svg.includes(BOAT));
  await other.evaluate(() => { document.title = '(3) Site /b'; });
  await other.waitForFunction(() => document.title === 'Mon tableau');
  check('   le site change son titre : le nom tient', true);
  await other.reload();
  await other.waitForFunction(() => document.title === 'Mon tableau');
  check('   retrouvé au rechargement', (await tabOf('/b')).title === 'Mon tableau');
  await other.evaluate(() => { document.title = '(4) Site /b'; });
  await other.waitForFunction(() => document.title === 'Mon tableau');
  await ask('rename_tab', { name: '', tab_id: b.id });
  await other.waitForFunction(() => document.title === '(4) Site /b');
  check('   titre d\'origine rendu (le plus récent du site)', /rendu/.test(toolResult) && await fav('/b', boat));
  await ask('tab_icon', { remove: true, tab_id: b.id });
  check('   icône rendue depuis le chat, sans carte', /rendue/.test(toolResult) && await fav('/b', /site\.png/));

  await ask('rename_conversation', { title: 'Projet  Lune' });
  const convs = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations);
  check('conversation renommée, gardée après la réponse', convs[0].title === 'Projet Lune' && /Projet Lune/.test(await p.title()));

  await strict.close(); await bare.close();
  check('aucune erreur de page', !errors.length || (console.log(errors), false));
  await ctx.close(); server.close();
  // Fichiers écrits par ce test seulement.
  for (const f of fs.existsSync(icons) ? fs.readdirSync(icons) : []) if (!before?.includes(f)) fs.rmSync(join(icons, f));
  if (!before) fs.rmdirSync(icons);
})();
