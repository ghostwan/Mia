const { chromium } = require('playwright'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('o2'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  // réglages à l'ancien format (sans tabBar) : valeur par défaut
  await sw.evaluate(() => chrome.storage.local.set({ settings: { userName: 'Erwan' } }));
  const errors = []; const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`); await page.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await page.waitForTimeout(1000);
  console.log('anciens réglages → case:', await page.isChecked('#tabbar'), await page.inputValue('#tabbar-side'), '| commandes:', (await page.evaluate(async () => (await chrome.commands.getAll()).map((c) => c.name))).join());
  await page.check('#tabbar'); await page.selectOption('#tabbar-side', 'right'); await page.waitForTimeout(400);
  const s = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;
  console.log('enregistré:', JSON.stringify(s.tabBar), '| nom conservé:', s.userName, '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
