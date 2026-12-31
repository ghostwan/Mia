// Combinaisons modèle + langue de la transcription (1.26) : migration de l'ancien réglage, gestion dans les
// réglages, liste partagée avec l'enregistreur 🎙.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('combos'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.transcription;
  // Profil neuf : le démarrage n'écrit rien (aucun réglage à migrer), donc pas de course avec l'écriture
  // de l'ancien format ci-dessous.
  await new Promise((r) => setTimeout(r, 300));
  console.log('profil neuf, rien écrit au démarrage :', !(await sw.evaluate(() => chrome.storage.local.get('settings'))).settings);
  // Ancien format : un seul réglage (Canary en anglais) et une combinaison propre à l'enregistreur 🎙.
  await sw.evaluate(() => chrome.storage.local.set({
    settings: { transcription: { engine: 'local', model: 'nemo-canary-1b-v2', language: 'en' } },
    recSettings: { combos: [{ id: 'r1', name: 'Turbo', model: 'onnx-community/whisper-large-v3-turbo', language: 'fr' }], comboId: 'r1' },
  }));
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewportSize({ width: 900, height: 1400 });
  await p.goto(`chrome-extension://${ID}/options/options.html`);
  await p.click('button[data-tab="transcription"]');
  await p.waitForSelector('#asr-combos .combo');
  const names = await p.$$eval('#asr-combos .combo strong', (e) => e.map((x) => x.textContent));
  check(`combinaisons reprises (${names.join(' | ')}) :`, names.join('|') === 'Rapide, langue automatique|Français imposé|Turbo|Mon réglage');
  check('ancien réglage coché par défaut :', await p.isChecked('#asr-combos .combo:has-text("Mon réglage") input[type=radio]'));
  check('plus de champ Modèle unique :', !(await p.$('#asr-model')));
  check('langue réservée au moteur API :', !(await p.isVisible('#asr-language')));
  await p.click('#asr-catalogue .model:has-text("Whisper base") button');
  await p.waitForSelector('#asr-combos .combo:has-text("Léger")');
  check('modèle proposé ajouté :', (await stored()).combos.some((c) => c.model === 'whisper-base'));
  await p.fill('#asr-combo-name', 'Allemand'); await p.fill('#asr-combo-model', 'nemo-canary-1b-v2'); await p.fill('#asr-combo-language', 'DE');
  await p.click('#asr-combo-add');
  await p.waitForSelector('#asr-combos .combo:has-text("Allemand")');
  await p.fill('#asr-combo-model', 'nemo-canary-1b-v2'); await p.fill('#asr-combo-language', 'de'); await p.click('#asr-combo-add');
  check('doublon refusé :', /déjà enregistrée/.test(await p.textContent('#asr-combo-error')));
  await p.check('#asr-combos .combo:has-text("Français imposé") input[type=radio]');
  await p.waitForTimeout(300);
  let t = await stored();
  check(`par défaut : ${t.comboId}, ${t.model}, ${t.language} :`, t.comboId === 'nemo-canary-1b-v2|fr' && t.model === 'nemo-canary-1b-v2' && t.language === 'fr');
  await p.click('#asr-combos .combo:has-text("Allemand") button.danger');
  await p.waitForTimeout(300);
  check('combinaison supprimée :', !(await stored()).combos.some((c) => c.language === 'de'));
  await p.screenshot({ path: shot('asr-combos-reglages.png'), fullPage: true });

  // Dictée du chat : sa propre combinaison, choisie dans les réglages (vide = celle par défaut).
  check('dictée : « comme les réunions » par défaut :', (await p.inputValue('#asr-dictation')) === '' && !(await stored()).dictationComboId);
  await p.selectOption('#asr-dictation', 'nemo-parakeet-tdt-0.6b-v3|');
  await p.waitForFunction(() => chrome.storage.local.get('settings').then((s) => s.settings.transcription.dictationComboId === 'nemo-parakeet-tdt-0.6b-v3|'));
  // Dictée du téléphone : moteur de Mia par défaut, navigateur au choix, gardé après rechargement.
  check('téléphone : moteur de Mia par défaut :', (await p.inputValue('#asr-phone')) === 'machine');
  await p.selectOption('#asr-phone', 'browser');
  await p.waitForFunction(() => chrome.storage.local.get('settings').then((s) => s.settings.transcription.phoneDictation === 'browser'));
  await p.reload(); await p.click('button[data-tab="transcription"]'); await p.waitForSelector('#asr-combos .combo');
  check('téléphone : choix gardé :', (await p.inputValue('#asr-phone')) === 'browser' && (await p.inputValue('#asr-dictation')) === 'nemo-parakeet-tdt-0.6b-v3|');
  await p.locator('#asr-dictation').scrollIntoViewIfNeeded();
  await p.screenshot({ path: shot('combos-dictee.png') });
  // Enregistreur 🎙 : la même liste ; le choix devient la combinaison par défaut.
  await p.goto(`chrome-extension://${ID}/record/recorder.html`);
  await p.waitForSelector('#rec-combo option', { state: 'attached' });
  const rec = await p.$$eval('#rec-combo option', (o) => o.map((x) => x.value));
  check(`enregistreur : même liste (${rec.length}) :`, rec.length === (await stored()).combos.length && (await p.inputValue('#rec-combo')) === 'nemo-canary-1b-v2|fr');
  await p.selectOption('#rec-combo', 'onnx-community/whisper-large-v3-turbo|fr');
  await p.waitForTimeout(300);
  check('choix retenu comme combinaison par défaut :', (await stored()).model === 'onnx-community/whisper-large-v3-turbo');
  check('dictée : son choix ne suit pas l\'enregistreur :', (await stored()).dictationComboId === 'nemo-parakeet-tdt-0.6b-v3|');
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
