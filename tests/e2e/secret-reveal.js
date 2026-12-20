// Jetons et clés d'API : un bouton œil dans le champ affiche puis masque la valeur (réglages et accueil).
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('secret'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = []; const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 470, height: 900 });
  await page.goto(`chrome-extension://${ID}/options/options.html`);
  await page.waitForSelector('#gh-token + .secret-eye', { state: 'attached' });
  const all = await page.$$eval('input[type=password]', (l) => l.length);
  const eyes = await page.$$eval('.secret-field > input + .secret-eye', (l) => l.length);
  console.log('tous les champs ont leur œil:', all > 0 && all === eyes);
  // Onglet et bloc du dépôt de synchronisation affichés (masqués sans synchronisation choisie).
  await page.evaluate(() => {
    const t = document.getElementById('gh-token');
    document.querySelectorAll('.tabpane').forEach((p) => { p.style.display = p.contains(t) ? 'block' : 'none'; });
    for (let e = t; e; e = e.parentElement) e.hidden = false;
  });
  await page.fill('#gh-token', 'github_pat_EXEMPLE');
  await page.click('#gh-token + .secret-eye');
  console.log('affiché:', await page.$eval('#gh-token', (i) => i.type === 'text' && i.value === 'github_pat_EXEMPLE'));
  const box = await page.$eval('#gh-token', (i) => { const a = i.getBoundingClientRect(), b = i.nextElementSibling.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom; });
  console.log('œil dans le champ:', box);
  await page.locator('#gh-token').scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot('secret-reveal.png') });
  await page.click('#gh-token + .secret-eye');
  console.log('masqué de nouveau:', await page.$eval('#gh-token', (i) => i.type === 'password'));
  await page.goto(`chrome-extension://${ID}/welcome/welcome.html`);
  await page.waitForSelector('#gh-token + .secret-eye', { state: 'attached' });
  console.log('accueil aussi:', await page.$$eval('input[type=password]', (l) => l.every((i) => i.nextElementSibling?.matches('.secret-eye'))));
  console.log('erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})();
