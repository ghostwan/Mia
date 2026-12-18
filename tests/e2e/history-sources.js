// Historique du chat global : les conversations de page y figurent, avec leur origine explicite
// (« Page · site — titre ») ; une ancienne conversation sans titre de page affiche au moins le site.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('history-sources'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 } });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ conversations: [
      { id: 'g', mode: 'global', title: 'Question générale', messages: [], pageKeys: [], updatedAt: 3 },
      { id: 'p', mode: 'page', title: 'Résumé de la spec', pageTitle: 'Spécification des notifications de la caméra extérieure', pageKeys: ['https://www.exemple.test/wiki/spec'], messages: [{ role: 'user', text: 'Résume' }], updatedAt: 2 },
      { id: 'old', mode: 'page', title: 'Ancien fil', pageKeys: ['https://docs.exemple.test/a'], messages: [{ role: 'user', text: 'Message ancien' }], updatedAt: 1 },
    ] }));
    const panel = await ctx.newPage();
    const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
    await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
    await panel.click('#mode [data-mode="global"]');
    await panel.click('#btn-history');
    const rows = await panel.$$eval('#history-list .conv', (r) => r.map((x) => x.querySelector('.conv-src').textContent));
    assert.deepEqual(rows, ['Chat global', 'Page · exemple.test — Spécification des notifications de la caméra extérieure', 'Page · docs.exemple.test']);
    assert.match(await panel.getAttribute('#history-list .conv-page', 'title'), /https:\/\/www\.exemple\.test\/wiki\/spec/);
    await panel.locator('#history-list .conv', { hasText: 'Ancien fil' }).click();
    await panel.waitForFunction(() => document.getElementById('messages').textContent.includes('Message ancien'));
    for (const width of [380, 470]) {
      await panel.setViewportSize({ width, height: 700 });
      await panel.click('#btn-history');
      assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await panel.$$eval('#history-list .conv', (r) => r.every((x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().height < 60)), true);
      await panel.screenshot({ path: shot(`history-sources-${width}.png`) });
      await panel.click('#history-close');
    }
    assert.deepEqual(errors, []);
    console.log('Historique global : conversations de page avec leur origine : OK');
  } finally { await ctx.close(); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
