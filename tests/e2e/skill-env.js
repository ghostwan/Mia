// Variables d'environnement des skills, de bout en bout (hôte natif réel, faux agent ACP) : au lancement d'un skill
// qui en déclare (mia-env), Mia ne demande que celles que l'ordinateur ne définit pas (ni l'hôte, ni le shell de
// connexion), les enregistre et les passe à l'agent ; Annuler garde la saisie ; Réglages : liste, « Oublier ».
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { EXT, ID, FIX, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  const profile = tmp('skillenv');
  const dir = tmp('skillenv-bin');
  const envOut = path.join(dir, 'agent-env.json');
  // Faux shell de connexion : définit SHELL_VAR (comme un ~/.zshrc), puis exécute la commande de l'hôte.
  const shell = path.join(dir, 'fake-shell.sh');
  fs.writeFileSync(shell, '#!/bin/sh\nunset CROWDIN_TOKEN OTHER_VAR PROJECT_ID\nexport SHELL_VAR=depuis-le-shell\necho "bannière du shell"\nexec /bin/sh -c "$2"\n', { mode: 0o755 });
  const launcher = path.join(dir, 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nunset CROWDIN_TOKEN SHELL_VAR OTHER_VAR PROJECT_ID\nexport HOME="${tmp('skillenv-home')}"\nexport SHELL="${shell}"\nexport HOST_VAR=depuis-l-hote\nexport FAKE_ACP_ENV_OUT="${envOut}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  const hosts = path.join(profile, 'NativeMessagingHosts');
  fs.mkdirSync(hosts, { recursive: true });
  fs.writeFileSync(path.join(hosts, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));

  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 800 } });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({
      settings: { provider: 'copilot-cli' },
      customSkills: [
        { id: 'crowdin', name: 'Crowdin', prompt: 'Pousse les strings.', env: ['CROWDIN_TOKEN', 'SHELL_VAR', 'HOST_VAR'] },
        { id: 'autre', name: 'Autre', prompt: 'Autre chose.', env: ['OTHER_VAR'] },
        { id: 'standup', name: 'Standup', prompt: 'Point du matin.' }, // ancien format : aucune variable
      ],
    }));
    const errors = [];
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await p.waitForSelector('#model option', { state: 'attached' });
    const settings = async () => (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;

    // Annuler : rien d'envoyé, la saisie reste.
    await p.fill('#input', '/autre fais-le');
    await p.press('#input', 'Enter');
    await p.waitForSelector('.env-ask');
    check('carte : seule la variable absente partout', JSON.stringify(await p.$$eval('.env-ask label code', (c) => c.map((x) => x.textContent))) === '["OTHER_VAR"]');
    await p.click('.env-ask button:has-text("Annuler")');
    check('annuler : carte retirée, saisie gardée, rien envoyé', !(await p.$('.env-ask')) && (await p.inputValue('#input')) === '/autre fais-le' && !(await p.$('.msg.user')));

    // Skill qui demande trois variables : l'hôte en a une, le shell de connexion une autre, la troisième est demandée.
    await p.fill('#input', '/crowdin __HELLO -> Bonjour');
    await p.press('#input', 'Enter');
    await p.waitForSelector('.env-ask');
    check('carte : CROWDIN_TOKEN seulement (HOST_VAR et SHELL_VAR trouvées sur l’ordinateur)', JSON.stringify(await p.$$eval('.env-ask label code', (c) => c.map((x) => x.textContent))) === '["CROWDIN_TOKEN"]');
    check('   champ masqué, bouton œil, validation grisée tant que vide', await p.$eval('.env-ask input', (i) => i.type === 'password') && !!(await p.$('.env-ask .secret-eye')) && await p.$eval('.env-ask button.primary', (b) => b.disabled));
    check('   380 px : sans débordement', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: shot('skill-env-ask-380.png') });
    await p.setViewportSize({ width: 470, height: 800 });
    check('   470 px : sans débordement', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: shot('skill-env-ask-470.png') });
    await p.fill('.env-ask input', 'tok-secret');
    await p.press('.env-ask input', 'Enter');
    await p.waitForSelector('.msg.user');
    check('enregistrée dans les réglages', (await settings()).skillEnv?.CROWDIN_TOKEN === 'tok-secret');
    check('   message envoyé, carte retirée', !(await p.$('.env-ask')) && (await p.textContent('.msg.user')).includes('/crowdin'));
    const idle = () => p.waitForFunction(() => !document.querySelector('.msg.assistant.live, .msg.live') && !document.querySelector('#btn-send.stop'), null, { timeout: 20000 }).catch(() => {});
    await p.waitForSelector('.msg.assistant:not(.live)', { timeout: 20000 }).catch(() => {});
    await idle();
    const seen = JSON.parse(fs.readFileSync(envOut, 'utf8'));
    check('agent : valeur de Mia, du shell et de l’hôte', seen.CROWDIN_TOKEN === 'tok-secret' && seen.SHELL_VAR === 'depuis-le-shell' && seen.HOST_VAR === 'depuis-l-hote');
    check('   valeur absente du texte envoyé', !(await p.textContent('#messages')).includes('tok-secret'));

    // Deuxième lancement : plus de carte.
    await p.fill('#input', '/crowdin encore');
    await p.press('#input', 'Enter');
    await p.waitForFunction(() => document.querySelectorAll('.msg.user').length === 2);
    check('relancé : pas de nouvelle carte', !(await p.$('.env-ask')));
    await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 2, null, { timeout: 20000 }).catch(() => {});
    await idle();
    // Skill sans variables (ancien format) : jamais de carte.
    await p.fill('#input', '/standup pour l’équipe');
    await p.press('#input', 'Enter');
    await p.waitForFunction(() => document.querySelectorAll('.msg.user').length === 3);
    check('skill sans variables : envoyé directement', !(await p.$('.env-ask')));

    // Réglages : liste des variables, « Oublier ».
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
    await opt.setViewportSize({ width: 470, height: 900 });
    await opt.goto(`chrome-extension://${ID}/options/options.html#memory`);
    await opt.click('button[data-tab="memory"]');
    await opt.waitForSelector('#skill-env-box:not([hidden]) #skill-env-list li');
    const rows = await opt.$$eval('#skill-env-list li', (l) => l.map((x) => x.querySelector('code').textContent));
    check('réglages : variables déclarées listées', ['CROWDIN_TOKEN', 'HOST_VAR', 'OTHER_VAR', 'SHELL_VAR'].every((n) => rows.includes(n)));
    check('   utilisée par /crowdin, valeur masquée', (await opt.textContent('#skill-env-list li:has(code:text-is("CROWDIN_TOKEN"))')).includes('/crowdin')
      && await opt.$eval('#skill-env-list li:has(code:text-is("CROWDIN_TOKEN")) input', (i) => i.type === 'password' && i.value === 'tok-secret'));
    check('   470 px : sans débordement', await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    check('   variable de l’ordinateur signalée', (await opt.getAttribute('#skill-env-list li:has(code:text-is("HOST_VAR")) input', 'placeholder')) === 'Sur l’ordinateur'
      && (await opt.getAttribute('#skill-env-list li:has(code:text-is("OTHER_VAR")) input', 'placeholder')) === 'Non saisie');
    await opt.locator('#skill-env-box').screenshot({ path: shot('skill-env-settings.png') });
    await opt.setViewportSize({ width: 380, height: 900 });
    check('   380 px : sans débordement', await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await opt.locator('#skill-env-box').screenshot({ path: shot('skill-env-settings-380.png') });
    await opt.setViewportSize({ width: 470, height: 900 });
    await opt.click('#skill-env-list li:has(code:text-is("CROWDIN_TOKEN")) button:has-text("Oublier")');
    await opt.waitForFunction(() => !document.querySelector('#skill-env-list li button.small'));
    check('oublier : valeur retirée', !(await settings()).skillEnv?.CROWDIN_TOKEN);
    // Formulaire : les variables d'un skill se modifient.
    await opt.click('#skills li:has-text("/crowdin") button:has-text("Modifier")');
    check('formulaire : variables du skill', (await opt.inputValue('#skill-env')) === 'CROWDIN_TOKEN, SHELL_VAR, HOST_VAR');
    await opt.fill('#skill-env', 'CROWDIN_TOKEN, $PROJECT_ID');
    await opt.click('#skill-add');
    await opt.waitForSelector('#skill-env-list li:has(code:text-is("PROJECT_ID"))');
    const stored = (await sw.evaluate(() => chrome.storage.local.get('customSkills'))).customSkills.find((x) => x.id === 'crowdin');
    check('   enregistrées', JSON.stringify(stored.env) === '["CROWDIN_TOKEN","PROJECT_ID"]');
    check('aucune erreur', !errors.length || (console.log(errors), false));
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
