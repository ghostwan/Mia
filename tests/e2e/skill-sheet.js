// Fiche d'un skill : réglages (clic sur le nom), aperçu Markdown ↔ source SKILL.md numérotée et colorée, détails ⓘ,
// copier, Modifier → éditeur en fenêtre (numéros de ligne, aperçu), enregistrement ; menu / du chat : voir, Utiliser.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, !!ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
const PROMPT = '# Crowdin strings\n\nÀ utiliser quand :\n- depuis une **spec** Confluence ;\n- ou des paires `__KEY -> texte`.\n\n## Prérequis\n\n```sh\ncommand -v curl python3\n```\n\nUne ligne très longue qui doit passer à la ligne dans le panneau étroit sans décaler les numéros des lignes suivantes, voilà.';

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('skill-sheet'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1100, height: 900 } });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate((prompt) => chrome.storage.local.set({ customSkills: [{ id: 'crowdin-strings', name: 'Crowdin strings', description: 'Crée des source strings Crowdin.', prompt, env: ['CROWDIN_TOKEN'] }] }), PROMPT);
    const errors = [];
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
    opt.on('dialog', (d) => d.accept());
    await opt.goto(`chrome-extension://${ID}/options/options.html#memory`);
    await opt.waitForSelector('#skills li .skill-open:has-text("/crowdin-strings")');
    const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('customSkills'))).customSkills;

    // Fiche : titre, origine, description, aperçu Markdown.
    await opt.click('#skills .skill-open:has-text("/crowdin-strings")');
    await opt.waitForSelector('dialog.sk-sheet[open] .sk-md');
    const sheet = await opt.evaluate(() => { const d = document.querySelector('dialog.sk-sheet'); return { title: d.querySelector('h2').textContent, origin: d.querySelector('.sk-origin')?.textContent, desc: d.querySelector('.sk-desc')?.textContent,
      h1: d.querySelector('.sk-md h1')?.textContent, li: d.querySelectorAll('.sk-md li').length, pre: !!d.querySelector('.sk-md pre'), strong: d.querySelector('.sk-md strong')?.textContent }; });
    check('fiche : /commande, origine, description', sheet.title === '/crowdin-strings' && sheet.origin === 'Skill perso' && sheet.desc.includes('Crowdin'));
    check('   aperçu Markdown (titre, liste, gras, bloc de code)', sheet.h1 === 'Crowdin strings' && sheet.li === 2 && sheet.pre && sheet.strong === 'spec');
    for (const w of [1100, 470, 380]) {
      await opt.setViewportSize({ width: w, height: 900 });
      check(`   ${w} px : rien ne déborde`, await opt.evaluate(() => { const d = document.querySelector('dialog.sk-sheet'); return d.scrollWidth <= d.clientWidth + 1 && d.querySelector('.sk-head').scrollWidth <= d.querySelector('.sk-head').clientWidth + 1; }));
      await opt.locator('dialog.sk-sheet').screenshot({ path: shot(`skill-sheet-preview-${w}.png`) });
    }
    // Source : SKILL.md numéroté, en-tête coloré, une ligne logique = un numéro.
    await opt.click('dialog.sk-sheet button[aria-label="Source"]');
    const src = await opt.evaluate(() => { const lis = [...document.querySelectorAll('dialog.sk-sheet .sk-src li')]; return { n: lis.length, first: lis[0].textContent, key: lis[1].querySelector('.sk-k')?.textContent, env: lis.some((l) => l.textContent.includes('mia-env: "CROWDIN_TOKEN"')), head: !!document.querySelector('.sk-src .sk-h'), last: lis.at(-1).textContent }; });
    const expected = 5 + 1 + PROMPT.split('\n').length; // ---, name, description, mia-env, ---, ligne vide, consignes
    check('source : SKILL.md complet, numéroté ligne par ligne', src.n === expected && src.first === '---' && src.key === 'name' && src.env && src.head && src.last.endsWith('voilà.'));
    for (const w of [470, 380]) {
      await opt.setViewportSize({ width: w, height: 900 });
      await opt.locator('dialog.sk-sheet').screenshot({ path: shot(`skill-sheet-source-${w}.png`) });
    }
    await opt.setViewportSize({ width: 1100, height: 900 });
    await opt.click('dialog.sk-sheet button[aria-label="Détails"]');
    check('ⓘ : nom et variables d’environnement', /Variables d'environnement : CROWDIN_TOKEN/.test(await opt.textContent('dialog.sk-sheet .sk-info')));
    await opt.click('dialog.sk-sheet button[aria-label="Plus d’actions"]');
    check('menu ⋯ : copier, partager, supprimer', /Copier le SKILL\.md[\s\S]*Partager[\s\S]*Supprimer/.test(await opt.textContent('dialog.sk-sheet .sk-menu')));

    // Modifier : éditeur en fenêtre, numéros alignés sur les lignes (même repliées), aperçu.
    await opt.click('dialog.sk-sheet .sk-edit-btn');
    await opt.waitForSelector('dialog.sk-editing[open] #skill-prompt');
    const ed = await opt.evaluate(() => { const g = [...document.querySelectorAll('.sk-editing .sk-gutter > div')].filter((x) => x.textContent); return { title: document.querySelector('dialog.sk-editing h2').textContent, n: g.length, tall: Math.max(...g.map((x) => x.offsetHeight)) > Math.min(...g.map((x) => x.offsetHeight)) * 1.5, name: document.getElementById('skill-name').value }; });
    check('éditeur : titre, champs remplis, un numéro par ligne', ed.title === 'Modifier /crowdin-strings' && ed.name === 'Crowdin strings' && ed.n === PROMPT.split('\n').length);
    for (const w of [1100, 470, 380]) {
      await opt.setViewportSize({ width: w, height: 900 });
      await opt.waitForTimeout(50);
      const r = await opt.evaluate(() => { const g = [...document.querySelectorAll('.sk-editing .sk-gutter > div')].filter((x) => x.textContent); const d = document.querySelector('dialog.sk-editing');
        return { tall: Math.max(...g.map((x) => x.offsetHeight)) > Math.min(...g.map((x) => x.offsetHeight)) * 1.5, fits: d.scrollWidth <= d.clientWidth + 1 }; });
      check(`   ${w} px : sans débordement${w < 600 ? ', ligne longue repliée sous un seul numéro' : ''}`, r.fits && (w >= 600 || r.tall));
      await opt.locator('dialog.sk-editing').screenshot({ path: shot(`skill-sheet-edit-${w}.png`) });
    }
    await opt.setViewportSize({ width: 1100, height: 900 });
    await opt.fill('#skill-prompt', `${PROMPT}\n\nNouvelle ligne.`);
    check('   saisie : numéros mis à jour', await opt.evaluate(() => [...document.querySelectorAll('.sk-editing .sk-gutter > div')].filter((x) => x.textContent).length) === PROMPT.split('\n').length + 2);
    await opt.click('.sk-editing button[aria-label="Aperçu"]');
    check('   aperçu des consignes en cours', (await opt.textContent('.sk-editing .sk-edit-preview')).includes('Nouvelle ligne.'));
    await opt.click('.sk-editing button[aria-label="Éditer"]');
    await opt.click('#skill-add');
    await opt.waitForSelector('dialog.sk-editing', { state: 'detached' });
    check('enregistré, fenêtre fermée, formulaire revenu sous la liste', (await stored())[0].prompt.endsWith('Nouvelle ligne.') && await opt.evaluate(() => !!document.querySelector('section[data-tab="memory"] .skill-form') && document.getElementById('skill-add').textContent === 'Enregistrer le skill'));
    // Échap : annule, rien d'enregistré.
    await opt.click('#skills li:has-text("/crowdin-strings") button:has-text("Modifier")');
    await opt.waitForSelector('dialog.sk-editing[open]');
    await opt.fill('#skill-prompt', 'NE PAS GARDER');
    await opt.keyboard.press('Escape');
    await opt.waitForSelector('dialog.sk-editing', { state: 'detached' });
    check('Échap : rien enregistré, formulaire vidé et revenu', !(await stored())[0].prompt.includes('NE PAS') && !(await opt.inputValue('#skill-prompt')) && await opt.evaluate(() => !!document.querySelector('section[data-tab="memory"] .skill-form')));
    // Lien du panneau : #memory/skill=<id> ouvre l'éditeur.
    const linked = await ctx.newPage(); linked.on('pageerror', (e) => errors.push(e.message));
    await linked.goto(`chrome-extension://${ID}/options/options.html#memory/skill=crowdin-strings`);
    await linked.waitForSelector('dialog.sk-editing[open]');
    check('lien #memory/skill= : éditeur ouvert', (await linked.inputValue('#skill-name')) === 'Crowdin strings');
    await linked.close();
    check('réglages : aucune erreur', !errors.length || (console.log(errors), false));

    // Menu / du chat : voir la fiche, Utiliser pré-remplit la saisie.
    const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
    await panel.setViewportSize({ width: 400, height: 800 });
    await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await panel.click('#input');
    await panel.keyboard.type('/crow');
    await panel.waitForSelector('#popup .item:has-text("/crowdin-strings") .view');
    await panel.hover('#popup .item:has-text("/crowdin-strings")');
    await panel.dispatchEvent('#popup .item:has-text("/crowdin-strings") .view', 'mousedown');
    await panel.waitForSelector('dialog.sk-sheet[open] .sk-md h1');
    check('panneau : fiche ouverte depuis le menu /', (await panel.textContent('dialog.sk-sheet h2')) === '/crowdin-strings' && await panel.evaluate(() => { const d = document.querySelector('dialog.sk-sheet'); return d.scrollWidth <= d.clientWidth + 1; }));
    await panel.locator('dialog.sk-sheet').screenshot({ path: shot('skill-sheet-panel-400.png') });
    await panel.click('dialog.sk-sheet button:has-text("Utiliser")');
    check('   Utiliser : /commande pré-remplie', (await panel.inputValue('#input')) === '/crowdin-strings ');
    check('panneau : aucune erreur', !errors.length || (console.log(errors), false));
  } finally { await ctx.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
