// Recherche dans les réglages : tous onglets confondus, sans accents ni casse, titre de section gardé, aide repliée
// ouverte quand elle contient les mots, onglet sans résultat estompé, message « aucun réglage », Échap et clic sur
// un onglet effacent, « / » place le curseur ; largeurs étroites.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('settings-search'), { channel: 'chromium', headless: true, viewport: { width: 1000, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    const errors = [];
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
    await opt.goto(`chrome-extension://${ID}/options/options.html`);
    await opt.waitForSelector('#settings-search');
    const visible = (sel) => opt.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length), sel);
    const shownPanes = () => opt.evaluate(() => [...document.querySelectorAll('.tabpane')].filter((p) => p.getClientRects().length).map((p) => p.dataset.tab));
    const search = async (q) => { await opt.fill('#settings-search', q); await opt.waitForTimeout(250); };

    // Réglage d'un autre onglet, sans accent ni majuscule.
    await search('fonctions a l’essai');
    check('réglage d’un autre onglet trouvé (Fonctions) :', await visible('#exp-trial') && (await shownPanes()).includes('functions') && !(await shownPanes()).includes('sync'));
    check('réglages qui ne correspondent pas masqués :', !(await visible('#exp-watch')) && !(await visible('#gh-repo')));
    check('titre de section gardé :', await opt.evaluate(() => { const h = [...document.querySelectorAll('.tabpane[data-tab="functions"] h2, .tabpane[data-tab="functions"] h3')].filter((x) => x.getClientRects().length); return h.length > 0; }));
    check('onglets sans résultat estompés :', await opt.evaluate(() => document.querySelector('#toptabs button[data-tab="sync"]').classList.contains('sf-none') && !document.querySelector('#toptabs button[data-tab="functions"]').classList.contains('sf-none')));
    check('mots surlignés :', await opt.evaluate(() => CSS.highlights.get('sf')?.size > 0));
    for (const w of [380, 470]) {
      await opt.setViewportSize({ width: w, height: 900 });
      await opt.screenshot({ path: shot(`settings-search-${w}.png`) });
      check(`${w} px : sans débordement :`, await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await opt.setViewportSize({ width: 1000, height: 900 });

    // Réglage rare, sans onglet : la recherche le trouve, sous « Réglages avancés ».
    await search('bulle quand');
    check('réglage avancé trouvé :', await visible('#bubble') && (await shownPanes()).join() === 'more' && await opt.evaluate(() => document.querySelector('.tabpane[data-tab="more"]').dataset.title === 'Réglages avancés'));

    // Mot présent seulement dans une aide repliée : l'aide s'ouvre.
    await search('LanguageTool');
    check('aide repliée contenant le mot ouverte :', await opt.evaluate(() => [...document.querySelectorAll('.hint')].some((h) => h.textContent.includes('LanguageTool') && h.getClientRects().length)));
    // Accents et casse ignorés ; titre de section trouvé = toute la section.
    await search('SKILLS PERSONNALISES');
    check('titre trouvé : sa section entière (formulaire de skill) :', await visible('#skill-name') && await visible('#skill-prompt'));
    // Plusieurs onglets à la fois.
    await search('jeton');
    check(`plusieurs onglets (${(await shownPanes()).join(', ')}) :`, (await shownPanes()).length >= 2);

    // Rien.
    await search('zzqx introuvable');
    check('aucun résultat : message affiché :', await visible('#settings-search-empty') && !(await shownPanes()).length);

    // Échap efface et rétablit l'onglet courant ; aides refermées.
    await search('LanguageTool');
    await opt.press('#settings-search', 'Escape');
    await opt.waitForTimeout(100);
    check('Échap : recherche effacée, un seul onglet, aides refermées :', (await opt.inputValue('#settings-search')) === '' && (await shownPanes()).length <= 2
      && !(await opt.evaluate(() => [...document.querySelectorAll('.hint')].some((h) => h.textContent.includes('LanguageTool') && h.getClientRects().length))));
    // Clic sur un onglet pendant une recherche : la recherche s'efface, l'onglet s'ouvre.
    await search('jeton');
    await opt.click('#toptabs button[data-tab="memory"]');
    check('clic sur un onglet : recherche effacée, onglet ouvert :', (await opt.inputValue('#settings-search')) === '' && (await shownPanes()).every((t) => t === 'memory'));
    // « / » hors d'un champ.
    await opt.click('h1');
    await opt.keyboard.press('/');
    check('« / » place le curseur dans la recherche :', await opt.evaluate(() => document.activeElement?.id === 'settings-search'));
    // « Modifiés par moi » : rien au départ ; un réglage coupé y figure, son nom y mène, « Rétablir » le remet.
    await opt.press('#settings-search', 'Escape');
    check('rien de modifié : lien absent :', !(await visible('#changed-open')));
    await opt.evaluate(async () => { const { saveSettings } = await import('/lib/storage.js'); await saveSettings({ selectionBubble: false }); });
    await opt.waitForSelector('#changed-open'); await opt.click('#changed-open');
    const items = opt.locator('#changed-list li'); await items.first().waitFor();
    check('liste des écarts :', (await items.count()) === 1 && /Bulle de Mia[\s\S]*désactivé/.test(await items.first().innerText()));
    await items.locator('a').click();
    check('le nom mène au réglage :', (await shownPanes()).join() === 'more' && await visible('#bubble') && !(await opt.isChecked('#bubble')));
    await opt.click('#changed-open'); await items.locator('button').click();
    await opt.waitForFunction(() => document.getElementById('changed-open').hidden);
    check('rétabli :', await opt.evaluate(async () => (await chrome.storage.local.get('settings')).settings.selectionBubble) && await opt.isChecked('#bubble'));
    // Ancien lien vers un réglage déplacé : le bon onglet s'ouvre.
    await opt.goto('about:blank'); await opt.goto(`chrome-extension://${ID}/options/options.html#perso/exp-watch`); await opt.waitForSelector('#exp-watch', { state: 'visible' });
    check('ancien lien suivi :', (await shownPanes()).join() === 'functions');
    check('aucune erreur :', !errors.length);
    if (errors.length) console.log(errors);
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
