// Auto-amélioration (expérimental, mode développement) : la case des réglages (onglet Modèle, CLI) détecte le
// dépôt par l'hôte natif ; le chat donne ensuite à l'agent l'accès au dépôt (--add-dir), le terminal et
// l'écriture, et la consigne qui lui apprend à se modifier. Mia est ici chargée depuis le dépôt (sans « key »).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { EXT, ID, FIX, tmp, verify, waitFor } = require('../lib');

(async () => {
  const profile = tmp('self-improve');
  const launcher = path.join(tmp('self-improve-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('self-improve-home')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  const hosts = path.join(profile, 'NativeMessagingHosts');
  fs.mkdirSync(hosts, { recursive: true });
  fs.writeFileSync(path.join(hosts, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { provider: 'copilot-cli' } }));
  const errors = [];

  // Chat sans l'option : ni consigne ni dossier.
  const ask = async (text) => {
    const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
    await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    await panel.fill('#input', text); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelector('.msg.assistant:not(.live) .actions'), null, { timeout: 30000 });
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    await panel.close();
    return body;
  };
  let body = await ask('Bonjour');
  verify('sans option: pas de consigne', /Auto-amélioration: false/.test(body), '| pas de --add-dir', !body.includes('--add-dir'), '| écriture refusée', body.includes('--deny-tool=write'));

  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${ID}/options/options.html`);
  await opt.waitForFunction(() => !document.getElementById('self-improve-block').hidden);
  verify('case visible en mode développement:', await opt.isVisible('#exp-self-improve'), '| décochée par défaut', !(await opt.isChecked('#exp-self-improve')));
  await opt.check('#exp-self-improve');
  await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('self-improve-result').textContent));
  const version = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
  verify('dépôt détecté:', (await opt.textContent('#self-improve-result')) === `✓ Mia ${version} · ${EXT}`, '| champ laissé vide', await opt.inputValue('#self-improve-dir') === '');
  const all = await sw.evaluate(() => chrome.storage.local.get(null));
  verify('case enregistrée', all.settings.experimental.selfImprove === true, '| chemin du dépôt enregistré nulle part', !JSON.stringify(all).includes(EXT));
  // Dossier qui n'est pas Mia : refusé, l'ancien est gardé.
  await opt.fill('#self-improve-dir', tmp('pas-mia')); await opt.press('#self-improve-dir', 'Tab');
  await opt.waitForFunction(() => /^✗/.test(document.getElementById('self-improve-result').textContent));
  verify('dossier refusé:', /pas une copie du dépôt/.test(await opt.textContent('#self-improve-result')), '| pas retenu', (await sw.evaluate(async () => (await chrome.storage.local.get('selfDir')).selfDir)) === undefined);
  // Dossier indiqué à la main : gardé sur cet ordinateur seulement, hors des réglages synchronisés ; « Détecter » l'oublie.
  await opt.fill('#self-improve-dir', EXT); await opt.press('#self-improve-dir', 'Tab');
  await waitFor(sw, async (dir) => (await chrome.storage.local.get('selfDir')).selfDir === dir, EXT);
  verify('indiqué à la main : clé locale, pas dans les réglages', !(await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('settings')).settings))).includes(EXT));
  await opt.click('#self-improve-detect'); await waitFor(sw, async () => !(await chrome.storage.local.get('selfDir')).selfDir);
  verify('   « Détecter » : retour à la détection', true);
  await opt.close();

  body = await ask('Corrige ça sur Mia');
  verify('avec option: consigne', /Auto-amélioration: true/.test(body), '| --add-dir', body.includes(`--add-dir=${EXT}`), '| écriture permise', !body.includes('--deny-tool=write'));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
