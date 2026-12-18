// Lexique de transcription : réglage (actif par défaut, vide), saisie normalisée et enregistrée, et application à ce que Mia
// relit et cherche dans les transcriptions déjà enregistrées (sans les modifier).
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('lexicon'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  await sw.evaluate(() => chrome.storage.local.set({ recMeetings: [{ id: 'm1', title: 'Point ZIA', startedAt: Date.UTC(2026, 10, 25, 9), status: 'done', durationSec: 600,
    segments: [{ t: 0, speaker: 'Sofian', text: "On avance sur ZI cette semaine, c'est le the eye du projet." }, { t: 30, speaker: 'Nadia', text: 'Le ticket jira est validé.' }] }] }));
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`);
  await page.addStyleTag({ content: '.tabpane{display:block!important}' });
  await page.waitForSelector('#lexicon-text');
  check('lexique actif par défaut, vide :', await page.isChecked('#lexicon-enabled') && (await page.inputValue('#lexicon-text')) === '');
  const kit = (name, args) => page.evaluate(async ([name, args]) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    return (await getToolkit(await getSettings())).run(name, args);
  }, [name, args]).catch(() => null);
  const before = await kit('recorded_meeting_transcript', { id: 'm1' });
  check('sans lexique : texte du moteur :', /sur ZI cette/.test(before));

  await page.fill('#lexicon-text', '# projets\nZIA = ZI, the eye\nJira\nJira\nSofiane = Sofian\n');
  await page.locator('#lexicon-text').blur();
  await page.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings?.transcription?.lexicon?.entries?.length === 3);
  const s = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.transcription.lexicon);
  check('enregistré (doublon et commentaire écartés) :', s.entries.length === 3 && s.enabled !== false && s.entries[0].term === 'ZIA' && s.entries[0].variants.join() === 'ZI,the eye');

  const after = await kit('recorded_meeting_transcript', { id: 'm1' });
  check('transcription relue corrigée :', /sur ZIA cette/.test(after) && /ZIA du projet/.test(after) && /ticket Jira/.test(after) && /Sofian :/.test(after) === true);
  const found = await kit('recorded_meetings_search', { query: 'ZIA avance' });
  check('chercher « ZIA » retrouve ce que le moteur avait écrit « ZI » :', /Transcription \| id m1/.test(found));
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings[0].segments[0].text);
  check('la transcription enregistrée n\'est pas modifiée :', /sur ZI cette/.test(stored));

  await page.uncheck('#lexicon-enabled');
  await page.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings.transcription.lexicon.enabled === false);
  check('désactivé : texte du moteur :', /sur ZI cette/.test(await kit('recorded_meeting_transcript', { id: 'm1' })));
  console.log('erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
