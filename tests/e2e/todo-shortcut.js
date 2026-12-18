const { chromium } = require('playwright'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  // Installation neuve : aucun module ; le raccourci des tâches demande le module « Liste de tâches ».
  await sw.evaluate(async () => { const [t] = await chrome.tabs.query({}); chrome.commands.onCommand.dispatch('open-todo', t); });
  await new Promise((r) => setTimeout(r, 800));
  console.log('sans le module to-do: raccourci sans effet', !(await ctx.pages()).some((p) => p.url().includes('todo/todo.html')));
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: true } } }));
  const cmds = await sw.evaluate(() => chrome.commands.getAll());
  console.log('commandes:', cmds.map((c) => `${c.name}=${c.shortcut || '∅'}`).join(' | '));
  const before = (await ctx.pages()).length;
  await sw.evaluate(async () => { const [t] = await chrome.tabs.query({}); chrome.commands.onCommand.dispatch('open-todo', t); });
  const todo = await ctx.waitForEvent('page'); await todo.waitForLoadState();
  console.log('1. ouverture tâches:', todo.url().endsWith('todo/todo.html'));
  // deuxième appel : réutilise l'onglet
  await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true }); chrome.commands.onCommand.dispatch('open-todo', t); });
  await todo.waitForTimeout(500);
  console.log('2. onglets todo:', (await ctx.pages()).filter((p) => p.url().endsWith('todo/todo.html')).length);
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message)); await opt.goto(`chrome-extension://${ID}/options/options.html`); await opt.waitForTimeout(600);
  console.log('3. réglages — raccourci Mia:', await opt.textContent('#shortcut'), '| raccourci tâches:', await opt.textContent('#shortcut-todo'), '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
