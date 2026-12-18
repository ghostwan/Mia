// Mia Lite avec un faux moteur : direct, copie, différé, panne du moteur, reprise après fermeture.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const { EXT, LITE, LITE_ID: ID, FIX, tmp } = require('../lib');

/** Lance le navigateur avec l'extension et un hôte natif factice (variables d'environnement au choix). */
async function launch(env = {}, profile = tmp('lite')) {
  const launcher = path.join(tmp('launcher'), 'host.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\n${Object.entries(env).map(([k, v]) => `export ${k}="${v}"\n`).join('')}exec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, permissions: ['clipboard-read', 'clipboard-write'], args: [`--disable-extensions-except=${LITE}`, `--load-extension=${LITE}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const open = async () => { const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); await page.goto(`chrome-extension://${ID}/lite/recorder.html`); await page.waitForSelector('#meetings > *'); return page; };
  return { ctx, sw, open, errors, profile };
}
const clip = (page) => page.evaluate(() => navigator.clipboard.readText());
/** Attend que la réunion d'indice i soit entièrement transcrite (état lu dans le stockage). */
async function done(b, i) {
  for (let k = 0; k < 240; k++) {
    const { liteMeetings = [] } = await b.sw.evaluate(() => chrome.storage.local.get('liteMeetings'));
    if (liteMeetings[i]?.status === 'done') return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('transcription non terminée');
}
const segs = (page, sel = '#rec-transcript') => page.$$eval(`${sel} p:not(.pending)`, (l) => l.length);

(async () => {
  // 1. Direct
  let b = await launch({ FAKE_VOICES: 'ab' });
  let page = await b.open();
  console.log('0. version:', await page.textContent('#version'), '| commande:', (await page.textContent('#install')).includes(ID), '| permissions:', (await b.sw.evaluate(() => chrome.runtime.getManifest().permissions)).join());
  const empty = await b.sw.evaluate(() => copyLatest());
  console.log('   menu « copier » sans réunion: copié', empty.copied, '| pastille', JSON.stringify(await b.sw.evaluate(() => chrome.action.getBadgeText({}))));
  await page.click('#settings > summary'); await page.click('#test'); await page.waitForFunction(() => /✓|✗/.test(document.getElementById('test-result').textContent));
  console.log('   test moteur:', await page.textContent('#test-result'));
  await page.$eval('#people', (t, v) => { t.value = v; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); }, 'Camille\nPaul'); // zone cachée derrière les pastilles
  await page.fill('#rec-title', 'Daily mobile'); await page.click('#rec-start'); await page.waitForSelector('#rec-live:not([hidden])');
  await page.click('#rec-speakers button:has-text("Camille")');
  const badge = () => b.sw.evaluate(async () => `${await chrome.action.getBadgeText({})}|${await chrome.action.getTitle({})}`);
  const rec1 = await badge(); await page.click('#rec-pause'); const paused = await badge(); await page.click('#rec-pause');
  console.log('   pastille: en cours →', rec1, '| pause →', paused, '| reprise →', await badge());
  await page.waitForFunction(() => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= 2, null, { timeout: 90000 });
  await page.click('#live-copy-new'); const part1 = await clip(page);
  console.log('1. direct: segments', await segs(page), '| copie « suite » :', JSON.stringify(part1.slice(0, 70)));
  await page.waitForFunction(() => /\(\d+\)/.test(document.getElementById('live-copy-new').textContent), null, { timeout: 90000 });
  await page.click('#live-copy-new'); const part2 = await clip(page);
  console.log('   2e copie sans redite:', !part2.includes('Parole 1.') && /Parole/.test(part2));
  await page.click('#rec-stop'); await page.waitForSelector('#view:not([hidden])');
  await page.click('#view-copy'); const full = await clip(page);
  console.log('   pastille après arrêt:', JSON.stringify((await badge()).split('|')[0]));
  console.log('   fin: titre', await page.textContent('#view-title'), '\n   copie complète:\n     ' + full.split('\n').slice(0, 4).join('\n     '));
  let st = await b.sw.evaluate(() => chrome.storage.local.get(null));
  console.log('   stockage: clés', Object.keys(st).sort().join(), '| statut', st.liteMeetings[0].status, '| voix apprise:', Object.keys(st.voices || {}).join(), '| reconnu à la voix:', st.liteMeetings[0].segments.some((s) => s.auto));
  // clic droit sur l'icône → « Copier la dernière transcription »
  await page.evaluate(() => navigator.clipboard.writeText('rien'));
  const menu = await b.sw.evaluate(async () => { const r = await copyLatest(); return { ...r, badge: await chrome.action.getBadgeText({}), title: await chrome.action.getTitle({}) }; });
  console.log('   menu « copier »: copié', menu.copied, '| même texte que le bouton:', (await clip(page)) === full, '| pastille', menu.badge, '|', menu.title);
  page.once('dialog', (d) => d.accept('Daily mobile du lundi'));
  await page.click('#view-rename'); await page.waitForTimeout(300);
  console.log('   renommer: titre', await page.textContent('#view-title'), '| liste', (await page.textContent('#meetings .meeting .t')).split(' — ')[0], '| stocké', (await b.sw.evaluate(() => chrome.storage.local.get('liteMeetings'))).liteMeetings[0].title, '| texte copié:', (await (async () => { await page.click('#view-copy'); return clip(page); })()).split('\n')[0]);
  await page.uncheck('#opt-times'); await page.click('#view-copy'); console.log('   sans heures:', !/\[\d\d:\d\d\]/.test(await clip(page)));
  // correction d'un prénom → voix apprise
  await page.selectOption('#view-transcript p:nth-child(2) select', 'Paul'); await page.waitForTimeout(500);
  st = await b.sw.evaluate(() => chrome.storage.local.get(['voices', 'liteMeetings']));
  const colors = await page.$$eval('#view-transcript p.spk', (l) => l.map((p) => `${p.querySelector('select').value}=${getComputedStyle(p).borderLeftColor}`));
  console.log('   couleurs par personne:', [...new Set(colors)].join(' ; '), '| distinctes:', new Set(colors.map((c) => c.split('=')[1])).size === new Set(colors.map((c) => c.split('=')[0])).size);
  await page.screenshot({ path: require('../lib').shot('lite-couleurs.png'), fullPage: true });
  console.log('   correction → Paul appris:', !!st.voices.Paul, '| segment:', st.liteMeetings[0].segments[1].speaker);
  // renommer une voix (faute de frappe) : voix, participants et transcriptions suivent
  page.once('dialog', (d) => d.accept('Pauline'));
  await page.click('#voices p:has-text("Paul") button:has-text("Renommer")'); await page.waitForTimeout(400);
  st = await b.sw.evaluate(() => chrome.storage.local.get(['voices', 'liteMeetings', 'liteSettings']));
  console.log('   renommer Paul → Pauline: voix', Object.keys(st.voices).sort().join(), '| participants', JSON.stringify(st.liteSettings.people), '| segment:', st.liteMeetings[0].segments[1].speaker, '| affiché:', await page.$eval('#view-transcript p:nth-child(2) select', (x) => x.value));
  // fusion avec une voix existante
  await b.sw.evaluate(async () => { const { voices } = await chrome.storage.local.get('voices'); voices.Camille = { ...voices.Pauline, n: 2 }; await chrome.storage.local.set({ voices }); });
  const answers = ['Camille', undefined]; const onDialog = (d) => d.accept(answers.shift()); page.on('dialog', onDialog);
  await page.click('#voices p:has-text("Pauline") button:has-text("Renommer")'); await page.waitForTimeout(400); page.off('dialog', onDialog);
  st = await b.sw.evaluate(() => chrome.storage.local.get(['voices', 'liteSettings', 'liteMeetings']));
  console.log('   fusion Pauline → Camille: voix', Object.keys(st.voices).join(), '| échantillons', st.voices.Camille.n, '| participants', JSON.stringify(st.liteSettings.people));
  await page.$eval('#people', (t, v) => { t.value = v; t.dispatchEvent(new Event('input')); t.dispatchEvent(new Event('change')); }, 'Camille\nPaul'); // zone cachée derrière les pastilles

  // 2. Différé : rien n'est transcrit pendant, tout à la fin — avec Canary en français choisi avant d'enregistrer
  console.log('   combinaisons proposées:', (await page.$$eval('#rec-combo option', (o) => o.map((x) => x.textContent))).join(' / '), '| modèle de la 1re réunion:', st.liteMeetings[0].model);
  await page.selectOption('#rec-combo', { index: 1 });
  await page.check('#opt-deferred'); await page.click('#view-close'); await page.click('#rec-start'); await page.waitForSelector('#rec-live:not([hidden])');
  await page.waitForFunction(() => /[2-9] prise/.test(document.getElementById('rec-transcript').textContent), null, { timeout: 90000 });
  // fenêtre flottante « qui parle » (Picture-in-Picture), pilotée au clavier
  const [pipPage] = await Promise.all([b.ctx.waitForEvent('page'), page.click('#rec-float')]);
  await pipPage.waitForSelector('#pip-speakers button');
  const pipNames = await pipPage.$$eval('#pip-speakers button', (l) => l.map((x) => x.textContent));
  await pipPage.keyboard.press('2'); await page.waitForTimeout(200);
  const onMain = await page.$eval('#rec-speakers button.on', (x) => x.textContent).catch(() => '');
  await pipPage.click('#pip-pause'); await page.waitForTimeout(200);
  const pausedMain = await page.textContent('#rec-pause');
  await pipPage.click('#pip-pause'); await pipPage.keyboard.press('0'); await page.waitForTimeout(200);
  console.log('   fenêtre flottante: boutons', pipNames.join(), '| touche 2 →', onMain, '| pause depuis la fenêtre →', pausedMain, '| touche 0 → personne:', !(await page.$('#rec-speakers button.on')), '| horloge', await pipPage.textContent('#pip-clock'));
  await pipPage.click('#pip-speakers .add-person');
  await pipPage.fill('#pip-speakers .add-person-input', 'Sarah'); await pipPage.press('#pip-speakers .add-person-input', 'Enter'); await page.waitForTimeout(400);
  console.log('   ajout en cours de réunion: boutons', (await page.$$eval('#rec-speakers button:not(.add-person)', (l) => l.map((x) => x.textContent))).join(), '| parle:', await page.$eval('#rec-speakers button.on', (x) => x.textContent), '| participants', JSON.stringify(await page.inputValue('#people')), '| dans la fenêtre:', await pipPage.$$eval('#pip-speakers button:not(.add-person)', (l) => l.length));
  await pipPage.screenshot({ path: require('../lib').shot('lite-flottante.png') });
  console.log('2. différé: pendant →', (await page.textContent('#rec-transcript')).trim().slice(0, 60), '| segments:', await segs(page));
  await page.click('#rec-stop'); await done(b, 0);
  console.log('   fenêtre flottante fermée à l\'arrêt:', pipPage.isClosed());
  st = await b.sw.evaluate(() => chrome.storage.local.get('liteMeetings'));
  console.log('   affiché après transcription:', await segs(page, '#view-transcript'), '| message:', JSON.stringify(await page.textContent('#view-status')));
  console.log('   à la fin: statut', st.liteMeetings[0].status, '| segments', st.liteMeetings[0].segments.length, '| réunions:', st.liteMeetings.length, '| modèle choisi avant:', st.liteMeetings[0].model, st.liteMeetings[0].segments.every((x) => x.text.startsWith('(fr)')));
  await page.selectOption('#rec-combo', { index: 0 });

  // 3. Fermeture de l'onglet en plein enregistrement différé : le son attend, « Transcrire » le reprend
  await page.click('#view-close'); await page.click('#rec-start'); await page.waitForSelector('#rec-live:not([hidden])');
  await page.waitForFunction(() => /[2-9] prise/.test(document.getElementById('rec-transcript').textContent), null, { timeout: 90000 });
  const during = await b.sw.evaluate(() => chrome.action.getBadgeText({}));
  await page.close({ runBeforeUnload: false });
  await new Promise((r) => setTimeout(r, 900)); console.log('   pastille: pendant', during, '| après fermeture de l\'onglet:', JSON.stringify(await b.sw.evaluate(() => chrome.action.getBadgeText({}))));
  page = await b.open();
  console.log('3. après fermeture: badge', await page.textContent('.meeting .badge'));
  await page.click('.meeting'); await page.click('#view-transcribe');
  await done(b, 0); await page.waitForTimeout(300);
  console.log('   repris: segments', await segs(page, '#view-transcript'), '| son restant:', await page.evaluate(() => new Promise((res) => { const o = indexedDB.open('mia-lite-audio'); o.onsuccess = () => { const r = o.result.transaction('chunks').objectStore('chunks').getAll(); r.onsuccess = () => res(r.result.filter((c) => !c.done).length); }; })));
  // retranscription : avec une autre combinaison modèle / langue, à partir du son gardé
  const retrVisible = await page.isVisible('#view-retranscribe');
  const choices = await page.$$eval('#view-combo option', (o) => o.map((x) => x.textContent));
  await page.selectOption('#view-combo', { label: choices.find((c) => c.startsWith('Français imposé')) });
  page.once('dialog', (d) => d.accept()); await page.click('#view-retranscribe');
  await page.waitForFunction(() => /\(fr\)/.test(document.getElementById('view-transcript').textContent), null, { timeout: 60000 }); await done(b, 0);
  st = await b.sw.evaluate(() => chrome.storage.local.get('liteMeetings'));
  console.log('   retranscrire: bouton visible', retrVisible, '| choix:', choices.length, '| segments', st.liteMeetings[0].segments.length, '| tous en fr:', st.liteMeetings[0].segments.every((x) => x.text.startsWith('(fr)')), '| modèle', st.liteMeetings[0].model, '| statut', st.liteMeetings[0].status, '|', await page.textContent('#view-status'));
  // suppression
  page.on('dialog', (d) => d.accept()); await page.click('#view-delete'); await page.waitForTimeout(400);
  console.log('   suppression: réunions', (await b.sw.evaluate(() => chrome.storage.local.get('liteMeetings'))).liteMeetings.length, '| erreurs:', b.errors.length ? b.errors : 'aucune');
  await b.ctx.close();

  // 4. Moteur en panne pendant le direct : l'enregistrement continue, le son est gardé
  b = await launch({ FAKE_FAIL: '1' }); page = await b.open();
  await page.click('#rec-start'); await page.waitForSelector('#rec-live:not([hidden])');
  await page.waitForFunction(() => /[2-9] prise/.test(document.getElementById('rec-transcript').textContent), null, { timeout: 90000 });
  console.log('4. moteur en panne:', (await page.textContent('#rec-status')).slice(0, 90));
  await page.click('#rec-stop'); await page.waitForSelector('#view:not([hidden])');
  st = await b.sw.evaluate(() => chrome.storage.local.get('liteMeetings'));
  console.log('   à la fin: statut', st.liteMeetings[0].status, '| bouton Transcrire visible:', await page.isVisible('#view-transcribe'), '| message:', (await page.textContent('#view-status')).slice(0, 60), '| erreurs:', b.errors.length ? b.errors : 'aucune');
  await b.ctx.close();

  // 5. Données de Mia (version complète) intactes dans le même profil
  b = await launch(); await b.sw.evaluate(() => chrome.storage.local.set({ settings: { userName: 'X' }, meetings: [{ id: 'm1' }], sprints: [{ id: 's1' }] })); page = await b.open(); await page.waitForTimeout(500);
  st = await b.sw.evaluate(() => chrome.storage.local.get(['settings', 'meetings', 'sprints']));
  console.log('5. données de Mia intactes:', JSON.stringify(st) === JSON.stringify({ meetings: [{ id: 'm1' }], settings: { userName: 'X' }, sprints: [{ id: 's1' }] }) || JSON.stringify(st));
  // ancien réglage unique (1.2) → combinaisons ; ajout depuis le catalogue
  await b.sw.evaluate(() => chrome.storage.local.set({ liteSettings: { model: 'whisper-base', language: 'de', times: false } }));
  const mig = await b.open();
  const ls = (await b.sw.evaluate(() => chrome.storage.local.get('liteSettings'))).liteSettings;
  console.log('6. migration: combinaisons', ls.combos.map((c) => `${c.name}=${c.model}/${c.language}`).join(', '), '| choisie:', ls.combos.find((c) => c.id === ls.comboId).name, '| réglage gardé:', ls.times === false, '| sélection:', await mig.$eval('#rec-combo', (x) => x.selectedOptions[0].textContent));
  await mig.click('#settings > summary');
  await mig.click('#catalogue .model:has-text("Parakeet TDT v2") button');
  console.log('   catalogue: modèles décrits', await mig.$$eval('#catalogue .model', (l) => l.length), '| ajout Parakeet v2:', (await b.sw.evaluate(() => chrome.storage.local.get('liteSettings'))).liteSettings.combos.some((c) => c.model === 'nemo-parakeet-tdt-0.6b-v2'), '| bouton:', await mig.textContent('#catalogue .model:has-text("Parakeet TDT v2") button'));
  await mig.fill('#combo-name', 'Allemand'); await mig.fill('#combo-model', 'nemo-canary-1b-v2'); await mig.fill('#combo-language', 'de'); await mig.click('#combo-add');
  console.log('   ajout manuel:', await mig.$$eval('#combos .combo', (l) => l.map((x) => x.querySelector('strong').textContent).join(', ')));
  await mig.screenshot({ path: require('../lib').shot('lite-modeles.png'), fullPage: true });
  await mig.close();
  // icône : ouvre l'enregistreur, sans doublon
  const n = b.ctx.pages().length; await b.sw.evaluate(() => chrome.action.onClicked.dispatch({})); await page.waitForTimeout(600);
  console.log('   clic sur l\'icône → pas de second onglet:', b.ctx.pages().length === n);
  await b.ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
