// « Quoi de neuf » : passage à une nouvelle version → la page s'ouvre une fois ; un simple build ne l'ouvre pas ; l'interrupteur d'une carte active le réglage ; la case du bas
// la désactive pour les versions suivantes.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { EXT, ID, tmp, shot } = require('../lib');
const launch = (profile, ext) => chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const worker = async (ctx) => { let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker'); return sw; };
const whatsNewTab = (ctx, ms = 6000) => new Promise((resolve) => {
  const hit = () => ctx.pages().find((p) => p.url().includes('/whatsnew/whatsnew.html'));
  const t0 = Date.now(); const tick = () => (hit() ? resolve(hit()) : Date.now() - t0 > ms ? resolve(null) : setTimeout(tick, 150)); tick();
});
(async () => {
  const copy = tmp('whatsnew-ext');
  const skip = new Set(['.git', 'tests', 'native', 'release', 'dist', 'node_modules']);
  fs.cpSync(EXT, copy, { recursive: true, filter: (src) => !skip.has(path.basename(src)) || path.dirname(src) !== EXT });
  const mf = path.join(copy, 'manifest.json');
  const setVersion = (v) => fs.writeFileSync(mf, fs.readFileSync(mf, 'utf8').replace(/"version": "[^"]+"/, `"version": "${v}"`));
  // Le Chromium de Playwright ne déclenche pas onInstalled « update » au relancement d'une copie non empaquetée :
  // on appelle ce que fait ce gestionnaire (openWhatsNew, version précédente en argument) sur une copie en 2.2.0.
  setVersion('2.2.0');
  const ctx = await launch(tmp('whatsnew'), copy); const sw = await worker(ctx);
  const errors = [];
  // Simple build (2.2.0.3 → … : même version publiée) : pas de page.
  await sw.evaluate(() => openWhatsNew('2.2.0'));
  console.log('même version: pas de « Quoi de neuf »', !(await whatsNewTab(ctx, 2000)));
  // Nouvelle version (2.1.0.4 → 2.2.0) : la page s'ouvre, avec la version précédente.
  await sw.evaluate(() => openWhatsNew('2.1.0.4'));
  const page = await whatsNewTab(ctx);
  console.log('nouvelle version: « Quoi de neuf » ouvert', !!page, '| depuis 2.1.0.4', !!page && page.url().endsWith('?from=2.1.0.4'));
  if (page) {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.waitForSelector('.card');
    const r = await page.evaluate(() => ({ title: document.getElementById('title').textContent, cards: document.querySelectorAll('.card').length,
      sections: document.querySelectorAll('.release').length, hero: document.querySelector('.card')?.classList.contains('hero'), toggle: !!document.querySelector('.card.hero .toggle input'),
      stats: document.querySelectorAll('.stat').length, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
    console.log('   titre', r.title === 'Mia 2.2', '| une section', r.sections === 1, '| cartes', r.cards >= 3, '| chiffres clés', r.stats >= 2, '| fonction à activer en tête', r.hero && r.toggle, '| rien ne déborde', !r.overflow);
    // Interrupteur → réglage enregistré.
    await page.click('.card.hero .toggle');
    await page.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.experimental?.requestView === true, null, { timeout: 5000 }).catch(() => {});
    console.log('   « Activer » enregistre le réglage', await page.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.experimental?.requestView === true),
      '| libellé', (await page.textContent('.card.hero .toggle')).trim() === 'Activé');
    await page.setViewportSize({ width: 470, height: 900 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    console.log('   étroit (470 px): rien ne déborde', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    // Ne plus l'ouvrir.
    await page.uncheck('#whats-new');
    await page.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.whatsNew === false, null, { timeout: 5000 }).catch(() => {});
    await page.close();
  }
  // Depuis la 2.0.0 (deux versions d'un coup) : une section par version, navigation entre elles.
  const all = await ctx.newPage(); all.on('pageerror', (e) => errors.push(e.message));
  await all.setViewportSize({ width: 1180, height: 900 });
  await all.goto(`chrome-extension://${ID}/whatsnew/whatsnew.html?from=2.0.0`);
  await all.waitForSelector('.release + .release');
  const a = await all.evaluate(() => ({ sections: document.querySelectorAll('.release').length, nav: document.querySelectorAll('#versions:not([hidden]) a').length,
    eyebrow: document.getElementById('eyebrow').textContent, heroes: [...document.querySelectorAll('.release')].every((s) => s.querySelector('.grid > .card.hero:first-child')) }));
  console.log('depuis la 2.0: sections', a.sections === 2, '| navigation', a.nav === 2, '|', a.eyebrow, '| carte en tête par version', a.heroes);
  // Les cartes apparaissent en arrivant à l'écran : on fait défiler toute la page avant la capture.
  for (let y = 0; y < await all.evaluate(() => document.body.scrollHeight); y += 500) { await all.evaluate((v) => scrollTo(0, v), y); await all.waitForTimeout(120); }
  await all.waitForFunction(() => [...document.querySelectorAll('.card')].every((c) => c.classList.contains('in')));
  console.log('   toutes les cartes apparues en défilant', true);
  await all.evaluate(() => scrollTo(0, 0)); await all.waitForTimeout(900);
  await all.screenshot({ path: shot('whatsnew.png'), fullPage: true });
  await all.setViewportSize({ width: 380, height: 900 });
  await all.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  console.log('   étroit (380 px): rien ne déborde', await all.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await all.screenshot({ path: shot('whatsnew-narrow.png'), fullPage: true });
  await all.close();
  await sw.evaluate(() => openWhatsNew('2.0.0'));
  console.log('page désactivée: rien à la version suivante', !(await whatsNewTab(ctx, 2000)));
  // Ouverte à la main depuis la page des nouveautés.
  const log = await ctx.newPage(); await log.goto(`chrome-extension://${ID}/changelog/changelog.html`);
  await Promise.all([log.waitForURL(/whatsnew\.html/), log.click('a.whatsnew')]);
  await log.waitForSelector('.card');
  console.log('lien depuis les nouveautés', await log.evaluate(() => document.querySelectorAll('.card').length >= 2));
  await ctx.close();
  console.log('aucune erreur de page:', errors.length === 0, errors.join(' | '));
})();
