// Raccourcis du nouvel onglet : pour chaque fonction activée (to-do, tableau de bord, enregistreur), une case des
// réglages affiche un bouton en haut du chat pleine page qui ouvre la page de la fonction.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('ntshort'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  const shortcuts = (p) => p.$$eval('.nt-shortcut', (b) => b.map((x) => x.dataset.shortcut));

  // Réglages à l'ancien format (sans newTabShortcuts) : aucun raccourci.
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: true, services: false } } }));
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('.empty h2');
  check('ancien format → aucun raccourci :', (await shortcuts(p)).length === 0);

  // Réglages : la case n'est proposée que si la fonction est activée.
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
  await o.goto(`chrome-extension://${ID}/options/options.html`);
  await o.waitForSelector('#nts-todo', { state: 'attached' });
  const toggle = (id, on) => o.evaluate(([i, v]) => { const c = document.getElementById(i); c.checked = v; c.dispatchEvent(new Event('change')); }, [id, on]);
  const rowHidden = (f) => o.evaluate((x) => document.getElementById(`nts-${x}-row`).hidden, f);
  check('case to-do proposée (module activé) :', !(await rowHidden('todo')));
  check('cases décochées par défaut :', !(await o.isChecked('#nts-todo')) && !(await o.isChecked('#nts-dashboard')) && !(await o.isChecked('#nts-record')));
  await toggle('nts-todo', true);
  await p.waitForFunction(() => document.querySelectorAll('.nt-shortcut').length === 1, null, { timeout: 5000 }).catch(() => {});
  check('raccourci to-do affiché à chaud :', JSON.stringify(await shortcuts(p)) === '["todo"]');
  await p.screenshot({ path: shot('newtab-shortcuts-470.png') });
  await p.setViewportSize({ width: 380, height: 800 });
  const wrap = await p.$$eval('.nt-shortcut', (b) => b.every((x) => x.scrollWidth <= x.clientWidth && x.getBoundingClientRect().height < 40));
  check('à 380 px, rien ne déborde ni ne passe à la ligne :', wrap);
  await p.screenshot({ path: shot('newtab-shortcuts-380.png') });

  // Tableau de bord (expérimental) : raccourci seulement si la fonction expérimentale est active.
  await toggle('nts-dashboard', true);
  await p.waitForTimeout(400);
  check('tableau de bord non activé → pas de raccourci :', !(await shortcuts(p)).includes('dashboard'));
  await toggle('exp-dashboard', true);
  await p.waitForFunction(() => !!document.querySelector('.nt-shortcut[data-shortcut=dashboard]'), null, { timeout: 5000 }).catch(() => {});
  check('tableau de bord activé → raccourci :', (await shortcuts(p)).includes('dashboard'));

  // Enregistreur : toujours disponible, raccourci dès que la case est cochée, sans déborder avec les trois.
  await toggle('nts-record', true);
  await p.waitForFunction(() => !!document.querySelector('.nt-shortcut[data-shortcut=record]'), null, { timeout: 5000 }).catch(() => {});
  check('enregistreur → raccourci :', JSON.stringify(await shortcuts(p)) === '["todo","dashboard","record"]');
  check('trois raccourcis à 380 px, sur une ligne, textes entiers :', await p.$$eval('.nt-shortcut', (b) => b.every((x) => x.scrollWidth <= x.clientWidth && x.getBoundingClientRect().height < 40))
    && await p.$eval('.nt-shortcuts', (n) => n.scrollWidth <= n.clientWidth + 1 && new Set([...n.children].map((b) => Math.round(b.getBoundingClientRect().top))).size === 1)
    && await p.$$eval('.nt-shortcut span', (s) => s.every((x) => x.scrollWidth <= x.clientWidth)));
  await p.screenshot({ path: shot('newtab-shortcuts-3-380.png') });
  const [recPage] = await Promise.all([ctx.waitForEvent('page'), p.click('.nt-shortcut[data-shortcut=record]')]);
  await recPage.waitForLoadState();
  check(`clic → page d'enregistrement (${recPage.url()}) :`, recPage.url().includes('/record/recorder.html'));

  // Le clic ouvre la page de la fonction.
  const [todo] = await Promise.all([ctx.waitForEvent('page'), p.click('.nt-shortcut[data-shortcut=todo]')]);
  await todo.waitForLoadState();
  check(`clic → page to-do (${todo.url()}) :`, todo.url().includes('/todo/'));

  // Panneau latéral (pas en pleine page) : jamais de raccourci. Simulé par une page « compagne ».
  const side = await ctx.newPage();
  await side.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=1`);
  await side.waitForSelector('.empty h2').catch(() => {});
  check('hors pleine page → aucun raccourci :', (await shortcuts(side)).length === 0);

  // Fonction désactivée → case masquée et raccourci retiré, même si la case reste cochée.
  await toggle('feat-todo', false);
  await o.waitForFunction(() => document.getElementById('nts-todo-row').hidden, null, { timeout: 3000 }).catch(() => {});
  check('module to-do désactivé → case masquée :', await rowHidden('todo'));
  await p.waitForFunction(() => !document.querySelector('.nt-shortcut[data-shortcut=todo]'), null, { timeout: 5000 }).catch(() => {});
  check('module to-do désactivé → raccourci retiré :', !(await shortcuts(p)).includes('todo'));

  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
