// Fournisseur « Compatible OpenAI » : choix d'un service à offre gratuite dans les réglages (URL remplie, clé d'un
// autre service effacée, lien vers la clé gratuite), puis modèles gratuits proposés en tête dans le panneau.
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 900 } });
  const auth = [];
  await ctx.route('https://openrouter.ai/api/v1/**', (route) => {
    auth.push(route.request().headers().authorization || '');
    if (route.request().url().endsWith('/models')) return route.fulfill({ json: { data: [{ id: 'acme/payant', name: 'Acme payant' }, { id: 'acme/libre:free', name: 'Acme libre' }] } });
    return route.fulfill({ status: 404, body: '' });
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(() => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: 'https://passerelle.exemple/v1', apiKey: 'cle-passerelle' } } }));
  const errors = [];
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  await opt.waitForFunction(() => document.getElementById('custom-preset').options.length > 1);
  verify('service au départ (personnalisé):', await opt.$eval('#custom-preset', (e) => e.value) === '', '| aide cachée:', await opt.$eval('#custom-preset-note', (e) => e.hidden));
  await opt.selectOption('#custom-preset', 'openrouter');
  await opt.waitForFunction(() => document.getElementById('custom-url').value.includes('openrouter'));
  const saved = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.custom;
  verify('URL remplie et enregistrée:', saved.baseUrl === 'https://openrouter.ai/api/v1', '| clé de la passerelle effacée:', saved.apiKey === '' && await opt.$eval('#custom-key', (e) => e.value) === '');
  same('lien clé gratuite', await opt.$eval('#custom-preset-note a', (e) => e.href), 'https://openrouter.ai/settings/keys');
  await opt.fill('#custom-key', 'cle-or'); await opt.locator('#custom-key').blur();
  await sw.evaluate(() => new Promise((r) => { const t = setInterval(async () => { const { settings } = await chrome.storage.local.get('settings'); if (settings.custom.apiKey) { clearInterval(t); r(); } }, 50); }));
  await opt.fill('#custom-url', 'https://passerelle.exemple/v1'); await opt.dispatchEvent('#custom-url', 'input');
  verify('URL saisie à la main : personnalisé:', await opt.$eval('#custom-preset', (e) => e.value) === '');
  await opt.fill('#custom-url', 'https://openrouter.ai/api/v1'); await opt.locator('#custom-url').blur();
  await opt.evaluate(() => document.querySelector('[data-provider="custom"]').scrollIntoView());
  await opt.screenshot({ path: shot('free-models-options.png') });

  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('#model option').length >= 2);
  same('modèles (gratuit en tête)', await panel.$$eval('#model option', (e) => e.map((x) => x.textContent)), ['Acme libre · gratuit', 'Acme payant']); same('   choisi', await panel.$eval('#model', (e) => e.value), 'acme/libre:free');
  verify('clé envoyée à OpenRouter seulement la sienne:', auth.every((a) => a === 'Bearer cle-or'));

  const wel = await ctx.newPage(); wel.on('pageerror', (e) => errors.push(e.message));
  await wel.goto(`chrome-extension://${id}/welcome/welcome.html`);
  await wel.waitForFunction(() => document.getElementById('custom-preset').value === 'openrouter');
  verify('assistant : service reconnu:', true);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
