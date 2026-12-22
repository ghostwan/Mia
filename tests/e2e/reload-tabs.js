// Rechargement de Mia : ses onglets (chat en pleine page, autres pages) sont notés puis rouverts au même endroit, chacun
// sur sa conversation, et la réponse en cours est gardée. Vrai chrome.runtime.reload(), avec le mode développeur activé
// (sans lui, Chromium désactive l'extension au lieu de la relancer).
const { chromium } = require('playwright');
const { EXT, tmp } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('reload-tabs'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const base = `chrome-extension://${id}/`;
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(url); return p; };
  const conv = (cid, title, text) => ({ id: cid, mode: 'global', title, createdAt: 1, updatedAt: Date.now(), messages: [{ role: 'user', text: 'Question' }, { role: 'assistant', text }] });
  await sw.evaluate((conversations) => chrome.storage.local.set({ conversations }), [conv('c1', 'Plan du sprint', 'Cadrer'), conv('c2', 'Vacances', 'Partir')]);

  const ext = await open('chrome://extensions');
  await ext.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));

  // L'adresse suit la conversation affichée : ouverte vide, une conversation choisie s'y inscrit.
  const chat = await open(`${base}sidepanel/sidepanel.html`);
  await chat.waitForSelector('.empty h2');
  check('chat vide : adresse sans conversation :', !chat.url().includes('conv='));
  await chat.click('#btn-history');
  await chat.click('text=Plan du sprint');
  await chat.waitForSelector('.msg.assistant');
  check('conversation ouverte : adresse mise à jour :', chat.url().endsWith('?conv=c1'));
  await open('about:blank');
  const second = await open(`${base}sidepanel/sidepanel.html?conv=c2`);
  await second.waitForSelector('.msg.assistant');
  check('ouverte par son adresse : elle y reste :', second.url().endsWith('?conv=c2'));
  // Fenêtre qui n'a que des pages de Mia.
  await sw.evaluate((url) => chrome.windows.create({ url }), `${base}todo/todo.html`);

  // Réponse en cours dans le second chat : le modèle ne répond jamais.
  await sw.evaluate(async () => {
    const { settings = {} } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, provider: 'custom', custom: { ...settings.custom, baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'x', model: 'm' }, model: { ...settings.model, custom: 'm' } } });
  });
  await ctx.route('http://127.0.0.1:9/**', () => {});
  await second.waitForTimeout(500);
  await second.fill('#input', 'Question en cours');
  await second.press('#input', 'Enter');
  await second.waitForSelector('.msg.live');

  const layout = async (w) => (await w.evaluate(async (root) => (await chrome.tabs.query({}))
    .map((t) => ({ url: (t.url || t.pendingUrl).replace(root, ''), windowId: t.windowId, index: t.index, active: t.active })), base))
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index);
  const before = await layout(sw);
  const back = ctx.waitForEvent('serviceworker', { timeout: 20000 });
  await sw.evaluate(() => { setTimeout(() => reloadMia(), 50); });
  sw = await back;
  let after = [];
  for (let i = 0; i < 60; i++) {
    after = await layout(sw).catch(() => []);
    if (JSON.stringify(after) === JSON.stringify(before)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const same = JSON.stringify(after) === JSON.stringify(before);
  check('mêmes onglets, mêmes fenêtres, mêmes positions :', same);
  if (!same) console.log(JSON.stringify({ before, after }, null, 1));
  const page = (end) => ctx.pages().find((p) => p.url().endsWith(end));
  await page('?conv=c1').waitForSelector('.msg.assistant');
  check('premier chat : sa conversation :', (await page('?conv=c1').textContent('.msg.assistant')).includes('Cadrer'));
  await page('?conv=c2').waitForSelector('.msg.assistant');
  const text = await page('?conv=c2').textContent('#messages');
  check('second chat : question en cours gardée :', text.includes('Question en cours') && text.includes('interrompue par le rechargement'));
  check('liste effacée :', !(await sw.evaluate(async () => (await chrome.storage.local.get('reopenTabs')).reopenTabs)));

  // Liste trop vieille (navigateur fermé entre-temps) : rien ne se rouvre, elle est effacée.
  const count = ctx.pages().length;
  await sw.evaluate(async (url) => { await chrome.storage.local.set({ reopenTabs: { at: Date.now() - 3600e3, tabs: [{ id: 999999, url, windowId: 1, index: 0, groupId: -1 }], blanks: [] } }); await reopenTabs(); }, `${base}todo/todo.html`);
  check('liste périmée : rien de rouvert :', ctx.pages().length === count && !(await sw.evaluate(async () => (await chrome.storage.local.get('reopenTabs')).reopenTabs)));
  check('erreurs de page :', !errors.length || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
