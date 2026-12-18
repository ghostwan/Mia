// Écran partagé (expérimental) : depuis Mia en pleine page, open_tab ouvre le site à côté d'elle (vue scindée de Chrome) ;
// déjà scindé avec une page ouverte par Mia : elle est remplacée ; sans la case, ou depuis le panneau : nouvel onglet.
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('split-view'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const set = (on) => sw.evaluate((on) => chrome.storage.local.set({ settings: { experimental: { splitView: on } } }), on);
  const mia = await ctx.newPage(); await mia.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  const open = (url) => mia.evaluate(async (url) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const out = await (await getToolkit(await getSettings())).run('open_tab', { url });
    const self = await chrome.tabs.getCurrent();
    const tabs = await chrome.tabs.query({ windowId: self.windowId });
    return { out, left: tabs.some((t) => t.splitViewId === self.splitViewId && t.id !== self.id && t.index < self.index), split: self.splitViewId ?? -1, count: tabs.length, sides: tabs.filter((t) => t.splitViewId === self.splitViewId && self.splitViewId !== -1).map((t) => t.pendingUrl || t.url) };
  }, url);
  await set(false);
  const off = await open('https://exemple.test/a');
  console.log('case décochée : nouvel onglet, pas de vue scindée', off.split === -1 && /Onglet ouvert/.test(off.out));
  await set(true);
  const on = await open('https://exemple.test/b');
  console.log('case cochée : à côté de Mia', on.split !== -1 && /à côté de Mia/.test(on.out), '| deux côtés', on.sides.length === 2, '| site à gauche', on.left);
  const again = await open('https://exemple.test/c');
  console.log('page de Mia remplacée (pas d\'onglet de plus)', again.count === on.count && again.sides.some((u) => /\/c$/.test(u)));
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
