// Ma to-do : la saisie « Chercher ou ajouter une tâche » filtre la liste ; Entrée n'ajoute que si la tâche n'existe pas.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('todo-filter'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const now = Date.now();
  await sw.evaluate((now) => chrome.storage.local.set({ settings: { features: { todo: true } }, todos: [
    { id: 'a', title: 'Relire le budget Q1', source: 'mail', requester: 'Léa', createdAt: now },
    { id: 'b', title: 'Préparer la démo', source: 'manuel', createdAt: now - 1 },
    { id: 'c', title: 'Envoyer le planning', source: 'teams', details: 'demandé pour la démo de jeudi', createdAt: now - 2 },
  ] }), now);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 470, height: 700 });
  await page.goto(`chrome-extension://${ID}/todo/todo.html`);
  await page.waitForSelector('.todo');
  const titles = () => page.$$eval('#list .todo .title', (e) => e.map((x) => x.textContent).sort().join(' | '));
  await page.fill('#add-title', 'demo');
  await page.waitForFunction(() => document.querySelectorAll('#list .todo').length === 2);
  verify('filtre sans accent, titre et détails:', await titles() === 'Envoyer le planning | Préparer la démo', '| indication', /2 tâches correspondantes/.test(await page.textContent('#add-hint')));
  await page.fill('#add-title', 'léa');
  await page.waitForFunction(() => document.querySelectorAll('#list .todo').length === 1);
  verify('filtre sur le demandeur:', await titles() === 'Relire le budget Q1');
  // Doublon : pas ajouté, la tâche existante est signalée.
  await page.fill('#add-title', 'préparer la DÉMO'); await page.press('#add-title', 'Enter');
  await page.waitForSelector('#add-hint.exists');
  const count = async () => sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.length);
  verify('doublon non ajouté:', await count() === 3, '| expliqué', (await page.textContent('#add-hint')) === 'Existe déjà : « Préparer la démo ». Non ajoutée.');
  // Nouvelle tâche : ajoutée, champ vidé, liste complète.
  await page.fill('#add-title', 'Appeler Robin'); await page.press('#add-title', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('#list .todo').length === 4);
  verify('nouvelle tâche ajoutée, filtre levé:', await count() === 4 && (await page.inputValue('#add-title')) === '');
  await page.fill('#add-title', 'zzz');
  await page.waitForSelector('#list .empty');
  verify('rien ne correspond:', await page.textContent('#list .empty') === 'Aucune tâche ne correspond.');
  await page.press('#add-title', 'Escape');
  await page.waitForFunction(() => document.querySelectorAll('#list .todo').length === 4);
  verify('Échap efface le filtre', (await page.inputValue('#add-title')) === '', '| aucune erreur', !errors.length, errors);
  await page.fill('#add-title', 'demo'); await page.screenshot({ path: shot('todo-filter-470.png') });
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
