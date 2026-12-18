// Modifier un skill dans les réglages : skill perso (même identifiant, nom et consignes changés), skill intégré
// (devient une version perso qui le remplace, « Rétablir l'original » la retire), annulation, largeurs étroites.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('skills-edit'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ customSkills: [{ id: 'standup', name: 'Standup', description: 'Point du matin', prompt: 'Prépare mon point du matin.', context: 'history' }] }));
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
    await opt.fill('#skill-name', 'Point du matin');
    await opt.fill('#skill-prompt', 'Prépare mon point du matin, en trois puces.');
    await opt.click('#skill-add');
    await opt.waitForSelector('#skills li:has-text("Point du matin")');
    let list = await stored();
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
    check('aucune erreur :', !errors.length);
    if (errors.length) console.log(errors);
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
