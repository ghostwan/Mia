// Personnes (Réglages → Transcription) : annuaire « nom complet = nom affiché » et voix rattachées. Données à
// l'ancien format (voix sous des prénoms) migrées vers le nom complet de l'agenda quand il n'y a pas de doute ;
// voix ambiguë à rattacher à la main ; nom affiché modifiable ; ajout ; oubli et retrait confirmés.
// Enregistreur : autocomplétion des participants (annuaire, voix, agenda), identité retenue à l'ajout.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('people'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 900, height: 1000 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const v = (x, n) => ({ vec: [x, 1 - x], n, at: new Date(2026, 11, 3).getTime() });
  const day = new Date(Date.now() - 86400000).toDateString();
  await sw.evaluate(({ voices, day }) => chrome.storage.local.set({
    voices,
    recSettings: { userName: 'Erwan', firstNames: true, nicknames: '' },
    dashboardAgendaDays: { [day]: { day, events: [
      { id: 'e1', subject: 'Point', attendees: ['Paul Durand', 'Thomas Dubois', 'Inès Durand'], organizer: 'Thomas Martin' },
      { id: 'e2', subject: 'Rétro', attendees: ['Camille Martin', 'contact@exemple.test', 'Zoé'] },
    ] } },
  }), { voices: { Paul: v(0.1, 12), Thomas: v(0.2, 5), Inès: v(0.3, 2) }, day });
  const errors = [];
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
  await o.goto(`chrome-extension://${ID}/options/options.html#transcription`);
  await o.waitForSelector('#people-list li.voice', { state: 'attached' });
  await o.waitForSelector('#people-linked:not([hidden])').catch(() => {});
  const store = () => sw.evaluate(async () => { const { voices, recSettings } = await chrome.storage.local.get(['voices', 'recSettings']); return { voices: Object.keys(voices).sort(), dir: recSettings.nicknames }; });
  const rows = () => o.$$eval('#people-list li.voice', (l) => l.map((x) => `${x.dataset.name}${x.dataset.full ? `=${x.dataset.full}` : ''}`));
  let st = await store();
  verify('migration: voix sous leur nom complet', JSON.stringify(st.voices) === '["Inès Durand","Paul Durand","Thomas"]',
    '| annuaire', st.dir.split('\n').sort().join('|') === 'Inès Durand = Inès|Paul Durand = Paul', '| message', /2 voix rattachées.*Paul → Paul Durand/.test(await o.textContent('#people-linked')));
  verify('   liste', JSON.stringify(await rows()) === '["Inès=Inès Durand","Paul=Paul Durand","Thomas"]', '| nom complet en titre', (await o.textContent('#people-list li[data-full="Paul Durand"] .v-name')) === 'Paul Durand', '| Thomas ambigu : voix sans identité', (await o.textContent('#people-list li.orphan')).includes('Voix sans identité'));
  await o.evaluate(() => document.getElementById('people-sec').scrollIntoView());
  await o.screenshot({ path: shot('people-list.png') });

  // Rattacher la voix ambiguë : suggestions de l'agenda, Entrée.
  await o.click('#people-list li.orphan button[title^="Rattacher"]');
  verify('rattacher: suggestions de l’agenda', JSON.stringify(await o.$$eval('#person-known option', (l) => l.map((x) => x.value))) === '["Camille Martin","Thomas Dubois","Thomas Martin"]');
  await o.fill('#people-list .v-rename', 'Thomas Martin'); await o.press('#people-list .v-rename', 'Enter');
  await o.waitForSelector('#people-list li[data-full="Thomas Martin"]');
  st = await store();
  verify('   voix et annuaire', st.voices.includes('Thomas Martin') && !st.voices.includes('Thomas') && st.dir.includes('Thomas Martin = Thomas'));

  // Nom affiché modifié : la voix reste sous l'identité.
  await o.click('#people-list li[data-full="Paul Durand"] .v-nick');
  await o.fill('#people-list .v-rename', 'Polo'); await o.press('#people-list .v-rename', 'Enter');
  await o.waitForSelector('#people-list li[data-name="Polo"]');
  st = await store();
  verify('nom affiché: changé', st.dir.includes('Paul Durand = Polo'), '| voix inchangée', st.voices.includes('Paul Durand'));

  // Ajout : nom affiché proposé (prénom).
  await o.fill('#person-full', 'Camille Martin');
  verify('ajout: nom affiché proposé', await o.inputValue('#person-nick') === 'Camille');
  await o.click('#person-add');
  await o.waitForSelector('#people-list li[data-full="Camille Martin"]');
  verify('   ajoutée, sans voix', (await o.textContent('#people-list li[data-full="Camille Martin"]')).includes('pas de voix apprise'));

  // Oublier une voix, retirer une personne : confirmés sur la ligne.
  await o.click('#people-list li[data-full="Inès Durand"] button[title="Oublier sa voix"]');
  verify('oubli: confirmation', (await o.textContent('#people-list li[data-full="Inès Durand"]')).includes('Oublier sa voix ?'), '| rien d’effacé avant', (await store()).voices.includes('Inès Durand'));
  await o.click('#people-list li[data-full="Inès Durand"] button:has-text("Oublier")');
  await o.waitForFunction(() => document.querySelector('#people-list li[data-full="Inès Durand"]')?.textContent.includes('pas de voix apprise'));
  verify('   voix oubliée, personne gardée', !(await store()).voices.includes('Inès Durand'));
  await o.click('#people-list li[data-full="Inès Durand"] button[title="Retirer cette personne"]');
  await o.click('#people-list li[data-full="Inès Durand"] button:has-text("Retirer")');
  await o.waitForFunction(() => !document.querySelector('#people-list li[data-full="Inès Durand"]'));
  verify('retrait: personne retirée', !(await store()).dir.includes('Inès'));

  // Import d'une liste : nouvelles personnes, voix rattachées ; alias et autre graphie du nom fusionnés.
  await sw.evaluate(() => chrome.storage.local.get('voices').then(({ voices }) => {
    const v = (n) => ({ vec: [0.5, 0.5], n, at: Date.now() });
    return chrome.storage.local.set({ voices: { ...voices, 'Julien B': v(3), 'Julien B.': v(4), 'Julien MOREL': v(5), Yann: v(2) } });
  }));
  await o.click('.people-import summary');
  await o.fill('#people-import-text', 'Julien Morel = Julien B\nJulien Morel = Julien B.\nYann Riou = Yann\nPaul Durand = Paulo');
  await o.click('#people-import');
  await o.waitForFunction(() => /✓/.test(document.getElementById('people-import-result').textContent));
  st = await store();
  const vs = await sw.evaluate(async () => (await chrome.storage.local.get('voices')).voices);
  verify('import: bilan', (await o.textContent('#people-import-result')).trim() === '✓ 2 personnes ajoutées, 4 voix rattachées.', '| voix fusionnées', !!vs['Julien Morel'] && !vs['Julien B'] && !vs['Julien B.'] && !vs['Julien MOREL'] && vs['Julien Morel'].n === 12,
    '| Yann rattaché', !!vs['Yann Riou'] && !vs.Yann, '| personne existante gardée (nom affiché inchangé)', st.dir.includes('Paul Durand = Polo') && !st.dir.includes('Paulo'),
    '| annuaire', st.dir.includes('Julien Morel = Julien B') && !st.dir.includes('= Julien B.') && st.dir.includes('Yann Riou = Yann'));

  // Enregistreur : autocomplétion (annuaire, voix, agenda) sur le début des mots ; identité retenue.
  const r = await ctx.newPage(); r.on('pageerror', (e) => errors.push(e.message));
  await r.goto(`chrome-extension://${ID}/record/recorder.html`);
  await r.waitForSelector('.people-add');
  await r.fill('.people-add', 'dub');
  await r.waitForSelector('.people-suggest li');
  const sugg = await r.$$eval('.people-suggest li', (l) => l.map((x) => x.textContent));
  verify('autocomplétion: « dub »', JSON.stringify(sugg) === '["Thomas Dubois"]');
  await r.fill('.people-add', 'po');
  await r.waitForFunction(() => [...document.querySelectorAll('.people-suggest li')].some((x) => x.textContent === 'PoloPaul Durand'));
  verify('   par nom affiché, avec nom complet', true);
  await r.fill('.people-add', 'dub'); await r.waitForSelector('.people-suggest li');
  await r.press('.people-add', 'Enter');
  await r.waitForFunction(() => [...document.querySelectorAll('#people-chips .chip')].some((c) => c.textContent.includes('Thomas D.')));
  verify('   ajout au clavier : nom affiché distinct de l’autre Thomas', true);
  await r.waitForFunction(async () => true);
  for (let i = 0; i < 20 && !(await store()).dir.includes('Thomas Dubois = Thomas D.'); i++) await r.waitForTimeout(150);
  verify('   identité retenue dans l’annuaire', (await store()).dir.includes('Thomas Dubois = Thomas D.'));
  await r.screenshot({ path: shot('people-autocomplete.png') });
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
