// Développer avec Mia, photo et vidéo de l'écran d'un faux appareil : carte à chaque fois, « Terminer », aperçu, photo jointe à la demande
// seulement, rien au modèle sans clic ; affichage à 380 et 470 px.
const { chromium } = require('playwright'); const { pathToFileURL } = require('url'); const { execFileSync } = require('child_process'); const fs = require('fs'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, tmp, shot, verify, same } = require('../lib');
const requests = []; const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  const j = JSON.parse(b); requests.push(j); const last = j.messages.at(-1); const txt = JSON.stringify(last.content); const call = (name, args) => ({ tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name, arguments: JSON.stringify(args) } }] });
  const delta = last.role === 'tool' ? { content: 'Fait.' } : /Ouvre/.test(txt) ? call('code_open', { repo: 'app' }) : /Filme/.test(txt) ? call('code_capture', { media: 'video' }) : /Photographie/.test(txt) ? call('code_capture', { media: 'photo' }) : { content: 'Vu.' };
  res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
}); });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const { fakeAndroid, PIXEL } = await import(pathToFileURL(path.join(FIX, 'fake-android.mjs')).href); const root = tmp('capture'); const home = tmp('capture-home'); const app = path.join(root, 'projets/app'); const sdk = path.join(root, 'sdk');
  fakeAndroid({ app, sdk, jdk: path.join(home, '.sdkman/candidates/java/17') }); const git = (...a) => execFileSync('git', ['-C', app, '-c', 'user.name=T', '-c', 'user.email=t@exemple.fr', '-c', 'commit.gpgsign=false', ...a]); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x');
  const profile = tmp('capture-profil'); const launcher = path.join(root, 'launcher.sh'); fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 }); fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true }); fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 380, height: 800 } }); let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(([b, dir]) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, experimental: { code: true }, code: { dir } } }), [`http://127.0.0.1:${server.address().port}`, path.join(root, 'projets')]);
  const errors = []; const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
  const send = async (t) => { await p.fill('#input', t); await p.press('#input', 'Enter'); }; const answered = (n) => p.waitForFunction((k) => !document.querySelector('.msg.live') && document.querySelectorAll('.msg.assistant .actions').length === k, n);
  const fits = () => p.evaluate(() => [...document.querySelectorAll('.capture')].every((c) => c.scrollWidth <= c.clientWidth + 1 && new Set([...c.querySelectorAll('.confirm-bar button:not([hidden])')].map((x) => x.offsetTop)).size <= 1));
  await send('Ouvre'); await p.click('.confirm .primary'); await answered(1);

  await send('Filme'); await p.waitForSelector('.confirm'); verify('carte : tout l’écran, sans « autoriser pour la conversation »', /notifications/.test(await p.textContent('.confirm')) && !(await p.locator('.confirm .trust').count()));
  await p.click('.confirm .primary'); await p.waitForSelector('.capture.rec'); await p.waitForFunction(() => /0:0[1-9] \/ 3:00/.test(document.querySelector('.capture.rec small').textContent)); verify('vidéo en cours : temps qui avance, rien ne déborde', await fits()); await p.screenshot({ path: shot('capture-video.png') });
  await p.click('.capture.rec .primary'); await answered(2); await p.waitForSelector('.capture.done video[src^="blob:"]'); verify('vidéo montrée', /0:0\d · 1 Ko/.test(await p.textContent('.capture.done .p-line'))); await p.screenshot({ path: shot('capture-video-faite.png') });

  await send('Photographie'); await p.click('.confirm .primary'); await answered(3); await p.waitForSelector('.capture img[src^="blob:"]'); await p.waitForFunction(() => document.querySelector('.capture img').naturalWidth === 1);
  await p.waitForFunction(() => { const r = document.querySelector('.capture:has(img)').getBoundingClientRect(); return r.height > 0 && r.bottom <= document.querySelector('#input').getBoundingClientRect().top; }); verify('aperçu visible en entier, au-dessus de la saisie', true);
  verify('rien de l’image au modèle', !requests.some((r) => JSON.stringify(r.messages).includes(PIXEL.slice(0, 40)))); verify('380 px : boutons sur une ligne', await fits()); await p.screenshot({ path: shot('capture-photo.png') });
  await p.setViewportSize({ width: 470, height: 800 }); verify('470 px', await fits()); await p.screenshot({ path: shot('capture-photo-470.png') });
  await p.locator('.capture button', { hasText: 'Joindre' }).click(); await p.waitForFunction(() => /\.png/.test(document.querySelector('#chips').textContent)); await send('Que vois-tu ?'); await answered(4); verify('jointe sur clic : la photo part', JSON.stringify(requests.at(-1).messages).includes(PIXEL.slice(0, 40)));

  // Conversation relue : l'aperçu se redemande ; fichier effacé, Mia le dit.
  const file = fs.readdirSync(path.join(home, '.mia/captures')).find((f) => f.endsWith('.png')); const id = await sw.evaluate(async () => Object.keys(await chrome.storage.local.get(null)).filter((k) => /conv/i.test(k)));
  verify('aucune image enregistrée dans Chrome', id.length > 0 && !JSON.stringify(await sw.evaluate(async () => { const all = await chrome.storage.local.get(null); return JSON.stringify(all); })).includes('data:video'));
  fs.rmSync(path.join(home, '.mia/captures', file)); await p.reload(); await p.waitForSelector('#model option', { state: 'attached' });
  if (!(await p.locator('.capture').count())) { await p.click('#btn-history'); await p.locator('#history-list .item, .history .item, [data-conv]').first().click(); }
  await p.waitForSelector('.capture button:has-text("Voir la photo")'); await p.locator('.capture button', { hasText: 'Voir la photo' }).click(); await p.waitForSelector('.capture .p-warn:visible'); verify('fichier absent : dit clairement', /pas sur cet ordinateur/.test(await p.textContent('.capture .p-warn:visible')));
  same('aucune erreur de page', errors, []); await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
