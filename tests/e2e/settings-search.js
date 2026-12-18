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
    await search('traduire la page');
    check('réglage d’un autre onglet trouvé (Personnalisation) :', await visible('#exp-page-translate') && (await shownPanes()).includes('perso') && !(await shownPanes()).includes('sync'));
    check('réglages qui ne correspondent pas masqués :', !(await visible('#exp-watch')) && !(await visible('#gh-repo')));
    check('titre de section gardé :', await opt.evaluate(() => { const h = [...document.querySelectorAll('.tabpane[data-tab="perso"] h2, .tabpane[data-tab="perso"] h3')].filter((x) => x.getClientRects().length); return h.length > 0; }));
    check('onglets sans résultat estompés :', await opt.evaluate(() => document.querySelector('#toptabs button[data-tab="sync"]').classList.contains('sf-none') && !document.querySelector('#toptabs button[data-tab="perso"]').classList.contains('sf-none')));
    check('mots surlignés :', await opt.evaluate(() => CSS.highlights.get('sf')?.size > 0));
    for (const w of [380, 470]) {
      await opt.setViewportSize({ width: w, height: 900 });
      await opt.screenshot({ path: shot(`settings-search-${w}.png`) });
      check(`${w} px : sans débordement :`, await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await opt.setViewportSize({ width: 1000, height: 900 });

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
    check('aucune erreur :', !errors.length);
    if (errors.length) console.log(errors);
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
