// Mise à jour de Mia depuis son dépôt, de bout en bout : un build poussé ailleurs est détecté, annoncé (badge, menu, panneau, page), puis
// un clic avance la copie, recharge vraiment Mia et présente ce qu'il y a à tester. Mia tourne depuis un clone d'un dépôt local.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { EXT, ID, tmp, shot, verify, waitFor } = require('../lib');

(async () => {
  const root = tmp('selfupdate');
  const [remote, work, copy] = ['origin.git', 'work', 'mia'].map((n) => path.join(root, n));
  const sh = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@exemple.test', ...a], { cwd, stdio: 'pipe' });
  sh(root, 'init', '-q', '--bare', '-b', 'master', remote); sh(root, 'clone', '-q', remote, work);
  const skip = new Set(['.git', 'tests', 'docs', 'release', 'dist', 'node_modules', '.venv']);
  fs.cpSync(EXT, work, { recursive: true, filter: (s) => !skip.has(path.basename(s)) || path.dirname(s) === root });
  const push = (m) => { sh(work, 'add', '-A'); sh(work, 'commit', '-qm', m); sh(work, 'push', '-q', 'origin', 'HEAD:master'); };
  push('Départ'); sh(root, 'clone', '-q', remote, copy);
  const profile = path.join(root, 'profil'); const hosts = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(hosts, { recursive: true });
  const launcher = path.join(root, 'l.sh'); fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${root}"\nexec "${process.execPath}" "${copy}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(hosts, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 't', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = []; const base = `chrome-extension://${ID}/`;
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(url); return p; };
  const ext = await open('chrome://extensions'); await ext.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));

  const o = await open(`${base}options/options.html`);
  await o.click('button[data-tab="perso"]');
  verify('réglages : active d’office', await o.isChecked('#self-update'));
  await o.click('#self-update-now'); await o.waitForFunction(() => /^À jour/.test(document.getElementById('self-update-status').textContent));
  verify('   « Vérifier maintenant » : à jour', true);

  // Un build poussé depuis ailleurs.
  const running = JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8')).version; const next = running.replace(/(\d+)$/, (n) => +n + 1);
  const edit = (f, fn) => fs.writeFileSync(path.join(work, f), fn(fs.readFileSync(path.join(work, f), 'utf8')));
  edit('manifest.json', (t) => t.replace(`"version": "${running}"`, `"version": "${next}"`));
  edit('CHANGELOG.md', (t) => t.replace(/^## /m, '## Prochaine version\n- **Fonction du soir** : codée hier, à tester ce matin.\n\n## '));
  push('Ajoute la fonction du soir');
  const chat = await open(`${base}sidepanel/sidepanel.html`); await chat.setViewportSize({ width: 380, height: 700 });
  await chat.waitForSelector('#model', { state: 'attached' });
  verify('panneau : pas de repère sans mise à jour', await chat.isHidden('#app-update'));
  await o.click('#self-update-now');
  await chat.waitForSelector('#app-update:not([hidden])');
  await waitFor(sw, async () => (await chrome.action.getBadgeText({})) === 'MAJ');
  verify('détectée : repère dans le panneau, badge', true, '| annoncée', (await sw.evaluate(() => chrome.notifications.getAll()))['self-update'] === true, '| fichiers intacts', JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8')).version === running);
  for (const width of [380, 470]) { await chat.setViewportSize({ width, height: 700 }); verify(`   ${width} px : rien ne déborde`, await chat.evaluate(() => { const t = document.querySelector('.topbar'); return t.scrollWidth <= t.clientWidth && document.documentElement.scrollWidth <= innerWidth; })); await chat.screenshot({ path: shot(`self-update-panel-${width}.png`) }); }

  const [news] = await Promise.all([ctx.waitForEvent('page'), chat.click('#app-update')]);
  await news.waitForSelector('#update .go');
  verify('page : ce qu’elle apporte, et rien d’autre', (await news.locator('#update .notes li').count()) === 1 && /Fonction du soir/.test(await news.textContent('#update .notes')));
  await news.setViewportSize({ width: 900, height: 700 }); await news.screenshot({ path: shot('self-update-ready.png') });

  // Un clic : la copie avance, Mia se recharge, et la page présente ce qu'il y a à tester.
  await news.click('#update .go').catch(() => {});
  const ready = async () => { for (let i = 0; i < 150; i++) { for (const p of ctx.pages()) if (p.url().includes('changelog.html') && /À tester/.test(await p.textContent('#update').catch(() => ''))) return p; await new Promise((r) => setTimeout(r, 200)); } return null; };
  const after = await ready();
  verify('après le clic : copie à jour', JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8')).version === next, '| page « À tester » ouverte', !!after);
  if (after) {
    verify('   nouvelle version chargée', (await after.evaluate(() => chrome.runtime.getManifest().version)) === next, '| la nouveauté y est', /Fonction du soir/.test(await after.textContent('#update')));
    await after.setViewportSize({ width: 420, height: 760 }); await after.screenshot({ path: shot('self-update-done-420.png') });
    verify('   420 px : rien ne déborde', await after.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    verify('   une seule page de nouveautés', ctx.pages().filter((p) => p.url().includes('changelog.html')).length === 1);
  }
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); fs.rmSync(root, { recursive: true, force: true });
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
