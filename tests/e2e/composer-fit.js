// Barre de saisie sur un écran étroit (téléphone) : le bouton d'envoi et le nom du modèle restent visibles ; les outils de
// gauche se replient dans « ⋯ », du moins utilisé au plus utilisé, et restent utilisables depuis ce menu.
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('composer-fit'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${sw.url().split('/')[2]}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  // Pire cas : tous les boutons de la barre, modèle au nom long.
  await p.evaluate(() => {
    for (const id of ['btn-translate', 'ctx-meter']) document.getElementById(id).hidden = false;
    document.getElementById('model').append(new Option('Claude Sonnet 5.6 (aperçu)', 'long', true, true));
  });
  const fit = () => p.evaluate(() => {
    const rect = (id) => document.getElementById(id).getBoundingClientRect();
    const [send, model, box] = [rect('btn-send'), rect('model'), document.querySelector('footer').getBoundingClientRect()];
    const bar = document.querySelector('footer .toolbar');
    return { send: send.width >= 30 && send.right <= box.right - 4 && send.left >= model.right, model: Math.round(model.width), tight: bar.classList.contains('tight'),
      more: !document.getElementById('btn-tools').hidden, folded: [...bar.querySelectorAll('.icon.overflowed')].map((b) => b.id).join(), mic: rect('btn-dictate').width >= 24, scroll: document.documentElement.scrollWidth <= innerWidth };
  });
  const at = async (width) => { await p.setViewportSize({ width, height: 700 }); await p.waitForTimeout(150); return fit(); };
  let f = await at(470);
  const full = f.model;
  verify('470 px : tout tient, pas de menu « ⋯ »:', f.send && !f.more && !f.folded, f.scroll);
  f = await at(360);
  verify('360 px : bouton d\'envoi entier, après le modèle:', f.send, '| nom du modèle entier:', f.model === full && !f.tight, '| micro gardé:', f.mic, '| rien ne déborde:', f.scroll);
  verify('   outils de gauche repliés dans « ⋯ »:', f.more && f.folded.split(',').length >= 3 && f.folded.includes('btn-translate'), f.folded);
  // Le menu s'ouvre au-dessus de la saisie ; un outil replié marche depuis le menu.
  await p.click('#btn-tools');
  await p.waitForSelector('#tools-menu .item');
  verify('   menu au-dessus de la barre, dans l\'écran:', await p.evaluate(() => { const m = document.getElementById('tools-menu').getBoundingClientRect(); return m.bottom <= document.getElementById('btn-tools').getBoundingClientRect().top && m.left >= 0 && m.right <= innerWidth && m.top >= 0; }));
  await p.locator('footer').screenshot({ path: shot('composer-fit-360.png') });
  await p.screenshot({ path: shot('composer-fit-menu-360.png') });
  // Largeur intermédiaire : seuls les moins utilisés partent (traduction, capture), « Joindre » reste dans la barre.
  let mid = null;
  for (let w = 460; w > 360 && !mid; w -= 10) { const g = await at(w); if (g.more) mid = g; }
  verify('largeur intermédiaire : les moins utilisés d\'abord:', !!mid && mid.send && mid.folded.includes('btn-translate') && !mid.folded.includes('btn-attach'), mid?.folded);
  f = await at(320);
  verify('320 px : bouton d\'envoi toujours entier:', f.send, '| rien ne déborde:', f.scroll, f.folded);
  await at(360);
  await p.click('#btn-tools');
  await p.click('#tools-menu .item:has-text("Skills")');
  await p.waitForSelector('#popup:not([hidden])');
  verify('   « Skills » depuis le menu : la liste des skills s\'ouvre, menu refermé:', !(await p.$('#tools-menu')));
  f = await at(470);
  verify('retour à 470 px : outils revenus dans la barre:', !f.more && !f.folded);
  same('aucune erreur de page', errors.join(' | '), '');
  await ctx.close();
})();
