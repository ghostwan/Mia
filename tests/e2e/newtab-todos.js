// Rappel des tâches pressantes sur le chat du nouvel onglet (option newTabTodos, module to-do) : retard, aujourd'hui,
// priorité haute, demain ; seulement ce qui tient dans la place libre ; disparaît dès qu'une conversation commence.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('nttodos'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const todos = [
    { id: 'a', title: 'Envoyer le budget révisé', source: 'mail', due: day(-2), pinned: 5, createdAt: 1 },
    { id: 'b', title: 'Valider la PR #42', source: 'teams', priority: 'high', createdAt: 2 },
    { id: 'c', title: 'Préparer la démo', source: 'manuel', due: day(0), createdAt: 3 },
    { id: 'd', title: 'Relire la spec', source: 'manuel', due: day(1), createdAt: 4 },
    { id: 'e', title: 'Plus tard', source: 'manuel', due: day(9), createdAt: 5 },
    { id: 'f', title: 'Sans rien', source: 'manuel', createdAt: 6 },
    { id: 'g', title: 'Faite', source: 'manuel', due: day(0), done: true, doneAt: Date.now(), createdAt: 7 },
  ];
  // Option absente (réglages à l'ancien format) : pas de rappel.
  await sw.evaluate((t) => chrome.storage.local.set({ settings: { features: { todo: true, services: false } }, todos: t }), todos);
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('.empty h2');
  await p.waitForTimeout(300);
  check('option absente → pas de rappel :', !(await p.$('.nt-todo')));

  // Réglages : case décochée par défaut ; cochée, le rappel apparaît à chaud.
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
  await o.goto(`chrome-extension://${ID}/options/options.html`);
  await o.waitForSelector('#nt-todos', { state: 'attached' });
  check('case décochée par défaut :', !(await o.isChecked('#nt-todos')));
  await o.evaluate(() => { const c = document.getElementById('nt-todos'); c.checked = true; c.dispatchEvent(new Event('change')); });
  await p.waitForSelector('.nt-todo', { timeout: 5000 }).catch(() => {});
  const ids = () => p.$$eval('.nt-todo', (b) => b.map((x) => x.dataset.id).join(''));
  check('ordre retard, aujourd\'hui, haute, demain (sans les autres) :', (await ids()) === 'acbd');
  check('motif affiché :', /en retard/.test(await p.$eval('.nt-todo[data-id=a] small', (s) => s.textContent)));
  const fits = () => p.evaluate(() => { const m = document.getElementById('messages'); return m.scrollHeight <= m.clientHeight + 1 && [...document.querySelectorAll('.nt-todo')].every((b) => b.getBoundingClientRect().height < 44); });
  check('470 px : tient sans défiler, une ligne par tâche :', await fits());
  await p.screenshot({ path: shot('newtab-todos-470.png') });

  // Fenêtre basse : moins de tâches, sans défilement, avec le reste annoncé.
  await p.setViewportSize({ width: 380, height: 630 });
  await p.waitForTimeout(600);
  const n = (await ids()).length;
  check(`380 × 630 : ${n} tâche(s), sans défiler :`, n >= 1 && n < 4 && await fits());
  check('reste annoncé :', /^\+ \d+/.test(await p.$eval('.nt-todos-all', (b) => b.textContent)));
  await p.screenshot({ path: shot('newtab-todos-380.png') });

  // Case : marque la tâche faite sur place, sans ouvrir la to-do ; « Annuler » la rouvre, épingle comprise.
  await p.setViewportSize({ width: 470, height: 900 });
  await p.waitForFunction(() => document.querySelectorAll('.nt-todo').length === 4);
  const stored = (id) => sw.evaluate(async (id) => (await chrome.storage.local.get('todos')).todos.find((t) => t.id === id), id);
  const until = async (id, done) => { for (let i = 0; i < 50 && !!(await stored(id)).done !== done; i++) await p.waitForTimeout(50); return stored(id); };
  const pages = ctx.pages().length;
  await p.click('.nt-todo[data-id=a] .nt-todo-check');
  check('cochée → faite :', (await until('a', true)).done === true);
  check('ligne barrée, encore là, avec Annuler :', await p.isVisible('.nt-todo.done[data-id=a] .nt-todo-undo') && await fits());
  await p.screenshot({ path: shot('newtab-todos-cochee-470.png') });
  await p.click('.nt-todo[data-id=a] .nt-todo-undo');
  const back = await until('a', false);
  check('Annuler → rouverte, toujours épinglée :', !back.done && !back.doneAt && back.pinned === 5 && !(await p.$('.nt-todo.done')));
  await p.click('.nt-todo[data-id=b] .nt-todo-check');
  await until('b', true);
  await p.waitForFunction(() => !document.querySelector('.nt-todo[data-id=b]'), null, { timeout: 10000 });
  check('après le délai : retirée, les autres restent :', (await ids()) === 'acd');
  check('cocher n\'ouvre aucune page :', ctx.pages().length === pages);

  // Clic → page to-do.
  const [todoPage] = await Promise.all([ctx.waitForEvent('page'), p.click('.nt-todo-go')]);
  await todoPage.waitForLoadState();
  check('clic → page to-do :', todoPage.url().includes('/todo/'));

  // Panneau latéral (pas en pleine page) : jamais de rappel.
  const side = await ctx.newPage();
  await side.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=1`);
  await side.waitForSelector('.empty h2').catch(() => {});
  await side.waitForTimeout(300);
  check('hors pleine page → pas de rappel :', !(await side.$('.nt-todo')));

  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
