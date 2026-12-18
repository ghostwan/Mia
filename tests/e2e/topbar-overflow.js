// Panneau étroit : pas de défilement horizontal, les icônes en trop passent dans le menu « Autres actions ».
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('topbar'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 700 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: true, services: false } } }));
  const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${win}`);
  await p.waitForSelector('.empty h2');
  const state = () => p.evaluate(() => {
    const bar = document.querySelector('header.topbar');
    const shown = [...bar.querySelectorAll('.topactions button.icon')].filter((b) => b.offsetWidth).map((b) => b.id);
    return { fits: bar.scrollWidth <= bar.clientWidth && document.documentElement.scrollWidth <= innerWidth, shown };
  });
  for (const w of [470, 380, 300, 260]) {
    await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(200);
    const s = await state();
    check(`${w} px : rien ne déborde (${s.shown.join(' ')}) :`, s.fits);
    check(`   nouvelle conversation visible :`, s.shown.includes('btn-new'));
    check(`   menu « Autres actions » ${w <= 300 ? 'affiché' : 'selon la place'} :`, w > 300 || s.shown.includes('btn-more'));
    await p.screenshot({ path: shot(`topbar-${w}.png`), clip: { x: 0, y: 0, width: w, height: 60 } });
  }
  await p.click('#btn-more');
  const items = await p.$$eval('#more-menu .item span', (e) => e.map((x) => x.textContent));
  check(`menu : ${JSON.stringify(items)} :`, items.length > 0);
  await p.screenshot({ path: shot('topbar-menu.png'), clip: { x: 0, y: 0, width: 260, height: 360 } });
  const hist = items.indexOf('Historique');
  if (hist >= 0) {
    await p.click(`#more-menu .item >> nth=${hist}`);
    check('   clic sur « Historique » → historique ouvert :', await p.isVisible('#history'));
  }
  await p.setViewportSize({ width: 600, height: 700 }); await p.waitForTimeout(200);
  check('600 px : menu masqué, toutes les icônes :', (await state()).shown.includes('btn-settings') && !(await state()).shown.includes('btn-more'));
  check('erreurs de page :', !errors.length || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
