// Importer des skills depuis le disque (Réglages → Skills) : un SKILL.md seul, un dossier de skills (README ignoré),
// aperçu avant enregistrement, case décochée non importée, remplacement d'un skill perso annoncé, largeurs étroites.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  const dir = tmp('skills-import-files');
  const put = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
  const single = put('seul/SKILL.md', '---\nname: Standup\ndescription: Point du matin, version disque\nmia-context: history\n---\nPrépare mon point du matin depuis le disque.');
  put('lot/retro/SKILL.md', '---\nname: Rétro\ndescription: Prépare la rétro\n---\nListe ce qui a marché et ce qui a coincé.');
  put('lot/retro/README.md', 'Descriptif : pas un skill.');
  put('lot/hebdo/SKILL.md', '---\nname: Hebdo\n---\nFais le point de la semaine.');

  const ctx = await chromium.launchPersistentContext(tmp('skills-import'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ customSkills: [{ id: 'standup', name: 'Standup', description: 'Point', prompt: 'Ancienne version.' }] }));
    const errors = [];
    const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
    await opt.goto(`chrome-extension://${ID}/options/options.html#memory`);
    await opt.click('button[data-tab="memory"]');
    await opt.waitForSelector('#skills li:has-text("/standup")');
    const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('customSkills'))).customSkills;

    // Un SKILL.md seul : aperçu, remplacement du skill perso annoncé, puis enregistrement.
    await opt.setInputFiles('#skill-import-file', single);
    await opt.waitForSelector('dialog.mia-dlg .dlg-skill');
    const dlg = await opt.evaluate(() => ({ title: document.querySelector('dialog.mia-dlg .dlg-head strong').textContent, warn: document.querySelector('.dlg-skill .dlg-find')?.textContent || '' }));
    check('fenêtre d’aperçu du skill :', dlg.title.includes('Standup'));
    check('remplacement du skill perso annoncé :', /remplace votre skill/.test(dlg.warn));
    await opt.click('dialog.mia-dlg .dlg-skill summary small');
    check('consignes visibles en dépliant :', (await opt.textContent('dialog.mia-dlg .dlg-skill pre')).includes('depuis le disque'));
    await opt.click('dialog.mia-dlg .dlg-foot button.primary');
    await opt.waitForSelector('dialog.mia-dlg', { state: 'detached' });
    let list = await stored();
    const st = list.find((s) => s.id === 'standup');
    check('skill remplacé, contexte repris :', list.length === 1 && st.prompt.endsWith('depuis le disque.') && st.context === 'history' && st.description === 'Point du matin, version disque');

    // Un dossier : deux skills trouvés (README ignoré), l'un décoché.
    await opt.setInputFiles('#skill-import-folder', path.join(dir, 'lot'));
    await opt.waitForSelector('dialog.mia-dlg .dlg-skill');
    const ids = await opt.$$eval('dialog.mia-dlg .dlg-skill summary b', (b) => b.map((x) => x.textContent.trim()).sort());
    check('dossier : deux skills, README ignoré :', JSON.stringify(ids) === JSON.stringify(['/hebdo', '/retro']));
    for (const w of [380, 470]) {
      await opt.setViewportSize({ width: w, height: 800 });
      check(`${w} px : fenêtre sans débordement :`, await opt.evaluate(() => { const d = document.querySelector('dialog.mia-dlg'); return d.scrollWidth <= d.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth; }));
      await opt.locator('dialog.mia-dlg').screenshot({ path: shot(`skills-import-${w}.png`) });
    }
    await opt.setViewportSize({ width: 1000, height: 800 });
    await opt.uncheck('dialog.mia-dlg .dlg-skill:has(b:text("/hebdo")) input');
    await opt.click('dialog.mia-dlg .dlg-foot button.primary');
    await opt.waitForSelector('#skills li:has-text("/retro")');
    list = await stored();
    check('seul le skill coché est importé :', list.some((s) => s.id === 'retro' && s.name === 'Rétro') && !list.some((s) => s.id === 'hebdo'));
    check('aucune erreur :', !errors.length);
    if (errors.length) console.log(errors);
  } finally {
    await ctx.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
