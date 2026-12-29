// Lien vers une conversation de Mia dans une réponse : cliquable, il ouvre cette conversation en pleine page.
const path = require('path');
const { chromium } = require('playwright');
const { tmp, verify, same } = require('../lib.js');
const EXT = path.resolve(__dirname, '../..');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('conv-link'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 900, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const chat = `chrome-extension://${sw.url().split('/')[2]}/sidepanel/sidepanel.html`;
  const page = await ctx.newPage(); await page.goto(chat);
  await page.waitForSelector('#input');
  await page.evaluate(async (url) => {
    const { saveConversation } = await import('/lib/storage.js');
    const conv = (id, title, text) => ({ id, title, createdAt: Date.now(), updatedAt: Date.now(), pageKeys: [], messages: [{ role: 'user', text: 'Question' }, { role: 'assistant', text }] });
    await saveConversation(conv('monthly-1', 'Monthly', 'Décisions du monthly'));
    await saveConversation(conv('jour-1', 'Préparation', `À la [monthly du 4 décembre](${url}?conv=monthly-1), et [piège](${url}?ctx=link&ref=x).`));
  }, chat);
  await page.goto(`${chat}?conv=jour-1`);
  await page.waitForSelector('.msg.assistant .body a');
  same('un seul lien cliquable', await page.$$eval('.msg.assistant .body a', (l) => l.map((a) => a.textContent)), ['monthly du 4 décembre']);
  const [opened] = await Promise.all([ctx.waitForEvent('page'), page.click('.msg.assistant .body a')]);
  await opened.waitForSelector('.msg.assistant .body');
  verify('le lien ouvre la bonne conversation', (await opened.textContent('.msg.assistant .body')).includes('Décisions du monthly'));
  await ctx.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
