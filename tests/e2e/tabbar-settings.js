const { chromium } = require('playwright'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('o2'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  // réglages à l'ancien format (sans tabBar) : valeur par défaut
  await sw.evaluate(() => chrome.storage.local.set({ settings: { userName: 'Erwan' } }));
  const errors = []; const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`); await page.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {}); await page.waitForTimeout(1000);
  verify('anciens réglages : case décochée', !(await page.isChecked('#tabbar')), '| à gauche', (await page.inputValue('#tabbar-side')) === 'left', '| commande présente', (await page.evaluate(async () => (await chrome.commands.getAll()).map((c) => c.name))).includes('toggle-tabbar'));
  await page.check('#tabbar'); await page.selectOption('#tabbar-side', 'right'); await page.waitForTimeout(400);
  const s = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;
  same('enregistré', s.tabBar, { enabled: true, side: 'right' }); verify('   nom conservé', s.userName === 'Erwan', '| aucune erreur', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
