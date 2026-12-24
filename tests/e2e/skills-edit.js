// Modifier un skill dans les réglages : skill perso (même identifiant, nom et consignes changés), skill intégré
// (devient une version perso qui le remplace, « Rétablir l'original » la retire), annulation, largeurs étroites ;
// renommer l'identifiant (/nom) d'un skill perso, refusé pour un skill de catalogue ou qui remplace un intégré.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('skills-edit'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ customSkills: [{ id: 'standup', name: 'Standup', description: 'Point du matin', prompt: 'Prépare mon point du matin.', context: 'history' },
      { id: 'cr-equipe', name: 'CR équipe', prompt: 'Compte rendu.' },
      { id: 'partage', name: 'Partagé', prompt: 'Venu d’un catalogue.', source: { catalog: 'c1', id: 'partage', version: '1.0.0' } },
      { id: 'revue-c1', name: 'Revue', prompt: 'Relis la PR.', source: { catalog: 'c1', item: 'revue', version: '1.0.0' } },
      { id: 'revue', name: 'Ma revue', prompt: 'Ma version locale.' }],
    settings: { publish: { confluence: { skill: 'cr-equipe' } } } }));
    const errors = [];
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
    opt.on('dialog', (d) => d.accept());
    await opt.goto(`chrome-extension://${ID}/options/options.html#memory`);
    await opt.click('button[data-tab="memory"]');
    await opt.waitForSelector('#skills li:has-text("/standup")');
    const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('customSkills'))).customSkills;

    // Skill perso : le formulaire se remplit, l'identifiant reste, nom et consignes changent.
    await opt.click('#skills li:has-text("/standup") button:has-text("Modifier")');
    const form = await opt.evaluate(() => ({ name: document.getElementById('skill-name').value, prompt: document.getElementById('skill-prompt').value, ctx: document.getElementById('skill-context').value,
      head: document.getElementById('skill-editing').textContent, btn: document.getElementById('skill-add').textContent, cancel: !document.getElementById('skill-cancel').hidden }));
    check('formulaire rempli (nom, consignes, contexte) :', form.name === 'Standup' && form.prompt === 'Prépare mon point du matin.' && form.ctx === 'history');
    check('mode modification affiché :', form.head.includes('Modifier /standup') && form.btn === 'Enregistrer les modifications' && form.cancel);
    for (const w of [380, 470]) {
      await opt.setViewportSize({ width: w, height: 800 });
      await opt.locator('.skill-form').screenshot({ path: shot(`skills-edit-${w}.png`) });
      check(`${w} px : formulaire sans débordement :`, await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await opt.setViewportSize({ width: 1000, height: 800 });
    // Consignes longues : colorées pendant la saisie (couche sous le texte, même défilement), sans blanc sous le formulaire.
    await opt.fill('#skill-prompt', ['## Étapes', '1. **Lire** la page', '- appeler `outil`', ...Array.from({ length: 70 }, (_, i) => `ligne ${i}`)].join('\n'));
    await opt.evaluate(() => { const t = document.getElementById('skill-prompt'); t.scrollTop = 200; t.dispatchEvent(new Event('scroll')); });
    const hl = await opt.evaluate(() => { const l = document.querySelector('.sk-hl'), t = document.getElementById('skill-prompt'), m = document.querySelector('.sk-main');
      return { head: !!l?.querySelector('.sk-h'), code: !!l?.querySelector('.sk-c'), same: l?.textContent.startsWith(t.value), scroll: l?.scrollTop === t.scrollTop,
        transparent: getComputedStyle(t).color === 'rgba(0, 0, 0, 0)', blank: m.scrollHeight - m.clientHeight }; });
    check('consignes colorées pendant la saisie (titre, `code`), couche alignée :', hl.head && hl.code && hl.same && hl.scroll && hl.transparent);
    check('pas de blanc sous le formulaire d’édition :', hl.blank <= 40);
    await opt.fill('#skill-name', 'Point du matin');
    await opt.fill('#skill-prompt', 'Prépare mon point du matin, en trois puces.');
    await opt.click('#skill-add');
    // « Point du matin » figure déjà dans la description : attendre la fin de l'enregistrement, pas ce texte.
    await opt.waitForFunction(() => document.getElementById('skill-editing').hidden && !document.getElementById('skill-name').value);
    let list = await stored();
    list = list.filter((x) => x.id === 'standup');
    check('même identifiant, nom et consignes mis à jour, contexte gardé :', list.length === 1 && list[0].id === 'standup' && list[0].name === 'Point du matin' && list[0].prompt.endsWith('trois puces.') && list[0].context === 'history');
    check('formulaire revenu à la création :', await opt.evaluate(() => document.getElementById('skill-editing').hidden && document.getElementById('skill-add').textContent === 'Enregistrer le skill' && !document.getElementById('skill-name').value));

    // Annuler : rien n'est enregistré.
    await opt.click('#skills li:has-text("/standup") button:has-text("Modifier")');
    await opt.fill('#skill-prompt', 'NE PAS GARDER');
    await opt.click('#skill-cancel');
    check('annulation : rien enregistré, formulaire vidé :', (await stored())[0].prompt.endsWith('trois puces.') && !(await opt.inputValue('#skill-prompt')));

    // Skill intégré : la version modifiée le remplace, sous le même identifiant.
    await opt.click('details:has(#builtin) summary');
    await opt.click('#builtin li:has-text("/traduire") button:has-text("Modifier")');
    const builtinForm = await opt.evaluate(() => ({ prompt: document.getElementById('skill-prompt').value, head: document.getElementById('skill-editing').textContent }));
    check('skill intégré : ses consignes chargées, remplacement annoncé :', builtinForm.prompt.startsWith('Traduis') && /remplacera le skill intégré/.test(builtinForm.head));
    await opt.fill('#skill-prompt', 'Traduis en anglais britannique, ton professionnel.');
    await opt.click('#skill-add');
    await opt.waitForSelector('#builtin li:has-text("/traduire") button:has-text("Rétablir")');
    list = await stored();
    const tr = list.find((s) => s.id === 'traduire');
    check('version perso du skill intégré enregistrée :', tr?.prompt === 'Traduis en anglais britannique, ton professionnel.' && tr.name === 'Traduire');
    // Une deuxième modification repart de la version perso.
    await opt.click('#builtin li:has-text("/traduire") button:has-text("Modifier")');
    check('modifier à nouveau : la version perso est chargée :', (await opt.inputValue('#skill-prompt')).includes('britannique'));
    await opt.click('#skill-cancel');
    check('   identifiant figé (remplace un intégré) :', await opt.evaluate(() => document.getElementById('skill-id-row').hidden) === true);
    await opt.click('#builtin li:has-text("/traduire") button:has-text("Modifier")');
    check('   champ identifiant en lecture seule, raison donnée :', await opt.evaluate(() => document.getElementById('skill-id').readOnly && document.getElementById('skill-id-lock').textContent.includes('intégré')));
    await opt.click('#skill-cancel');

    // Renommer l'identifiant d'un skill perso : même place, l'ancien disparaît, le skill de publication suit.
    const order = async () => (await stored()).map((x) => x.id).join();
    await opt.click('#skills li:has-text("/cr-equipe") button:has-text("Modifier")');
    check('identifiant modifiable :', !(await opt.evaluate(() => document.getElementById('skill-id').readOnly)) && (await opt.inputValue('#skill-id')) === 'cr-equipe');
    await opt.fill('#skill-id', 'standup');
    await opt.click('#skill-add');
    check('   identifiant déjà pris : refusé', !(await opt.evaluate(() => document.getElementById('skill-id').validity.valid)) && (await order()).includes('cr-equipe'));
    for (const w of [380, 470]) {
      await opt.setViewportSize({ width: w, height: 800 });
      check(`   ${w} px : sans débordement :`, await opt.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await opt.locator('.skill-form').screenshot({ path: shot(`skills-rename-${w}.png`) });
    }
    await opt.setViewportSize({ width: 1000, height: 800 });
    const before = await order();
    await opt.fill('#skill-id', '/CR Valkyrie');
    await opt.click('#skill-add');
    await opt.waitForSelector('#skills li:has-text("/cr-valkyrie")');
    check('   renommé /cr-valkyrie, même place :', (await order()) === before.replace('cr-equipe', 'cr-valkyrie'));
    check('   skill de publication Confluence suivi :', (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.publish.confluence.skill === 'cr-valkyrie');

    // Skill installé depuis un catalogue : identifiant figé.
    await opt.click('#skills li:has-text("/partage") button:has-text("Modifier")');
    check('catalogue : identifiant figé, raison donnée :', await opt.evaluate(() => document.getElementById('skill-id').readOnly && document.getElementById('skill-id-lock').textContent.includes('catalogue')));
    await opt.locator('.skill-form').screenshot({ path: shot('skills-rename-catalog.png') });
    await opt.click('#skill-cancel');

    // Copie suffixée à l'installation (/revue-c1) : reprendre /revue reste local ; une autre commande est refusée.
    const msg = () => opt.evaluate(() => document.getElementById('skill-id').validationMessage);
    await opt.click('#skills li:has-text("/revue-c1") button:has-text("Modifier")');
    check('suffixe : commande modifiable, retour possible annoncé :', await opt.evaluate(() => !document.getElementById('skill-id').readOnly && document.getElementById('skill-id-lock').textContent.includes('/revue')));
    await opt.locator('.skill-form').screenshot({ path: shot('skills-rename-suffix.png') });
    await opt.fill('#skill-id', 'autre-nom');
    await opt.click('#skill-add');
    check('   autre commande : refusée (le catalogue n’est pas configuré) :', /Seule \/revue/.test(await msg()));
    await opt.fill('#skill-id', 'revue');
    await opt.click('#skill-add');
    check('   /revue encore prise : refusée, avec quoi faire :', /existe déjà : renommez ou supprimez/.test(await msg()));
    await opt.click('#skill-cancel');
    await opt.click('#skills li:has-text("/revue —") button:has-text("Supprimer")');
    await opt.waitForFunction(() => !document.querySelector('#skills li .skill-open')?.parentElement || ![...document.querySelectorAll('#skills li')].some((l) => l.textContent.startsWith('/revue —')));
    await opt.click('#skills li:has-text("/revue-c1") button:has-text("Modifier")');
    await opt.fill('#skill-id', 'revue');
    await opt.click('#skill-add');
    await opt.waitForSelector('#skills li:has-text("/revue —")');
    const back = (await stored()).find((x) => x.id === 'revue');
    check('   libérée : /revue reprise, provenance gardée, plus de /revue-c1 :', back?.source?.item === 'revue' && back.prompt === 'Relis la PR.' && !(await stored()).some((x) => x.id === 'revue-c1'));
    check('aucune erreur :', !errors.length);
    if (errors.length) console.log(errors);
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
