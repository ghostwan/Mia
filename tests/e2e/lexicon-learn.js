// Apprentissage du lexique : corriger le texte d'une prise de parole dans l'enregistreur propose d'ajouter la correction
// au lexique ; le texte du moteur reste dans `raw` ; ce qui est déjà dans le lexique n'est pas reproposé.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, withTodayAgo, waitFor } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('lexicon-learn'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw); // dates « il y a 1 h » gardées dans la journée (liste du jour de l'enregistreur)
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  await sw.evaluate(() => chrome.storage.local.set({ recMeetings: [{ id: 'm1', title: 'Point ZIA', startedAt: todayAgo(3600e3), status: 'done', durationSec: 600,
    segments: [{ t: 0, speaker: '', text: 'On avance sur ZI cette semaine.' }, { t: 20, speaker: '', text: 'Le ZI est en retard sur le planning.' }, { t: 40, speaker: '', text: 'Merci à tous.' }] }] }));
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewportSize({ width: 470, height: 800 });
  await p.goto(`chrome-extension://${ID}/record/recorder.html`);
  await p.click('.meeting[data-id="m1"]');
  await p.waitForSelector('#view-transcript .seg-edit');
  const rows = () => p.$$eval('#view-transcript p', (l) => l.map((r) => r.querySelector('span')?.textContent));

  const edit = async (i, text) => {
    await p.locator('#view-transcript p').nth(i).locator('.seg-edit').click();
    await p.locator('#view-transcript textarea.seg-input').fill(text);
    await p.press('#view-transcript textarea.seg-input', 'Enter');
  };
  await edit(0, 'On avance sur ZIA cette semaine.');
  await p.waitForSelector('.lex-learn');
  const bar = await p.textContent('.lex-learn');
  check('proposition « ZI » → « ZIA », avec le nombre d\'autres occurrences :', /« ZI » → « ZIA »/.test(bar) && /encore dans 1 prise/.test(bar));
  const m = (await sw.evaluate(() => chrome.storage.local.get('recMeetings'))).recMeetings[0];
  check('texte corrigé, texte du moteur gardé dans raw, date de modification posée :', m.segments[0].text === 'On avance sur ZIA cette semaine.' && m.segments[0].raw === 'On avance sur ZI cette semaine.' && !!m.updatedAt);
  check('autres prises de parole intactes :', m.segments[1].text === 'Le ZI est en retard sur le planning.' && m.segments[1].raw === undefined);
  await p.screenshot({ path: shot('lexicon-learn-470.png') });
  check('la barre ne déborde pas à 470 px :', await p.$eval('.lex-learn', (b) => b.scrollWidth <= b.clientWidth + 1));

  await p.click('.lex-learn button:has-text("Ajouter")');
  await waitFor(p, async () => ((await chrome.storage.local.get('settings')).settings?.transcription?.lexicon?.entries || []).length === 1);
  const lex = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.transcription.lexicon;
  check('ajouté au lexique :', lex.entries[0].term === 'ZIA' && lex.entries[0].variants.join() === 'ZI' && lex.enabled !== false);
  check('réglages de l\'enregistreur intacts (recSettings non écrasé) :', !(await sw.evaluate(async () => (await chrome.storage.local.get('recSettings')).recSettings?.transcription)));

  await p.waitForSelector('.lex-learn', { state: 'detached', timeout: 7000 }); // le message de confirmation disparaît seul
  // Même correction ailleurs : déjà dans le lexique, rien n'est reproposé. Echap annule.
  await edit(1, 'Le ZIA est en retard sur le planning.');
  await p.waitForTimeout(300);
  check('déjà dans le lexique : pas de nouvelle proposition :', (await p.$$('.lex-learn')).length === 0);
  await p.locator('#view-transcript p').nth(2).locator('.seg-edit').click();
  await p.fill('#view-transcript textarea.seg-input', 'autre chose'); await p.press('#view-transcript textarea.seg-input', 'Escape');
  check('Échap annule :', (await rows())[2] === 'Merci à tous.');
  // Une correction sans remplacement (mot ajouté) ne propose rien.
  await edit(2, 'Merci beaucoup à tous.'); await p.waitForTimeout(300);
  check('mot ajouté : rien à apprendre :', (await p.$$('.lex-learn')).length === 0);
  console.log('erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
