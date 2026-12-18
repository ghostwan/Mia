// Skills de Mia depuis le chat : liste avec origine, création et modification d'un skill perso (validées),
// modification d'un skill intégré (skill perso qui le remplace), suppression qui rétablit l'original,
// et dans les Réglages le skill intégré « modifié » avec « Rétablir l'original ».
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('skills-chat'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);

  const out = await panel.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings, getCustomSkills } = await import('/lib/storage.js');
    const k = await getToolkit({ ...(await getSettings()), features: {} });
    const r = { names: k.names.filter((n) => n.startsWith('skill_')).join(','), confirm: !!k.confirmation('skill_save') && !!k.confirmation('skill_delete') };
    r.created = await k.run('skill_save', { id: 'standup', name: 'Standup', description: 'Mon point du matin', prompt: 'Prépare mon standup.' });
    r.updated = await k.run('skill_save', { id: 'standup', name: 'Standup', prompt: 'Prépare mon standup en 3 lignes.' });
    r.builtin = await k.run('skill_save', { id: 'resumer', name: 'Résumer', prompt: 'Résume en 3 puces.' });
    r.list = await k.run('skill_get', {});
    r.one = await k.run('skill_get', { id: '/resumer' });
    r.stored = (await getCustomSkills()).map((s) => `${s.id}:${s.prompt}:${s.description || ''}`);
    r.refuse = await k.run('skill_delete', { id: 'traduire' });
    r.deleted = await k.run('skill_delete', { id: 'standup' });
    return r;
  });
  console.log('outils (sans module):', out.names, '| écritures validées', out.confirm);
  console.log('création / modification:', /créé/.test(out.created), /mis à jour/.test(out.updated), /remplace/.test(out.builtin));
  console.log('liste avec origine:', /\/standup .*\[perso\]/.test(out.list), /\/resumer .*\[perso \(remplace le skill intégré\)\]/.test(out.list), /\/traduire .*\[intégré\]/.test(out.list));
  console.log('lecture:', out.one.includes('Résume en 3 puces.'));
  console.log('stockage:', JSON.stringify(out.stored) === JSON.stringify(['standup:Prépare mon standup en 3 lignes.:Mon point du matin', 'resumer:Résume en 3 puces.:Résumé structuré de la page ou de la vidéo']));
  console.log('suppression:', /ne se supprime pas/.test(out.refuse), /supprimé/.test(out.deleted));

  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  opt.on('dialog', (d) => d.accept());
  await opt.goto(`chrome-extension://${ID}/options/options.html`);
  await opt.addStyleTag({ content: '.tabpane{display:block!important}' });
  await opt.waitForSelector('#builtin li', { state: 'attached' });
  await opt.evaluate(() => { document.getElementById('builtin').closest('details').open = true; });
  const row = '#builtin li:has-text("/resumer")';
  console.log('réglages: intégré marqué modifié', (await opt.textContent(row)).includes('modifié'));
  await opt.click(`${row} button:has-text("Rétablir")`);
  await opt.waitForFunction(() => !document.querySelector('#builtin').textContent.includes('modifié'));
  console.log('   rétabli:', (await sw.evaluate(async () => (await chrome.storage.local.get('customSkills')).customSkills)).length === 0);
  console.log('ERRORS:', errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
