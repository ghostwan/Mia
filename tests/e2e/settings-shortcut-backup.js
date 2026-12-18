const { chromium } = require('playwright'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('opt'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = []; const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`); await page.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await page.waitForTimeout(1000);
  console.log('raccourci affiché:', await page.textContent('#shortcut'), '| première section:', await page.textContent('section h2'), '| sauvegarde masquée:', await page.$eval('#sync-backup', (e) => e.hidden));
  await sw.evaluate(() => chrome.storage.local.set({ settingsBackup: { at: Date.now(), settings: { userName: 'Avant', provider: 'copilot' } } }));
  await page.reload(); await page.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await page.waitForTimeout(1000);
  console.log('sauvegarde proposée:', (await page.textContent('#sync-backup')).replace(/\s+/g, ' ').trim());
  await page.click('#sync-restore'); await page.waitForTimeout(800);
  console.log('restaurés:', await page.inputValue('#user-name').catch(() => '?'), (await sw.evaluate(() => chrome.storage.local.get(['settings', 'settingsBackup']))).settings.userName, '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
