// Raccourci perdu (Chrome l'efface à la réinstallation) : alerte dans les réglages avec le lien, badge « ! », « Ignorer ».
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('shortcuts'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage(); await page.goto(`chrome-extension://${ID}/options/options.html`);
  await page.waitForFunction(() => document.getElementById('shortcut').textContent !== '…');
  console.log('raccourcis intacts: pas d\'alerte', await page.$eval('#shortcuts-lost', (n) => n.hidden));
  // Un raccourci vu auparavant et absent maintenant (« Basculer la barre d'onglets » n'en a pas par défaut).
  await sw.evaluate(() => chrome.storage.local.set({ shortcutsSeen: { 'toggle-tabbar': 'Alt+Shift+J' } }));
  await page.reload(); await page.waitForSelector('#shortcuts-lost:not([hidden])', { state: 'attached' });
  console.log('raccourci perdu: alerte', /barre d'onglets.*Alt\+Shift\+J/.test(await page.textContent('#shortcuts-lost-text')), '| lien', !!(await page.$('#shortcuts-lost [data-open="chrome-shortcuts"]')));
  await sw.evaluate(() => globalThis.refreshShortcutBadge());
  const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
  console.log('badge:', badge === '!' || badge === 'MAJ', JSON.stringify(badge));
  await page.$eval('#shortcuts-ignore', (b) => b.click()); await page.waitForSelector('#shortcuts-lost[hidden]', { state: 'attached' });
  await sw.evaluate(() => globalThis.refreshShortcutBadge());
  console.log('ignorer: alerte masquée', await page.$eval('#shortcuts-lost', (n) => n.hidden), '| badge retiré', ['', 'MAJ'].includes(await sw.evaluate(() => chrome.action.getBadgeText({}))));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
