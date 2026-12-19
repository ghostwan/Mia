// Modifier un souvenir dans les réglages (Mémoire & skills) : champ sur place, Entrée ou « Enregistrer » garde,
// Échap ou « Annuler » renonce, texte vidé = souvenir oublié ; identifiant et date gardés ; largeurs étroites.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('memory-edit'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ memories: [
      { id: 'a', text: 'Je préfère des réponses en trois puces.', ts: 1 },
      { id: 'b', text: 'Mon équipe s’appelle Orion.', ts: 2 },
      { id: 'c', text: 'Souvenir à oublier.', ts: 3 },
      { id: 'd', text: `Mon calendrier est https://exemple.test/agenda/?cle=${'0123456789abcdef'.repeat(8)}`, ts: 4 },
    ] }));
    const errors = [];
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
    await opt.goto(`chrome-extension://${ID}/options/options.html`);
    await opt.click('button[data-tab="memory"]');
    await opt.waitForSelector('#memories li:has-text("Orion")');
    const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('memories'))).memories;
    const row = (t) => `#memories li:has-text("${t}")`;

    // Entrée enregistre.
    await opt.click(`${row('Orion')} button:has-text("Modifier")`);
    const field = '#memories textarea.memory-edit';
    check('champ prérempli et focalisé :', (await opt.inputValue(field)) === 'Mon équipe s’appelle Orion.' && await opt.evaluate(() => document.activeElement?.classList.contains('memory-edit')));
    for (const w of [380, 470]) {
      await opt.setViewportSize({ width: w, height: 800 });
      await opt.locator('#memories').screenshot({ path: shot(`memory-edit-${w}.png`) });
      check(`${w} px : sans débordement :`, await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await opt.setViewportSize({ width: 1000, height: 800 });
    await opt.fill(field, 'Mon équipe s’appelle Orion, six personnes.');
    await opt.press(field, 'Enter');
    await opt.waitForSelector(row('six personnes'));
    let list = await stored();
    const b = list.find((m) => m.id === 'b');
    check('Entrée : texte modifié, identifiant, date et ordre gardés :', b?.text === 'Mon équipe s’appelle Orion, six personnes.' && b.ts === 2 && list.map((m) => m.id).join() === 'a,b,c,d');

    // Échap renonce, Annuler aussi.
    await opt.click(`${row('trois puces')} button:has-text("Modifier")`);
    await opt.fill(field, 'NE PAS GARDER');
    await opt.press(field, 'Escape');
    await opt.click(`${row('trois puces')} button:has-text("Modifier")`);
    await opt.fill(field, 'NE PAS GARDER');
    await opt.click('#memories button:has-text("Annuler")');
    await opt.waitForSelector(row('trois puces'));
    check('Échap et Annuler : rien enregistré :', (await stored()).find((m) => m.id === 'a').text === 'Je préfère des réponses en trois puces.');

    // Bouton Enregistrer ; texte vidé = oublié.
    await opt.click(`${row('Souvenir à oublier')} button:has-text("Modifier")`);
    await opt.fill(field, '   ');
    await opt.click('#memories button:has-text("Enregistrer")');
    await opt.waitForFunction(() => !document.querySelector('#memories textarea'));
    list = await stored();
    check('texte vidé : souvenir oublié :', list.length === 3 && !list.some((m) => m.id === 'c'));
    // Lien long sans espace : il passe à la ligne au lieu de déborder du panneau.
    for (const w of [380, 470, 1000]) {
      await opt.setViewportSize({ width: w, height: 800 });
      check(`${w} px : lien long sans débordement :`, await opt.evaluate(() => {
        const li = [...document.querySelectorAll('#memories li')].find((x) => x.textContent.includes('exemple.test'));
        const span = li.querySelector('span'), btn = li.querySelector('button');
        return span.scrollWidth <= span.clientWidth + 1 && btn.getBoundingClientRect().right <= li.getBoundingClientRect().right + 1 && document.documentElement.scrollWidth <= innerWidth;
      }));
    }
    check('aucune erreur :', !errors.length);
    if (errors.length) console.log(errors);
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
