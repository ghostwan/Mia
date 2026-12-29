// Participants de l'enregistreur 🎙 (1.42) : pastilles, prénoms seuls (agenda et saisie, initiale pour deux mêmes
// prénoms), voix apprises mises en évidence et proposées à l'ajout, case « Prénoms seulement » décochée.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('rec-people'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  // Voix apprises (empreintes factices) : « Paul Durand » sous son nom complet, « Inès » sous son prénom.
  await sw.evaluate(() => chrome.storage.local.set({ voices: { 'Paul Durand': { vec: [1, 0], n: 2, at: 1 }, 'Inès': { vec: [0, 1], n: 1, at: 1 }, Zoé: { vec: [1, 1], n: 1, at: 1 } } }));
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const attendees = ['Camille Martin', 'Thomas Dubois', 'Thomas Moreau', 'Paul Durand', 'Roy, Ines'].join('\n');
  await p.goto(`chrome-extension://${ID}/record/recorder.html?title=Daily&people=${encodeURIComponent(attendees)}`);
  await p.waitForSelector('#people-chips .chip');
  const chips = () => p.$$eval('#people-chips .chip', (l) => l.map((c) => `${c.textContent}${c.classList.contains('voice') ? '🎙' : ''}`).join(','));
  const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('recSettings'))).recSettings.people;
  check('agenda → prénoms, initiales, voix gardées:', await chips() === 'Camille,Thomas D.,Thomas M.,Paul Durand🎙,Inès🎙');
  check('liste enregistrée:', await stored() === 'Camille\nThomas D.\nThomas M.\nPaul Durand\nInès');
  check('voix proposées (hors liste):', JSON.stringify(await p.$$eval('#people-chips .people-voices option', (l) => l.map((o) => o.value))) === JSON.stringify(['', 'Zoé']));
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 700 }); await p.locator('#rec').screenshot({ path: shot(`rec-people-${w}.png`) }); }
  check('rien ne déborde à 380 px:', await p.$eval('#people-chips', (b) => b.scrollWidth <= b.clientWidth));

  await p.selectOption('#people-chips .people-voices', 'Zoé'); await p.waitForTimeout(150);
  await p.fill('#people-chips .people-add', 'Sarah Lefèvre'); await p.press('#people-chips .people-add', 'Enter'); await p.waitForTimeout(150);
  check('voix choisie et saisie réduite au prénom:', (await chips()).endsWith(',Zoé🎙,Sarah'));
  await p.click('#people-chips .chip:has-text("Camille") .chip-x'); await p.waitForTimeout(150);
  check('pastille retirée:', !(await stored()).includes('Camille'));
  // Retours arrière successifs dans la saisie vide : une pastille de moins à chaque appui, sans recliquer dans le champ.
  await p.click('#people-chips .people-add');
  const before = (await chips()).split(',').length;
  await p.keyboard.press('Backspace'); await p.waitForTimeout(100);
  await p.keyboard.press('Backspace'); await p.waitForTimeout(150);
  check('deux retours arrière → deux pastilles retirées, saisie gardée:', (await chips()).split(',').length === before - 2 && await p.evaluate(() => document.activeElement?.classList.contains('people-add')));
  await p.fill('#people-chips .people-add', 'Zoé'); await p.press('#people-chips .people-add', 'Enter');
  await p.fill('#people-chips .people-add', 'Sarah Lefèvre'); await p.press('#people-chips .people-add', 'Enter'); await p.waitForTimeout(150);

  // Case décochée : la saisie garde le nom complet.
  // Ces réglages se posent dans les réglages de Mia (réglages avancés) ; l'enregistreur ouvert les suit.
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
  await o.goto(`chrome-extension://${ID}/options/options.html#more/rec-first-names`);
  check('réglage avancé, par son lien :', await o.isVisible('#rec-first-names'));
  await o.uncheck('#rec-first-names'); await p.waitForTimeout(150);
  await p.fill('#people-chips .people-add', 'Léa Bernard'); await p.press('#people-chips .people-add', 'Enter'); await p.waitForTimeout(150);
  check('case décochée → nom complet:', (await stored()).endsWith('\nLéa Bernard'));
  // Recochée : la liste passe aussitôt aux prénoms (sauf voix apprises).
  await o.check('#rec-first-names'); await p.waitForTimeout(200);
  check('case recochée → prénoms:', (await stored()).endsWith('\nLéa') && (await stored()).includes('Paul Durand'));
  // Décochée de nouveau : retour aux noms complets, grâce à l'identité retenue au passage aux prénoms.
  await o.uncheck('#rec-first-names'); await p.waitForTimeout(250);
  check('case redécochée → noms complets:', (await stored()).endsWith('\nLéa Bernard'));
  await o.check('#rec-first-names'); await p.waitForTimeout(250);

  // Personnes (annuaire) : « Nom complet = nom affiché » remplace le nom (agenda et saisie), même multi-mots ; les autres suivent la case.
  // (les identités retenues plus haut, ex. « Sarah Lefèvre = Sarah L. », sont remplacées par ces diminutifs)
  await sw.evaluate(() => chrome.storage.local.get('recSettings').then(({ recSettings }) => chrome.storage.local.set({ recSettings: { ...recSettings, nicknames: 'thomas dubois = Tom\nSarah Lefèvre = Big Sarah' } })));
  await p.waitForTimeout(150);
  const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await sw.evaluate(() => chrome.storage.local.get('recSettings').then(({ recSettings }) => chrome.storage.local.set({ recSettings: { ...recSettings, people: '' } })));
  await q.goto(`chrome-extension://${ID}/record/recorder.html?title=Daily&people=${encodeURIComponent('Camille Martin\nThomas Dubois\nThomas Moreau')}`);
  await q.waitForSelector('#people-chips .chip');
  const qchips = () => q.$$eval('#people-chips .chip', (l) => l.map((c) => c.textContent).join(','));
  check('agenda → diminutif, autres en prénoms:', await qchips() === 'Camille,Tom,Thomas');
  await q.fill('#people-chips .people-add', 'Sarah Lefèvre'); await q.press('#people-chips .people-add', 'Enter'); await q.waitForTimeout(150);
  check('saisie → diminutif gardé tel quel:', (await qchips()).endsWith(',Big Sarah'));
  await q.close();

  // Gros annuaire (200 personnes, 60 voix) : retirer un participant ne fige pas la page (plus de 20 s avant la 2.4.0.24).
  await sw.evaluate(() => {
    const names = Array.from({ length: 200 }, (_, i) => `Nom${i} Famille${i}`);
    return chrome.storage.local.set({ voices: Object.fromEntries(names.slice(0, 60).map((x) => [x, { vec: [1, 0, 0], n: 5, at: 1 }])),
      recSettings: { userName: 'Moi', people: names.slice(0, 15).map((_, i) => `N${i}`).join('\n'), nicknames: names.map((x, i) => `${x} = N${i}`).join('\n') } });
  });
  const big = await ctx.newPage(); big.on('pageerror', (e) => errors.push(e.message));
  await big.goto(`chrome-extension://${ID}/record/recorder.html`);
  await big.waitForFunction(() => document.querySelectorAll('#people-chips .chip.voice').length === 15);
  const ms = await big.evaluate(() => { const t = performance.now(); document.querySelector('#people-chips .chip-x').click(); return performance.now() - t; });
  console.log('   retrait avec un gros annuaire :', Math.round(ms), 'ms');
  check('gros annuaire : participant retiré sans figer la page:', ms < 1000 && await big.evaluate(() => document.querySelectorAll('#people-chips .chip.voice').length === 14 && document.querySelector('.people-voices').options.length === 47));
  await big.close();

  if (errors.length) console.log(errors.join(' | '));
  check('aucune erreur de page:', !errors.length);
  await ctx.close();
})();
