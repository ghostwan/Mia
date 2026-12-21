// Renommer la commande d'un skill de catalogue (Réglages → Modifier → champ « / ») : le dossier est déplacé dans le
// dépôt (git mv, descriptif et captures suivent, ancien nom dans « mia-renamed-from »), par pull request ou envoyé
// directement selon le catalogue ; la copie de l'auteur prend la nouvelle commande ; celle d'un autre utilisateur
// la prend à sa mise à jour.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const check = (label, ok) => { console.log(label, !!ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
const ident = ['-c', 'user.name=Alice', '-c', 'user.email=alice@exemple.test'];

(async () => {
  const root = tmp('catrename');
  const remote = path.join(root, 'equipe.git');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  const seed = path.join(root, 'seed');
  sh(root, 'clone', '-q', remote, seed);
  const put = (p, t) => { fs.mkdirSync(path.dirname(path.join(seed, p)), { recursive: true }); fs.writeFileSync(path.join(seed, p), t); };
  const commit = (msg) => { sh(seed, 'add', '-A'); sh(seed, ...ident, 'commit', '-qm', msg); sh(seed, 'push', '-q', 'origin', 'main'); };
  put('mia-catalog.json', JSON.stringify({ name: 'Équipe' }));
  // Skill encore rangé à l'ancien emplacement (.github/skills), avec descriptif et capture.
  put('.github/skills/standup/SKILL.md', '---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "1.0.0"\n---\n\nRésume en 3 puces.\n');
  put('.github/skills/standup/README.md', '# Standup\n');
  put('.github/skills/standup/screenshots/exemple.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  put('skills/revue/SKILL.md', '---\nname: "Revue"\ndescription: "Relire une PR"\n---\n\nRelis la PR.\n');
  commit('Catalogue initial');

  // Un profil = un utilisateur (hôte natif réel, HOME à lui).
  const launch = async (who) => {
    const profile = path.join(root, `profil-${who}`);
    const home = path.join(root, `home-${who}`); fs.mkdirSync(home, { recursive: true });
    const launcher = path.join(root, `launcher-${who}.sh`);
    fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
    fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
    fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
    const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 900 } });
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${ID}/options/options.html#memory`);
    // Catalogue ajouté et récupéré ; `lib` : modules de l'extension, appelés depuis la page des réglages.
    // window.mia() : modules et réglages (redéfini après un rechargement).
    const lib = async (fn, arg) => {
      await page.evaluate(() => { window.mia = async () => { const catalog = await import('/lib/catalog.js'); const storage = await import('/lib/storage.js'); return { catalog, storage, settings: await storage.getSettings() }; }; });
      return page.evaluate(fn, arg);
    };
    await lib(async (url) => {
      const { storage, catalog } = await window.mia();
      const settings = await storage.saveSettings({ share: { enabled: true, catalogs: [{ id: 'equipe', name: 'Équipe', url }] } });
      await catalog.syncCatalogs(settings, { force: true });
    }, remote);
    const stored = async () => (await sw.evaluate(() => chrome.storage.local.get('customSkills'))).customSkills || [];
    return { ctx, page, lib, stored, errors };
  };
  const install = (u, ids) => u.lib(async (wanted) => {
    const { catalog, settings } = await window.mia();
    const { entries } = await catalog.catalogView(settings);
    for (const id of wanted) await catalog.installItem(settings, 'equipe', entries.find((e) => e.id === id));
  }, ids);
  const states = (u) => u.lib(async () => { const { catalog, settings } = await window.mia(); return (await catalog.catalogView(settings)).installed
    .map((i) => ({ id: i.local.id, item: i.local.source.item, state: i.state, entry: i.entry?.id || null, renamedFrom: i.local.source.renamedFrom || null })); });

  // Bob installe le standup avant le renommage.
  let bob = await launch('bob');
  await install(bob, ['standup']);
  check('Bob : /standup installé', (await bob.stored()).some((s) => s.id === 'standup' && s.source?.item === 'standup'));
  await bob.ctx.close();

  // Alice installe les deux skills.
  const alice = await launch('alice');
  await install(alice, ['standup', 'revue']);
  await alice.page.reload();
  await alice.page.click('button[data-tab="memory"]');
  await alice.page.waitForSelector('#skills li:has-text("/revue")');
  const dialogs = [];
  alice.page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });

  // 1. Catalogue en pull request : /revue → /relecture.
  await alice.page.click('#skills li:has-text("/revue") button:has-text("Modifier")');
  check('champ modifiable, catalogue annoncé', await alice.page.evaluate(() => !document.getElementById('skill-id').readOnly && document.getElementById('skill-id-lock').textContent.includes('catalogue « Équipe »')));
  for (const w of [380, 470]) {
    await alice.page.setViewportSize({ width: w, height: 900 });
    check(`   ${w} px : sans débordement`, await alice.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await alice.page.locator('.skill-form').screenshot({ path: shot(`catalog-rename-form-${w}.png`) });
  }
  await alice.page.fill('#skill-id', 'relecture');
  await alice.page.click('#skill-add');
  await alice.page.waitForSelector('#skills li:has-text("/relecture")', { timeout: 30000 });
  await alice.page.waitForFunction(() => document.getElementById('skill-add').textContent === 'Enregistrer le skill', null, { timeout: 60000 });
  check('confirmation : ce qui sera écrit, pull request', /skills\/revue devient skills\/relecture/.test(dialogs[0] || '') && /pull request/.test(dialogs[0]));
  const branches = sh(remote, 'branch', '--list', 'mia/skill-relecture-*');
  check('branche envoyée, branche principale intacte', !!branches && sh(remote, 'ls-tree', '--name-only', 'main', 'skills/').includes('skills/revue'));
  const pr = sh(remote, 'show', `${branches.replace(/^[*\s]+/, '')}:skills/relecture/SKILL.md`);
  check('   SKILL.md déplacé, ancien nom gardé', pr.includes('mia-renamed-from: "revue"') && pr.includes('Relis la PR.'));
  let mine = await alice.stored();
  check('   copie d’Alice : /relecture, en attente de fusion', mine.some((s) => s.id === 'relecture' && s.source?.item === 'relecture' && s.source.pending) && !mine.some((s) => s.id === 'revue'));
  await alice.page.click('#skills li:has-text("/relecture") button:has-text("Modifier")');
  check('   en attente : commande figée', await alice.page.evaluate(() => document.getElementById('skill-id').readOnly && /attente de fusion/.test(document.getElementById('skill-id-lock').textContent)));
  await alice.page.click('#skill-cancel');

  // 2. Catalogue en envoi direct : /standup (encore dans .github/skills) → /point-du-matin.
  put('mia-catalog.json', JSON.stringify({ name: 'Équipe', publish: 'direct' }));
  commit('Publication directe');
  await alice.lib(async () => { const { catalog, settings } = await window.mia(); await catalog.syncCatalogs(settings, { force: true }); });
  await alice.page.click('#skills li:has-text("/standup") button:has-text("Modifier")');
  await alice.page.fill('#skill-id', 'point-du-matin');
  await alice.page.click('#skill-add');
  await alice.page.waitForSelector('#skills li:has-text("/point-du-matin")', { timeout: 30000 });
  await alice.page.waitForFunction(() => document.getElementById('skill-add').textContent === 'Enregistrer le skill', null, { timeout: 60000 });
  check('confirmation : envoi direct', /directement sur la branche principale/.test(dialogs[1] || ''));
  const tree = sh(remote, 'ls-tree', '-r', '--name-only', 'main');
  check('dépôt : dossier déplacé avec descriptif et capture, ancien retiré', ['skills/point-du-matin/SKILL.md', 'skills/point-du-matin/README.md', 'skills/point-du-matin/screenshots/exemple.png'].every((f) => tree.includes(f)) && !tree.includes('standup'));
  check('   SKILL.md : ancien nom gardé, reste intact', /mia-renamed-from: "standup"/.test(sh(remote, 'show', 'main:skills/point-du-matin/SKILL.md')) && /mia-version: "1.0.0"/.test(sh(remote, 'show', 'main:skills/point-du-matin/SKILL.md')));
  check('   historique suivi (git mv)', sh(remote, 'log', '--follow', '--format=%s', 'main', '--', 'skills/point-du-matin/SKILL.md').includes('Catalogue initial'));
  mine = await alice.stored();
  check('copie d’Alice : /point-du-matin, à jour', mine.some((s) => s.id === 'point-du-matin' && s.source?.item === 'point-du-matin' && !s.source.pending)
    && (await states(alice)).some((i) => i.id === 'point-du-matin' && i.state === 'uptodate'));
  // Identifiant déjà pris dans le catalogue : refusé, rien ne change.
  await alice.page.click('#skills li:has-text("/point-du-matin") button:has-text("Modifier")');
  await alice.page.fill('#skill-id', 'revue');
  await alice.page.click('#skill-add');
  await alice.page.waitForFunction(() => !document.getElementById('skill-id').validity.valid, null, { timeout: 30000 });
  check('nom pris dans le catalogue : refusé avec la raison', /existe déjà dans le catalogue/.test(await alice.page.evaluate(() => document.getElementById('skill-id').validationMessage))
    && (await alice.stored()).some((s) => s.id === 'point-du-matin'));
  await alice.page.click('#skill-cancel');
  check('Alice : aucune erreur', !alice.errors.length || (console.log(alice.errors), false));
  await alice.ctx.close();

  // Bob : sa copie /standup retrouve l'élément renommé, comme une mise à jour ; l'appliquer change sa commande.
  bob = await launch('bob');
  let view = (await states(bob)).find((i) => i.id === 'standup');
  check('Bob : mise à jour proposée vers /point-du-matin', view?.state === 'update' && view.entry === 'point-du-matin' && view.renamedFrom === 'standup');
  await bob.lib(async () => {
    const { catalog, settings } = await window.mia();
    const inst = (await catalog.catalogView(settings)).installed.find((i) => i.local.id === 'standup');
    await catalog.installItem(settings, 'equipe', inst.entry, { local: inst.local });
  });
  const bobs = await bob.stored();
  check('   appliquée : /point-du-matin, à jour, plus de /standup', bobs.some((s) => s.id === 'point-du-matin' && s.source?.item === 'point-du-matin') && !bobs.some((s) => s.id === 'standup')
    && (await states(bob)).some((i) => i.id === 'point-du-matin' && i.state === 'uptodate'));
  check('Bob : aucune erreur', !bob.errors.length || (console.log(bob.errors), false));
  await bob.ctx.close();
})().catch((e) => { console.error(e); process.exitCode = 1; });
