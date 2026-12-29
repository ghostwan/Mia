// Raccourci perdu (Chrome l'efface à la réinstallation) : alerte dans les réglages avec le lien, badge « ! », « Ignorer ».
const { chromium } = require('playwright');
const { EXT, ID, tmp, verify } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('shortcuts'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage(); await page.goto(`chrome-extension://${ID}/options/options.html`);
  await page.waitForFunction(() => document.getElementById('shortcut').textContent !== '…');
  verify('raccourcis intacts: pas d\'alerte', await page.$eval('#shortcuts-lost', (n) => n.hidden));
  // Un raccourci vu auparavant et absent maintenant (« Copier l'adresse » n'en a pas ici : Chrome le refuse, déjà pris).
  await sw.evaluate(() => chrome.storage.local.set({ shortcutsSeen: { 'copy-url': 'Alt+Shift+J', 'toggle-tabbar': 'Alt+Shift+K' } }));
  await page.reload(); await page.waitForSelector('#shortcuts-lost:not([hidden])', { state: 'attached' });
  verify('raccourci perdu: alerte', /adresse.*Alt\+Shift\+J/.test(await page.textContent('#shortcuts-lost-text')), '| commande retirée de Mia : non signalée', !/Shift\+K/.test(await page.textContent('#shortcuts-lost-text')), '| lien', !!(await page.$('#shortcuts-lost [data-open="chrome-shortcuts"]')));
  await sw.evaluate(() => globalThis.refreshShortcutBadge());
  const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
  verify('badge:', badge === '!' || badge === 'MAJ', JSON.stringify(badge));
  await page.$eval('#shortcuts-ignore', (b) => b.click()); await page.waitForSelector('#shortcuts-lost[hidden]', { state: 'attached' });
  await sw.evaluate(() => globalThis.refreshShortcutBadge());
  verify('ignorer: alerte masquée', await page.$eval('#shortcuts-lost', (n) => n.hidden), '| badge retiré', ['', 'MAJ'].includes(await sw.evaluate(() => chrome.action.getBadgeText({}))));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
