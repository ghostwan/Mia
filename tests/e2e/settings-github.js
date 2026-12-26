// Réglages : dépôt GitHub privé (champs, cases désactivées par défaut, synchronisation à la demande)
// et case « Tout autoriser » des connecteurs MCP (plus de liste blanche).
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, waitFor } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('settings-github'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const calls = [];
  await ctx.route('https://api.github.com/**', (route) => { calls.push(route.request().headers().authorization); route.fulfill({ status: 404, json: { message: 'Not Found' } }); });
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const o = await ctx.newPage(); const errors = [];
  o.on('pageerror', (e) => errors.push(e.message));
  await o.goto(`chrome-extension://${ID}/options/options.html`);
  await o.addStyleTag({ content: '.tabpane{display:block!important}' });
  // Un seul service à la fois : profil neuf → « Aucune », et le formulaire GitHub n'apparaît qu'une fois choisi.
  await o.waitForFunction(() => document.querySelector('input[name=sync-provider]:checked'));
  check('service par défaut : aucun :', await o.isChecked('input[name=sync-provider][value=none]') && await o.isHidden('#sync-github-box'));
  await o.check('input[name=sync-provider][value=github]');
  await o.waitForSelector('#sync-github-box', { state: 'visible' });
  check('plus de Google Drive ni de Dropbox :', await o.$('#sync-google-box') === null && await o.$('input[name=sync-provider][value=google]') === null && await o.$('input[name=sync-provider][value=dropbox]') === null);
  await o.waitForFunction(() => /Non configurée/.test(document.getElementById('gh-sync-status').textContent));
  check('options désactivées par défaut :', !(await o.isChecked('#gh-voices')) && !(await o.isChecked('#gh-secrets')) && !(await o.isChecked('#gh-full')) && !(await o.isChecked('#gh-private')));
  check('transcriptions des réunions : cochée par défaut ; fin de transcription : « Me demander » :', await o.isChecked('#gh-transcripts') && (await o.evaluate(() => document.getElementById('publish-after').value)) === 'ask');
  check('chats : 60 jours par défaut, taille masquée sans synchro :', (await o.inputValue('#gh-chat-days')) === '60' && await o.isHidden('#gh-size'));
  await o.fill('#gh-chat-days', '90'); await o.locator('#gh-chat-days').blur();
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.sync.github.chatDays === 90);
  await o.fill('#gh-chat-days', '-5'); await o.locator('#gh-chat-days').blur();
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.sync.github.chatDays === 0);
  check('délai réglable, borné à 0 :', (await o.inputValue('#gh-chat-days')) === '0');
  await o.fill('#gh-chat-days', '60'); await o.locator('#gh-chat-days').blur();
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.sync.github.chatDays === 60);
  await o.uncheck('#gh-transcripts');
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.sync.github.transcripts === false);
  await o.check('#gh-transcripts');
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.sync.github.transcripts === true);
  check('bouton inactif sans dépôt :', await o.isDisabled('#gh-sync-now'));
  await o.fill('#gh-repo', 'https://github.com/me/mia-data.git'); await o.locator('#gh-repo').blur();
  await o.fill('#gh-token', 'github_pat_x'); await o.locator('#gh-token').blur();
  await o.check('#gh-voices');
  await o.waitForFunction(() => !document.getElementById('gh-sync-now').disabled);
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.sync.github.voices === true);
  const gh = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.sync.github;
  check('lien vers le dépôt masqué sans dépôt puis affiché :', await o.waitForFunction(() => document.querySelector('#gh-repo-open a').href === 'https://github.com/me/mia-data' && !document.getElementById('gh-repo-open').hidden).then(() => true, () => false));
  check(`réglages enregistrés (dépôt nettoyé : ${gh.repo}) :`, gh.repo === 'me/mia-data' && gh.token === 'github_pat_x' && gh.voices === true && gh.secrets === false);
  await o.click('#gh-sync-now');
  await o.waitForFunction(() => /^✗/.test(document.getElementById('gh-sync-status').textContent));
  check('erreur affichée (dépôt introuvable) :', /introuvable/.test(await o.textContent('#gh-sync-status')) && calls[0] === 'Bearer github_pat_x');
  await o.screenshot({ path: shot('settings-github.png'), fullPage: false });

  await o.check('input[name=provider][value=copilot-cli]');
  check('Work IQ : désactivation décochée par défaut :', !(await o.isChecked('#cli-workiq-off')));
  // La case vit dans la carte « Outlook et Teams » (Fonctions & services), visible une fois la fonction activée.
  await o.evaluate(() => { location.hash = '#services'; }); await o.check('#svc-m365'); await o.waitForSelector('#cli-workiq-off', { state: 'visible' });
  await o.check('#cli-workiq-off');
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.copilotCli?.workiqOff === true);
  check('Work IQ désactivé : réglage enregistré :', true);
  await o.uncheck('#cli-workiq-off');
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.copilotCli?.workiqOff === false);
  check('plus de liste blanche des connecteurs :', !(await o.$('#cli-connectors')));
  check('tout autoriser décoché par défaut :', !(await o.isChecked('#cli-allow-all')));
  await o.check('#cli-allow-all');
  await waitFor(o, async () => (await chrome.storage.local.get('settings')).settings.copilotCli?.allowAll === true);
  await o.reload(); await o.addStyleTag({ content: '.tabpane{display:block!important}' }); await o.waitForFunction(() => document.getElementById('cli-allow-all').checked);
  check('tout autoriser conservé après rechargement :', await o.isChecked('#cli-allow-all'));
  check(`aucune erreur de page (${errors.join(' | ')}) :`, !errors.length);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
