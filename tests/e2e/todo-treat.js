// « Traiter avec Mia » sur une carte de la to-do : demande envoyée au panneau (nouvelle conversation, envoi direct)
// avec la tâche, sa source et son identifiant ; pas de bouton sur une tâche faite.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('todo-treat'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const now = Date.now();
  await sw.evaluate((now) => chrome.storage.local.set({ settings: { features: { todo: true, services: false } }, todos: [
    { id: 't1', title: 'Valider la PR #42', details: 'Léa attend ta relecture', source: 'teams', sourceLabel: 'Conversation avec Léa', url: 'https://teams.microsoft.com/l/chat/1', requester: 'Léa Martin', due: '2026-12-09', createdAt: now },
    { id: 't2', title: 'Tâche faite', source: 'manuel', done: true, doneAt: now, createdAt: now },
    { id: 't3', title: 'Relire le budget', source: 'mail', url: 'https://outlook.office.com/mail/x', createdAt: now - 1 },
    { id: 't4', title: 'Préparer la démo', source: 'manuel', createdAt: now - 2 },
  ] }), now);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 470, height: 700 });
  await page.goto(`chrome-extension://${ID}/todo/todo.html`);
  await page.waitForSelector('.todo');
  verify('boutons sur les tâches ouvertes seulement:', (await page.$$('.todo .treat')).length === 3 && (await page.$$('.todo .doing')).length === 3 && !(await page.$('.todo.done .treat, .todo.done .doing')));
  const sections = () => page.$$eval('#list h2', (h) => h.map((x) => x.textContent));
  const first = () => page.$eval('#list .todo .title', (e) => e.textContent);
  // Marquée à la main.
  await page.click('.todo:has-text("Préparer la démo") .doing');
  await page.waitForSelector('h2.doing');
  verify('« En cours » à la main : section en haut', (await sections())[0] === 'En cours · 1' && await first() === 'Préparer la démo');
  // Lien de la source ouvert (le lien s'ouvre quand même).
  const [src] = await Promise.all([ctx.waitForEvent('page'), page.click('.todo:has-text("Relire le budget") a')]);
  await page.waitForFunction(() => document.querySelector('#list h2').textContent === 'En cours · 2');
  verify('source ouverte : en cours, la plus récente en premier', await first() === 'Relire le budget', '| lien ouvert', src.url().startsWith('https://outlook') || src.url().startsWith('chrome-error://'));
  await src.close(); await page.bringToFront();
  // Arrêter.
  await page.click('.todo:has-text("Préparer la démo") .doing.on');
  await page.waitForFunction(() => document.querySelector('#list h2').textContent === 'En cours · 1');
  verify('« Arrêter » : la tâche quitte la section', !(await page.$eval('.todo:has-text("Préparer la démo")', (e) => e.classList.contains('doing'))));
  // Priorité : un bouton par niveau ; de normale à basse en un clic, sans passer par haute.
  await page.click('.todo:has-text("Préparer la démo") .prio.low');
  await page.waitForSelector('.todo:has-text("Préparer la démo") .prio.low.on');
  const low = await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((t) => t.title === 'Préparer la démo').priority);
  verify('priorité basse en un clic :', low === 'low');
  for (const w of [380, 470]) {
    await page.setViewportSize({ width: w, height: 700 });
    verify(`priorité ${w} px : sans débordement :`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.prio-set')].every((s) => s.getBoundingClientRect().height < 24)));
    await page.screenshot({ path: shot(`todo-priorite-${w}.png`) });
  }
  await page.click('.todo:has-text("Préparer la démo") .prio.high');
  await page.waitForSelector('.todo:has-text("Préparer la démo") .prio.high.on');
  const high = await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((t) => t.title === 'Préparer la démo').priority);
  await page.click('.todo:has-text("Préparer la démo") .prio.normal');
  await page.waitForSelector('.todo:has-text("Préparer la démo") .prio.normal.on');
  verify('priorité : haute puis normale', high === 'high');
  // Tri : dans une même section, la haute passe avant une échéance plus proche.
  await sw.evaluate(async () => { const { todos } = await chrome.storage.local.get('todos');
    todos.push({ id: 'p1', title: 'Tâche basse', source: 'manuel', priority: 'low', createdAt: Date.now() + 2 }, { id: 'p2', title: 'Tâche haute', source: 'manuel', priority: 'high', createdAt: 1 });
    await chrome.storage.local.set({ todos }); });
  await page.waitForSelector('.todo:has-text("Tâche haute")');
  const noDue = await page.$$eval('#list .todo .title', (n) => n.map((x) => x.textContent));
  const iH = noDue.indexOf('Tâche haute'); const iN = noDue.indexOf('Préparer la démo'); const iL = noDue.indexOf('Tâche basse');
  verify('tri : haute, normale, basse', iH >= 0 && iH < iN && iN < iL, noDue.join(' / '));
  await page.screenshot({ path: shot('todo-prio-470.png') });
  await sw.evaluate(async () => { const { todos } = await chrome.storage.local.get('todos'); await chrome.storage.local.set({ todos: todos.filter((t) => !t.id.startsWith('p')) }); });
  await page.waitForFunction(() => !document.body.textContent.includes('Tâche haute'));
  // Épingler : en haut de la liste, sans être en cours ; désépinglée, elle retourne dans sa section.
  await page.click('.todo:has-text("Valider la PR") .pin');
  await page.waitForFunction(() => document.querySelector('#list h2').textContent === 'Épinglées · 1');
  const pinnedSaved = await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((t) => t.id === 't1'));
  verify('épinglée : en haut, pas en cours', await first() === 'Valider la PR #42' && !pinnedSaved.doing && !!pinnedSaved.pinned);
  await page.screenshot({ path: shot('todo-pin-470.png') });
  await page.click('.todo:has-text("Valider la PR") .pin.on');
  await page.waitForFunction(() => document.querySelector('#list h2').textContent !== 'Épinglées · 1');
  verify('désépinglée : retour dans sa section', !(await sections()).some((s) => s.startsWith('Épinglées')));
  const fits = () => page.$$eval('.todo .meta', (ms) => ms.every((m) => m.scrollWidth <= m.clientWidth + 1));
  verify('sans débordement à 470 px:', await fits());
  await page.setViewportSize({ width: 380, height: 700 });
  verify('sans débordement à 380 px:', await fits());
  await page.screenshot({ path: shot('todo-380.png') });
  await page.setViewportSize({ width: 470, height: 700 });
  await page.screenshot({ path: shot('todo-treat-470.png') });
  await page.click('.todo:has-text("Valider la PR") .treat');
  const pending = await sw.evaluate(async () => { for (let i = 0; i < 20; i++) { const { pending } = await chrome.storage.session.get('pending'); if (pending) return pending; await new Promise((r) => setTimeout(r, 100)); } return null; });
  verify('demande au panneau: nouvelle conversation, envoyée directement:', !!pending && pending.fresh === true && pending.autoSend === true && pending.mode === 'global');
  const t = pending?.text || '';
  verify('   tâche, identifiant, source, demandeur, échéance:', /identifiant t1\) : « Valider la PR #42 »/.test(t) && /Léa attend ta relecture/.test(t) && /Teams, Conversation avec Léa \(https:\/\/teams\.microsoft\.com\/l\/chat\/1\)/.test(t) && /Demandée par : Léa Martin/.test(t) && /Échéance : 2026-12-09/.test(t));
  await page.waitForFunction(() => document.querySelector('#list h2').textContent === 'En cours · 2');
  verify('« Traiter avec Mia » : en cours', await first() === 'Valider la PR #42');
  await page.click('.todo:has-text("Valider la PR") input[type=checkbox]');
  await page.waitForFunction(() => document.querySelector('#list h2').textContent === 'En cours · 1');
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((t) => t.id === 't1'));
  verify('cochée : plus en cours', saved.done === true && !saved.doing);
  await page.screenshot({ path: shot('todo-doing-470.png') });
  verify('   écriture soumise à validation, todo_done proposé:', /passe par ma validation/.test(t) && /todo_done/.test(t), '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
