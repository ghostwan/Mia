const { chromium } = require('playwright'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('opt'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = []; const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`); await page.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await page.waitForTimeout(1000);
  verify('raccourci affiché:', (await page.textContent('#shortcut')).trim() !== '', '| première section', (await page.textContent('section h2')).trim() === 'Synchronisation', '| sauvegarde masquée', await page.$eval('#sync-backup', (e) => e.hidden));
  await sw.evaluate(() => chrome.storage.local.set({ settingsBackup: { at: Date.now(), settings: { userName: 'Avant', provider: 'copilot' } } }));
  await page.reload(); await page.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await page.waitForTimeout(1000);
  verify('sauvegarde proposée', /a remplacé les réglages de cet ordinateur le .*Reprendre mes réglages d'avant/.test((await page.textContent('#sync-backup')).replace(/\s+/g, ' ')));
  await page.click('#sync-restore'); await page.waitForTimeout(800);
  verify('restaurés : à l’écran', (await page.inputValue('#user-name').catch(() => '?')) === 'Avant', '| enregistrés', (await sw.evaluate(() => chrome.storage.local.get(['settings', 'settingsBackup']))).settings.userName === 'Avant', '| aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
