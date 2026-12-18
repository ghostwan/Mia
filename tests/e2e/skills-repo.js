// Dépôt de skills partagé : réglages (dossier, git pull), skills (icône livre) dans le menu « / », envoi d'un skill
// de Mia vers le dépôt (commit + push après confirmation), outils du chat (lecture, écriture validée).
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
(async () => {
  const root = tmp('skills-repo');
  const remote = path.join(root, 'remote.git');
  sh(root, 'init', '-q', '--bare', remote);
  const repo = path.join(root, 'clone');
  sh(root, 'clone', '-q', remote, repo);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@exemple.test']]) sh(repo, 'config', k, v);
  fs.mkdirSync(path.join(repo, '.github/skills/compte-rendu'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.github/skills/compte-rendu/SKILL.md'), '---\nname: Compte rendu\ndescription: Rédige le CR d’une réunion\n---\n\nCONSIGNES_DU_DEPOT\n');
  sh(repo, 'add', '-A'); sh(repo, 'commit', '-qm', 'init'); sh(repo, 'push', '-q', 'origin', 'HEAD');

  const profile = tmp('skills-repo-profile');
  const launcher = path.join(tmp('skills-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ customSkills: [{ id: 'standup', name: 'Standup', description: 'Mon point du matin', prompt: 'Prépare mon standup.' }] }));
  const errors = [];

  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  opt.on('dialog', (d) => d.accept());
  await opt.goto(`chrome-extension://${ID}/options/options.html`);
  await opt.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {});
  await opt.fill('#skills-repo-dir', repo); await opt.press('#skills-repo-dir', 'Tab');
  await opt.waitForTimeout(400);
  await opt.click('#skills-repo-pull');
  await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('skills-repo-result').textContent));
  console.log('git pull:', await opt.textContent('#skills-repo-result'));
  console.log('   skills du dépôt listés:', (await opt.$$eval('#repo-skills li', (e) => e.map((x) => x.textContent))).some((t) => t.includes('/compte-rendu')));

  // Un skill créé dans Mia part dans le dépôt (commit + push).
  await opt.click('#skills li:has-text("/standup") button:has-text("→ Dépôt")');
  await opt.waitForFunction(() => /Skill créé|✗/.test(document.getElementById('skills-repo-result').textContent));
  console.log('→ Dépôt:', await opt.textContent('#skills-repo-result'));
  console.log('   commit poussé sur le distant:', sh(remote, 'log', '-1', '--format=%s') === 'Ajout du skill standup (depuis Mia)',
    '| fichier', fs.existsSync(path.join(repo, '.github/skills/standup/SKILL.md')));

  // Modifier un skill du dépôt depuis les réglages : SKILL.md réécrit, commit + push après confirmation.
  await opt.click('#repo-skills li:has-text("/compte-rendu") button:has-text("Modifier")');
  console.log('modifier un skill du dépôt : formulaire rempli', (await opt.inputValue('#skill-prompt')).includes('CONSIGNES_DU_DEPOT'),
    '| bouton', await opt.textContent('#skill-add'));
  await opt.fill('#skill-prompt', `${await opt.inputValue('#skill-prompt')}\nNOUVELLE_CONSIGNE`);
  await opt.click('#skill-add');
  await opt.waitForFunction(() => /mis à jour|✗/.test(document.getElementById('skills-repo-result').textContent));
  console.log('   réécrit et poussé:', await opt.textContent('#skills-repo-result'));
  const md = fs.readFileSync(path.join(repo, sh(repo, 'ls-files', '*compte-rendu/SKILL.md')), 'utf8');
  console.log('   SKILL.md mis à jour', md.includes('NOUVELLE_CONSIGNE') && md.includes('CONSIGNES_DU_DEPOT'), '| distant à jour', sh(repo, 'rev-parse', 'HEAD') === sh(remote, 'rev-parse', 'HEAD'));

  // Panneau : le skill du dépôt est proposé et s'applique.
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.fill('#input', '/compte');
  await panel.waitForSelector('#popup .item');
  // Skill du dépôt : icône « livre » (même tracé que dans sidepanel/icons.js).
  console.log('menu « / »:', await panel.$$eval('#popup .item', (e) => e.some((x) => x.textContent.includes('/compte-rendu') && /M4\.5 5\.5A2 2 0 0 1 6\.5 3\.5h13v14/.test(x.querySelector('.ico svg')?.innerHTML || ''))));
  const kit = await panel.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const s = await getSettings(); const k = await getToolkit(s);
    const d = await getToolkit({ ...s, features: {} });
    return { names: k.names.filter((n) => n.startsWith('repo_skill')), confirm: !!k.confirmation('repo_skill_save'), dia: d.names.includes('repo_skill_save'), list: await k.run('repo_skill_get', {}), one: await k.run('repo_skill_get', { id: 'compte-rendu' }) };
  });
  console.log('outils du chat:', kit.names.join(','), '| écriture soumise à validation', kit.confirm, '| aussi sans module', kit.dia);
  console.log('   lecture:', kit.list.includes('standup') && kit.one.includes('CONSIGNES_DU_DEPOT'));
  console.log('ERRORS:', errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
