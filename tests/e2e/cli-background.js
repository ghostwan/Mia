// Commande passée en arrière-plan par la CLI Copilot : la réponse rendue libère la saisie, la suite s'ajoute ensuite.
const { chromium } = require('playwright');
const { EXT, ID, FIX, tmp, shot, verify } = require('../lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const profile = tmp('acp-bg');
  const launcher = path.join(tmp('launcher-bg'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('home-bg')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { provider: 'copilot-cli' } }));
  const errors = [];
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  const send = async (t) => { await panel.fill('#input', t); await panel.press('#input', 'Enter'); };
  const done = (n, timeout = 20000) => panel.waitForFunction((k) => !document.querySelector('.msg.live') && document.querySelectorAll('.msg.assistant .actions').length === k, n, { timeout }).then(() => true, () => false);
  const bodies = () => panel.$$eval('.msg.assistant .body', (e) => e.map((x) => x.textContent));

  await send('ARRIERE_PLAN');
  verify('1. réponse rendue pendant que la commande tourne', await done(1), '| texte', /Réponse complète/.test((await bodies())[0]),
    '| mention', await panel.isVisible('.bg-command'), '| saisie rendue', !(await panel.$('#btn-send.stop')));
  const fits = await panel.$eval('.bg-command', (e) => e.offsetHeight < 30 && e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth);
  verify('   mention sans débordement à 380 px', fits);
  await panel.screenshot({ path: shot('cli-arriere-plan-380.png') });
  verify('2. suite ajoutée à la fin de la commande', await done(2), '| texte et outil de Mia', /Suite: commande finie, outil servi/.test((await bodies())[1]),
    '| mention retirée', !(await panel.$('.bg-command')));
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations[0].messages.map((m) => [m.role, m.text.slice(0, 200)]));
  verify('   conversation enregistrée : question, réponse, suite', saved.map((m) => m[0]).join() === 'user,assistant,assistant' && /Suite/.test(saved[2][1]));

  await send('ARRIERE_LONG');
  verify('3. seconde commande : réponse rendue', await done(3));
  const t0 = Date.now();
  await send('Autre question');
  verify('   nouveau message pendant la commande : réponse normale', await done(4), '| sans attendre la commande', Date.now() - t0 < 10000,
    '| nouvelle réponse', /^Tour/.test((await bodies())[3]) && !/Réponse complète/.test((await bodies())[3]), '| mention retirée', !(await panel.$('.bg-command')));

  // Message écrit pendant que la réponse arrive : envoyé dès que la main est rendue, pas à la fin de la commande.
  await send('ARRIERE_LONG encore');
  await panel.waitForFunction(() => /Réponse complète/.test(document.querySelector('.msg.live .body')?.textContent || ''));
  await send('Question en attente');
  verify('4. message en attente envoyé sans attendre la commande', await done(6), '| dans l’ordre', /^Tour/.test((await bodies())[5] || ''));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
