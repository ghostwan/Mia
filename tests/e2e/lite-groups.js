// Mia Lite : groupes de participants enregistrés (cérémonies du sprint…), et renommage d'une voix qui les suit.
const { chromium } = require('playwright');
const { LITE, LITE_ID: ID, tmp, shot } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('lite-groups'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${LITE}`, `--load-extension=${LITE}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  // Réglages d'avant les groupes : rien à migrer, la liste vaut [] par défaut.
  await sw.evaluate(() => chrome.storage.local.set({ liteSettings: { people: 'Camille\nPaul', times: false } }));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/lite/recorder.html`); await page.waitForSelector('#meetings > *');
  const settings = async () => (await sw.evaluate(() => chrome.storage.local.get('liteSettings'))).liteSettings;
  const ui = async () => `liste « ${await page.$eval('#group', (s) => s.selectedOptions[0].textContent)} » | bouton « ${await page.isVisible('#group-save') ? await page.textContent('#group-save') : '(caché)'} » | supprimer ${await page.isVisible('#group-delete')}`;
  console.log('0. au départ:', await ui(), '| participants', JSON.stringify(await page.inputValue('#people')));

  page.once('dialog', (d) => d.accept('Cérémonies du sprint'));
  await page.click('#group-save'); await page.waitForTimeout(200);
  let st = await settings();
  console.log('1. enregistré:', st.groups.map((g) => `${g.name}=${JSON.stringify(g.people)}`).join(), '|', await ui(), '| réglage gardé:', st.times === false);

  await page.$eval('#people', (t, v) => { t.value = v; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); }, 'Inès'); // zone cachée derrière les pastilles
  console.log('2. liste modifiée:', await ui());
  await page.selectOption('#group', { label: 'Cérémonies du sprint' }); await page.waitForTimeout(200);
  console.log('3. groupe choisi → participants', JSON.stringify(await page.inputValue('#people')), '|', await ui());

  await page.$eval('#people', (t, v) => { t.value = v; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); }, 'Camille\nPaul\nSarah'); // zone cachée derrière les pastilles
  console.log('4. ajout de Sarah:', await ui());
  await page.locator('#rec').screenshot({ path: shot('lite-groupes.png') });
  await page.click('#group-save'); await page.waitForTimeout(200);
  st = await settings();
  console.log('   mis à jour:', JSON.stringify(st.groups[0].people), '|', await ui());

  // Une voix renommée suit dans le groupe
  await sw.evaluate(() => chrome.storage.local.set({ voices: { Paul: { vec: [1, 0], n: 1, at: 1 } } }));
  await page.reload(); await page.waitForSelector('#meetings > *');
  await page.click('#settings > summary');
  page.once('dialog', (d) => d.accept('Pol'));
  await page.click('#voices p:has-text("Paul") button:has-text("Renommer")'); await page.waitForTimeout(300);
  st = await settings();
  console.log('5. Paul renommé Pol: groupe', JSON.stringify(st.groups[0].people), '| participants', JSON.stringify(st.people));

  page.once('dialog', (d) => d.accept());
  await page.click('#group-delete'); await page.waitForTimeout(200);
  st = await settings();
  console.log('6. supprimé: groupes', st.groups.length, '| participants gardés', JSON.stringify(st.people), '|', await ui(), '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.log('ECHEC', e); process.exit(1); });
