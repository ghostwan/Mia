// Pleine page depuis le panneau : elle reprend la conversation affichée ; un chat vide ouvre un chat neuf.
const { chromium } = require('playwright');
const { EXT, tmp } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('fullpage-conv'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  const conv = { id: 'conv-split-1', mode: 'global', title: 'Plan du sprint', createdAt: Date.now(), updatedAt: Date.now(), messages: [{ role: 'user', text: 'Quel est le plan ?' }, { role: 'assistant', text: 'Trois étapes : cadrer, coder, livrer.' }] };
  await sw.evaluate((c) => chrome.storage.local.set({ conversations: [c] }), conv);
  const win = await sw.evaluate(async () => (await chrome.windows.getAll())[0].id);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html?for=${win}`);
  await panel.waitForSelector('.empty h2');

  // Chat vide : pleine page neuve.
  let next = ctx.waitForEvent('page');
  await panel.click('#btn-full');
  let full = await next;
  check(`chat vide → adresse sans conversation (${full.url().split('/').pop()}) :`, !full.url().includes('conv='));
  await full.close();

  // Conversation affichée (ouverte par une autre page de Mia) → la pleine page la reprend.
  await sw.evaluate((w) => chrome.storage.session.set({ pending: { id: 'p1', windowId: w, convId: 'conv-split-1' } }), win);
  await panel.waitForFunction(() => document.querySelectorAll('.msg').length === 2);
  next = ctx.waitForEvent('page');
  await panel.click('#btn-full');
  full = await next;
  full.on('pageerror', (e) => errors.push('full ' + e.message));
  await full.waitForSelector('.msg.assistant');
  check(`adresse : ${full.url().split('/').pop()} :`, full.url().endsWith('?conv=conv-split-1'));
  check('pleine page : même conversation :', (await full.textContent('.msg.assistant')).includes('Trois étapes'));
  check('pleine page : titre de l\'onglet :', /Plan du sprint/.test(await full.title()));
  check('erreurs de page :', !errors.length || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
