// Ancien « dépôt de skills partagé avec Copilot » (retiré) : migration vers les catalogues. Le dossier réglé devient
// un catalogue (adresse « origin » du clone), ses skills des skills perso suivis ; un skill perso du même identifiant
// est gardé ; en attendant, les skills de l'ancien cache restent proposés. Plus aucun réglage ni outil du dépôt.
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const fails = [];
const check = (label, ok) => { console.log(`${label}:`, !!ok); if (!ok) fails.push(label); };
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

(async () => {
  const root = tmp('skills-repo');
  const home = path.join(root, 'home'); fs.mkdirSync(home);
  const remote = path.join(root, 'remote.git');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  const repo = path.join(root, 'clone');
  sh(root, 'clone', '-q', remote, repo);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@exemple.test']]) sh(repo, 'config', k, v);
  const put = (id, body) => { fs.mkdirSync(path.join(repo, '.github/skills', id), { recursive: true }); fs.writeFileSync(path.join(repo, '.github/skills', id, 'SKILL.md'), body); };
  put('compte-rendu', '---\nname: Compte rendu\ndescription: Rédige le CR d’une réunion\n---\n\nCONSIGNES_DU_DEPOT\n');
  put('standup', '---\nname: Standup\ndescription: Version du dépôt\n---\n\nSTANDUP_DU_DEPOT\n');
  sh(repo, 'add', '-A'); sh(repo, 'commit', '-qm', 'init'); sh(repo, 'push', '-q', 'origin', 'HEAD:main');

  const profile = tmp('skills-repo-profile');
  const launcher = path.join(tmp('skills-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  // Données à l'ancien format : dossier du dépôt réglé, cache des skills lus, un skill perso du même identifiant.
  await sw.evaluate(({ dir }) => chrome.storage.local.set({
    settings: { skillsRepo: { dir }, features: { todo: true } },
    repoSkills: { dir, at: Date.now(), skills: [{ id: 'compte-rendu', name: 'Compte rendu', description: 'Rédige le CR', prompt: 'CONSIGNES_DU_DEPOT', path: '.github/skills/compte-rendu/SKILL.md' }] },
    customSkills: [{ id: 'standup', name: 'Standup', description: 'Mon point du matin', prompt: 'MON_STANDUP' }],
  }), { dir: repo });
  const errors = [];
  const store = (key) => sw.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k]), key);

  // Avant la migration : les skills de l'ancien cache restent proposés.
  const probe = await ctx.newPage(); probe.on('pageerror', (e) => errors.push(e.message));
  await probe.goto(`chrome-extension://${ID}/viewer/pages.html`);
  const before = await probe.evaluate(async () => (await (await import('/lib/skills.js')).getAllSkills()).map((s) => s.id));
  check('avant la migration : skill de l’ancien dépôt toujours proposé', before.includes('compte-rendu'));
  await probe.close();

  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${ID}/options/options.html#memory`);
  await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('catalog-result').textContent), null, { timeout: 60000 });
  console.log('  ', await opt.textContent('#catalog-result'));
  const settings = await store('settings');
  const cats = settings.share?.catalogs || [];
  check('dépôt devenu un catalogue (adresse du clone)', cats.length === 1 && cats[0].url === remote);
  const skills = await store('customSkills');
  const cr = skills.find((s) => s.id === 'compte-rendu');
  check('skill du dépôt installé, suivi par le catalogue', cr?.prompt === 'CONSIGNES_DU_DEPOT' && cr.source?.catalog === cats[0]?.id);
  check('skill perso du même identifiant gardé', skills.filter((s) => s.id === 'standup').length === 1 && skills.find((s) => s.id === 'standup').prompt === 'MON_STANDUP');
  check('ancien réglage et ancien cache retirés', !settings.skillsRepo?.dir && !(await store('repoSkills')));
  check('plus de réglage « Dépôt de skills »', !(await opt.$('#skills-repo-dir')) && !(await opt.$('#repo-skills')));
  await opt.waitForSelector('#skills li:has-text("/compte-rendu")');
  check('skill listé dans les skills perso', true);

  // Rechargement : rien n'est refait (pas de second catalogue).
  await opt.reload();
  await opt.waitForSelector('#skills li:has-text("/compte-rendu")');
  await opt.waitForTimeout(500);
  check('migration jouée une seule fois', (await store('settings')).share.catalogs.length === 1);

  const kit = await opt.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    return (await getToolkit({ ...(await getSettings()), skillsRepo: { dir: '/tmp/x' } })).names.filter((n) => n.startsWith('repo_skill'));
  });
  check('plus d’outil repo_skill_* dans le chat', !kit.length);

  check('aucune erreur de page', !errors.length);
  if (errors.length) console.log('ERRORS:', errors);
  await ctx.close();
  if (fails.length) { console.error('ECHEC', fails); process.exit(1); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
