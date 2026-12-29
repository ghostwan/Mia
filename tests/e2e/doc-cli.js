// Document Mia avec la CLI Copilot : outil par MCP, document renvoyé seulement s'il a changé, un seul « Annuler » par réponse,
// second panneau à jour.
const { chromium } = require('playwright');
const { EXT, ID, FIX, tmp, verify, same } = require('../lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const profile = tmp('acp-doc');
  const launcher = path.join(tmp('launcher-doc'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('home-doc')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${path.join(FIX, 'fake-copilot.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({
    settings: { provider: 'copilot-cli', experimental: { docs: true } },
    conversations: [{ id: 'd', mode: 'global', title: 'Notes', updatedAt: 1, messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: '## Notes\nDébut.', api: '## Notes\nDébut.' }] }],
  }));
  const errors = [];
  const open = async () => {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await p.waitForSelector('#model option', { state: 'attached' });
    await p.click('#btn-history'); await p.locator('#history-list .conv').first().click();
    return p;
  };
  const p = await open(); const other = await open();
  const saved = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations[0].messages);
  const until = async (fn) => { for (let i = 0; i < 200; i++) { if (await fn()) return true; await p.waitForTimeout(40); } return false; };
  const ask = async (t, n) => {
    await p.fill('#input', t); await p.press('#input', 'Enter');
    await until(async () => (await saved()).filter((m) => m.role === 'assistant').length === n);
    await p.waitForFunction(() => !document.querySelector('.msg.live'));
    return (await saved()).at(-1).text;
  };

  await p.locator('.to-doc').click();
  verify('document ouvert aussi dans l’autre panneau', await other.waitForSelector('.doc-page').then(() => true, () => false));
  const first = await ask('DOC_MODIF', 2);
  verify('document reçu en entier, deux changements faits', /Document: entier.*Fait Fait/.test(first), first);
  same('texte', (await saved())[1].text, '## Notes\nDébut.\n\nPassage A\n\nPassage B');
  same('une seule version pour la réponse', (await saved())[1].doc.versions.map((v) => v.text), ['## Notes\nDébut.']);
  verify('les deux passages surlignés', (await p.locator('.doc-new').count()) === 2);
  verify('autre panneau à jour', await until(async () => /Passage B/.test(await other.locator('.doc-page').textContent())));
  verify('inchangé : simple rappel', /Document: rappel/.test(await ask('Autre question', 3)));
  await p.locator('.doc-page p', { hasText: 'Début' }).click(); await p.keyboard.press('End'); await p.keyboard.type(' Bis.'); await p.keyboard.press('Enter');
  verify('corrigé par l’utilisateur : renvoyé en entier', /Document: entier/.test(await ask('Encore', 4)));
  await ask('DOC_MODIF', 5);
  verify('changement refait', /Passage B\n\nPassage A\n\nPassage B$/.test((await saved())[1].text));
  await p.click('.doc-undo');
  verify('« Annuler » défait les deux', await until(async () => /Bis\.\n\nPassage A\n\nPassage B$/.test((await saved())[1].text)), (await saved())[1].text);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
