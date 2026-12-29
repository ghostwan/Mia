// « Quoi de neuf » : passage à une nouvelle version → la page s'ouvre une fois ; un simple build ne l'ouvre pas ; l'interrupteur d'une carte active le réglage ; la case du bas
// la désactive pour les versions suivantes.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { EXT, ID, tmp, shot, verify, waitFor } = require('../lib');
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
  verify('même version: pas de « Quoi de neuf »', !(await whatsNewTab(ctx, 2000)));
  // Nouvelle version (2.1.0.4 → 2.2.0) : la page s'ouvre, avec la version précédente.
  await sw.evaluate(() => openWhatsNew('2.1.0.4'));
  const page = await whatsNewTab(ctx);
  verify('nouvelle version: « Quoi de neuf » ouvert', !!page, '| depuis 2.1.0.4', !!page && page.url().endsWith('?from=2.1.0.4'));
  if (page) {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.waitForSelector('.card');
    const r = await page.evaluate(() => ({ title: document.getElementById('title').textContent, cards: document.querySelectorAll('.card').length,
      sections: document.querySelectorAll('.release').length, hero: document.querySelector('.card')?.classList.contains('hero'), 
      stats: document.querySelectorAll('.stat').length, what: document.querySelector('.stat span')?.textContent, showcase: !document.getElementById('showcase').hidden, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
    verify('   titre', r.title === 'Mia 2.2', '| une section', r.sections === 1, '| cartes', r.cards >= 3, '| chiffres clés', r.stats >= 2 && /^nouveautés?$/.test(r.what), '| lien vers la vitrine complète', r.showcase, '| carte en tête', r.hero, '| rien ne déborde', !r.overflow);
    // Interrupteur d'une carte (vitrine complète) → réglage enregistré, partout où il figure.
    const every = await ctx.newPage(); every.on('pageerror', (e) => errors.push(e.message)); await every.goto(`chrome-extension://${ID}/whatsnew/whatsnew.html`);
    const trial = '.toggle:has([data-path="experimental.trial"])'; await every.waitForSelector(trial, { state: 'attached' }); await every.$eval(`${trial} input`, (x) => x.click());
    await waitFor(every, async () => (await chrome.storage.local.get('settings')).settings?.experimental?.trial === true, null, { timeout: 5000 }).catch(() => {});
    verify('   « Activer » enregistre le réglage', await every.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.experimental?.pageTranslate === true),
      '| libellé', (await every.locator(trial).first().textContent()).trim() === 'Activé', '| toutes ses cartes suivent', await every.$$eval('[data-path="experimental.trial"]', (l) => l.length > 1 && l.every((x) => x.checked)));
    await every.close();
    await page.setViewportSize({ width: 470, height: 900 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    verify('   étroit (470 px): rien ne déborde', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    // Ne plus l'ouvrir.
    await page.uncheck('#whats-new');
    await waitFor(page, async () => (await chrome.storage.local.get('settings')).settings?.whatsNew === false, null, { timeout: 5000 }).catch(() => {});
    await page.close();
  }
  // Depuis la 2.0.0 (deux versions d'un coup) : une section par version, navigation entre elles.
  const all = await ctx.newPage(); all.on('pageerror', (e) => errors.push(e.message));
  await all.setViewportSize({ width: 1180, height: 900 });
  await all.goto(`chrome-extension://${ID}/whatsnew/whatsnew.html?from=2.0.0`);
  await all.waitForSelector('.release + .release');
  const a = await all.evaluate(() => ({ sections: document.querySelectorAll('.release').length, nav: document.querySelectorAll('#versions:not([hidden]) a').length,
    eyebrow: document.getElementById('eyebrow').textContent, heroes: [...document.querySelectorAll('.release')].every((s) => s.querySelector('.grid > .card.hero:first-child')) }));
  verify('depuis la 2.0: sections', a.sections === 2, '| navigation', a.nav === 2, '|', a.eyebrow, '| carte en tête par version', a.heroes);
  // Les cartes apparaissent en arrivant à l'écran : on fait défiler toute la page avant la capture.
  for (let y = 0; y < await all.evaluate(() => document.body.scrollHeight); y += 500) { await all.evaluate((v) => scrollTo(0, v), y); await all.waitForTimeout(120); }
  await all.waitForFunction(() => [...document.querySelectorAll('.release:not([hidden]) .card')].every((c) => c.classList.contains('in')));
  verify('   toutes les cartes apparues en défilant', true);
  await all.evaluate(() => scrollTo(0, 0)); await all.waitForTimeout(900);
  await all.screenshot({ path: shot('whatsnew.png'), fullPage: true });
  await all.setViewportSize({ width: 380, height: 900 });
  await all.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  verify('   étroit (380 px): rien ne déborde', await all.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await all.screenshot({ path: shot('whatsnew-narrow.png'), fullPage: true });
  await all.close();
  await sw.evaluate(() => openWhatsNew('2.0.0'));
  verify('page désactivée: rien à la version suivante', !(await whatsNewTab(ctx, 2000)));
  // Ouverte à la main depuis la page des nouveautés.
  const log = await ctx.newPage(); await log.goto(`chrome-extension://${ID}/changelog/changelog.html`);
  await Promise.all([log.waitForURL(/whatsnew\.html/), log.click('a.whatsnew')]);
  await log.waitForSelector('.card');
  verify('lien depuis les nouveautés', await log.evaluate(() => document.querySelectorAll('.card').length >= 2));
  // Sans version précédente : la vitrine de toutes les fonctionnalités depuis la création (versions virtuelles 1.0 à 1.7) ;
  // la copie testée est en 2.2.0 : onze versions, de la 2.2 à la 1.0.
  log.on('pageerror', (e) => errors.push(e.message));
  await log.setViewportSize({ width: 1180, height: 900 });
  const v = await log.evaluate(() => ({ eyebrow: document.getElementById('eyebrow').textContent, title: document.getElementById('title').textContent,
    stat: document.querySelector('.stat')?.textContent || '', cards: document.querySelectorAll('.card').length, sections: document.querySelectorAll('.release').length,
    nav: [...document.querySelectorAll('#versions a')].map((a) => a.textContent), last: document.querySelector('.release:last-child h2').textContent,
    arts: [...document.querySelectorAll('.card .art')].every((a) => !a.querySelector(':scope > .big')), full: document.getElementById('showcase').hidden,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
  verify('vitrine: titre', v.title === 'Quoi de neuf dans Mia' && v.eyebrow === 'Mia 2.2', '| nombre de fonctionnalités', /fonctionnalités$/.test(v.stat) && v.cards >= 70, '| versions', v.sections >= 11 && v.nav.length === v.sections,
    '| jusqu’à la première', v.last === 'Mia 1.0' && v.nav.at(-1) === '1.0', '| une vignette par carte', v.arts, '| pas de lien vers elle-même', v.full, '| rien ne déborde', !v.overflow);
  // Une version par page : la plus récente d'abord, la barre et « suivante » changent de page.
  const pageOf = () => log.evaluate(() => ({ shown: [...document.querySelectorAll('.release:not([hidden])')].map((s) => s.querySelector('h2').textContent), on: document.querySelector('#versions a.on')?.textContent,
    pos: document.querySelector('.pager .pos').textContent, prev: !document.querySelector('.pager .prev').hidden, next: document.querySelector('.pager .next .to').textContent }));
  const first = await pageOf();
  verify('   une version par page', first.shown.length === 1 && first.shown[0] === 'Mia 2.2', '| position', first.pos === `1 sur ${v.sections}`, '| pas de précédente', !first.prev, '| suivante annoncée', first.next === 'Mia 2.1');
  await log.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await log.click('.pager .next');
  const second = await pageOf();
  verify('   suivante', second.shown.join() === 'Mia 2.1' && second.on === '2.1' && second.prev, '| adresse', await log.evaluate(() => location.hash) === '#v1',
    '| remonte au début de la version', await log.evaluate(() => { const r = document.querySelector('.release:not([hidden]) h2').getBoundingClientRect(); return r.top > 40 && r.top < 200; }));
  await log.click('#versions a:last-child');
  const lastPage = await pageOf();
  verify('   onglet de la barre: première version', lastPage.shown.join() === 'Mia 1.0' && lastPage.pos === `${v.sections} sur ${v.sections}`, '| rien ne déborde', await log.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await log.click('#versions a:first-child');
  // Un réglage présenté sur deux cartes : les deux interrupteurs suivent.
  await log.evaluate(() => document.querySelector('.toggle input[data-path="experimental.apps"]').click());
  await waitFor(log, async () => (await chrome.storage.local.get('settings')).settings?.experimental?.apps === true, null, { timeout: 5000 }).catch(() => {});
  verify('   même réglage sur plusieurs cartes: tous activés', await log.evaluate(async () => {
    const boxes = [...document.querySelectorAll('.toggle input[data-path="experimental.apps"]')];
    return boxes.length >= 2 && boxes.every((b) => b.checked && b.closest('.toggle').textContent.trim() === 'Activé') && (await chrome.storage.local.get('settings')).settings?.experimental?.apps === true;
  }));
  for (let y = 0; y < await log.evaluate(() => document.body.scrollHeight); y += 600) { await log.evaluate((to) => scrollTo(0, to), y); await log.waitForTimeout(100); }
  await log.waitForFunction(() => [...document.querySelectorAll('.release:not([hidden]) .card')].every((c) => c.classList.contains('in')));
  await log.evaluate(() => scrollTo(0, 0)); await log.waitForTimeout(900);
  await log.screenshot({ path: shot('whatsnew-all.png'), fullPage: true });
  await log.setViewportSize({ width: 380, height: 900 });
  await log.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  verify('   étroit (380 px): rien ne déborde', await log.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await log.screenshot({ path: shot('whatsnew-all-narrow.png'), fullPage: true });
  await ctx.close();
  verify('aucune erreur de page:', errors.length === 0, errors.join(' | '));
})();
