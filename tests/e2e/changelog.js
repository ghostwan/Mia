// Nouveautés : clic sur la version (réglages, enregistreur) → page des nouveautés tirée de CHANGELOG.md, version
// installée mise en avant ; CHANGELOG.md à jour avec la version du manifeste.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
const fs = require('fs'); const path = require('path');
const changelogPage = (ctx) => new Promise((resolve) => {
  const seen = (pg) => { if (pg.url().includes('changelog/changelog.html')) { ctx.off('page', onPage); resolve(pg); return true; } return false; };
  const onPage = (pg) => { if (!seen(pg)) pg.waitForURL(/changelog\/changelog\.html/, { timeout: 10000 }).then(() => seen(pg), () => {}); };
  ctx.on('page', onPage);
});
(async () => {
  // Version publiée : les trois premiers nombres (le 4ᵉ est le build entre deux releases).
  const version = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version.split('.').slice(0, 3).join('.');
  const md = fs.readFileSync(path.join(EXT, 'CHANGELOG.md'), 'utf8');
  // Entrées « ## 1.2.3 — date » (ou « ## 1.2.0 → 1.2.5 — date », anciennes) ; « ## Prochaine version » en tête,
  // facultative, réunit ce qui n'est pas encore publié. La dernière version publiée est celle du manifeste.
  const top = (md.split(/^## /m).slice(1).find((b) => !/^Prochaine version/.test(b)) || '').split(' — ')[0].split('→').at(-1).trim();
  console.log('CHANGELOG.md commence par la version du manifeste:', top === version);
  const ctx = await chromium.launchPersistentContext(tmp('changelog'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 900, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  for (const page of ['options/options.html', 'record/recorder.html']) {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${ID}/${page}`);
    await p.waitForFunction(() => document.getElementById('version').textContent);
    const opened = changelogPage(ctx);
    await p.click('#version');
    const log = await opened; log.on('pageerror', (e) => errors.push(e.message));
    await log.waitForSelector('.release');
    const r = await log.evaluate(() => ({ n: document.querySelectorAll('.release').length, now: document.querySelector('.release.now h2')?.textContent || '', items: document.querySelectorAll('.release li').length, current: document.getElementById('current').textContent }));
    console.log(`${page}: page des nouveautés ouverte`, log.url().endsWith('changelog/changelog.html'), '| entrées', r.n >= 1, '| installée mise en avant', r.now.split(' — ')[0].split('→').at(-1).trim() === version || /^Prochaine version/.test(r.now), '| puces', r.items > 20, '|', r.current);
    if (page.startsWith('options')) await log.screenshot({ path: shot('changelog.png') });
    await log.close(); await p.close();
  }
  // Onglet Mia en pleine page : version cliquable dans l'en-tête ; masquée quand l'onglet est étroit (vue scindée).
  const full = await ctx.newPage(); await full.setViewportSize({ width: 900, height: 700 });
  await full.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await full.waitForSelector('#app-version:not([hidden])');
  const shown = await full.textContent('#app-version');
  await full.locator('header.topbar').screenshot({ path: shot('fullpage-version.png') });
  const opened2 = changelogPage(ctx); await full.click('#app-version');
  const log2 = await opened2;
  // En rétrécissant : la version s'efface d'abord (largeur où elle est masquée et aucun bouton replié),
  // et n'est jamais affichée en même temps que le menu « Autres actions ».
  let squeezedFirst = false, together = false;
  for (let w = 900; w >= 160; w -= 10) {
    await full.setViewportSize({ width: w, height: 700 }); await full.waitForTimeout(30);
    const v = await full.isVisible('#app-version'), more = await full.isVisible('#btn-more');
    if (!v && !more) squeezedFirst = true;
    if (v && more) together = true;
    if (more) break;
  }
  // Dernière synchronisation à côté de la version : heure du jour, « hier », échec ; rien sans service.
  await full.setViewportSize({ width: 900, height: 700 });
  const age = () => full.evaluate(() => { const b = document.getElementById('sync-age'); return b.hidden ? '' : `${b.textContent}|${b.className}|${b.title}`; });
  const noSync = await age();
  const at = new Date(); at.setHours(9, 5, 0, 0);
  await sw.evaluate((t) => chrome.storage.local.set({ syncProvider: 'github', githubSyncStatus: { lastSync: t, error: '' } }), at.getTime());
  await full.waitForFunction(() => !document.getElementById('sync-age').hidden);
  const today = await age();
  await sw.evaluate((t) => chrome.storage.local.set({ githubSyncStatus: { lastSync: t - 86400000, error: '' } }), at.getTime());
  await full.waitForFunction(() => document.getElementById('sync-age').textContent.includes('hier'));
  await sw.evaluate((t) => chrome.storage.local.set({ githubSyncStatus: { lastSync: t, error: 'Jeton refusé' } }), at.getTime());
  await full.waitForFunction(() => document.getElementById('sync-age').classList.contains('err'));
  const failed = await age();
  await full.locator('header.topbar').screenshot({ path: shot('fullpage-sync.png') });
  console.log('pleine page: synchro', noSync === '', '| du jour', today.startsWith('· synchro 09:05|') && today.includes('dépôt GitHub'), '| hier', true, '| échec signalé', failed.startsWith('· synchro en échec|') && failed.includes('Jeton refusé'));
  // En échec : un clic relance la synchronisation (« synchro… » le temps de la tentative, puis l'état relu).
  const during = await full.evaluate(() => { const b = document.getElementById('sync-age'); b.click(); return `${b.textContent}|${b.getAttribute('role')}`; });
  await full.waitForFunction(() => document.getElementById('sync-age').textContent !== '· synchro…', null, { timeout: 10000 }).catch(() => {});
  console.log('   échec: clic relance', during === '· synchro…|button', '| état relu ensuite', (await age()).startsWith('· synchro '), JSON.stringify(during));
  let syncFirst = true;
  for (let w = 900; w >= 160; w -= 10) {
    await full.setViewportSize({ width: w, height: 700 }); await full.waitForTimeout(30);
    if (!(await full.isVisible('#app-version')) && await full.isVisible('#sync-age')) syncFirst = false;
    if (!(await full.isVisible('#app-version'))) break;
  }
  console.log('   s’efface avant la version', syncFirst);
  console.log('pleine page: version', (shown === `v${version}` || shown.startsWith(`v${version} · build `)), '| ouvre les nouveautés', log2.url().endsWith('changelog/changelog.html'), '| s’efface avant tout bouton', squeezedFirst && !together);
  // Lien « Quoi de neuf » à côté de la version : ouvre la vitrine des points forts ; s'efface avant la version.
  await full.setViewportSize({ width: 900, height: 700 });
  await full.waitForSelector('#app-whatsnew:not(.squeezed)');
  const wn = new Promise((resolve) => ctx.once('page', resolve)); await full.click('#app-whatsnew');
  const wpage = await wn; await wpage.waitForURL(/whatsnew\/whatsnew\.html/); await wpage.waitForSelector('.card');
  let wnFirst = true;
  for (let w = 900; w >= 160; w -= 10) {
    await full.setViewportSize({ width: w, height: 700 }); await full.waitForTimeout(30);
    if (!(await full.isVisible('#app-version'))) break;
    if (await full.isVisible('#app-whatsnew') && await full.isVisible('#btn-more')) wnFirst = false;
  }
  console.log('pleine page: « Quoi de neuf » ouvre la vitrine', wpage.url().endsWith('whatsnew/whatsnew.html'), '| s’efface avant la version', wnFirst && !(await full.isVisible('#app-whatsnew')));
  await wpage.close();
  await log2.close(); await full.close();
  // Version couverte par une plage (« 1.27.0 → 1.27.2 ») : le module découpe et repère bien.
  const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/changelog/changelog.html`);
  const parts = await p.evaluate(async () => (await import('/changelog/changelog.js')).releases('# T\n\n## 2.0.0 — x\n- a\n\n## 1.0.0 → 1.2.0 — y\n- b\n').map((r) => r.title));
  console.log('découpage:', JSON.stringify(parts) === '["2.0.0 — x","1.0.0 → 1.2.0 — y"]');
  console.log('ERRORS:', errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
