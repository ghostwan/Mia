// Anciennes conversations gardées dans le dépôt GitHub (lib/oldchats.js) : ancien format converti au démarrage, rangement au-delà de
// 300 par la vraie synchronisation (faux GitHub), historique, réouverture, filtre, hors ligne.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, waitFor, verify, same } = require('../lib');
const DAY = 86400000;
(async () => {
  const gh = await import('../fixtures/fake-github.mjs');
  const api = globalThis.fetch; // faux GitHub
  const ctx = await chromium.launchPersistentContext(tmp('old-chats'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 } });
  let offline = false; let slow = 0;
  await ctx.route('https://api.github.com/**', async (route) => {
    if (offline) return route.abort();
    const r = route.request();
    if (slow) await new Promise((x) => setTimeout(x, slow));
    const res = await api(r.url(), { method: r.method(), body: r.postData() || undefined });
    return route.fulfill({ status: res.status, json: await res.json() });
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const now = Date.now();
  const list = Array.from({ length: 306 }, (_, i) => ({ id: `c${i}`, mode: 'global', title: `Sujet ${i}`, pageKeys: [], createdAt: now - (i + 10) * DAY, updatedAt: now - (i + 10) * DAY,
    messages: [{ role: 'user', text: `question ${i}` }, { role: 'assistant', text: i === 304 ? 'Le budget Orion est de 40 k€.' : `réponse ${i}` }] }));
  // Tel que la version d'avant l'a laissé : une seule liste. Puis Mia redémarre.
  await sw.evaluate((s) => chrome.storage.local.set(s), { conversations: list, syncProvider: 'github',
    settings: { provider: 'custom', custom: { baseUrl: 'http://127.0.0.1:9/v1' }, model: { custom: 'm' }, sync: { github: { repo: 'me/mia-data', token: 't', full: true, chatDays: 0 } } } });
  const store = () => sw.evaluate(async () => { const s = await chrome.storage.local.get(null); return { ids: s.convIndex || null, legacy: 'conversations' in s, old: s.oldConvs?.items.length || 0, keys: Object.keys(s).filter((k) => k.startsWith('conv:')).length, error: s.githubSyncStatus?.error }; });

  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForFunction(() => document.activeElement?.id === 'input');
  await p.click('#btn-history');
  same('ancien format lu avant conversion', (await p.$$('#history-list .conv')).length, 306);
  await p.click('#history-close').catch(() => p.keyboard.press('Escape'));

  await p.evaluate(async () => (await import('/lib/sync.js')).requestSync());
  let s = await store();
  same('synchronisation : converti, 300 ici, 6 dans le dépôt', [s.legacy, s.ids.length, s.keys, s.old, s.error], [false, 300, 300, 6, '']);
  verify('   déposées entières', gh.file('old-conversations/c304.json')?.messages[1].text.includes('Orion'));

  await p.evaluate(() => { document.getElementById('history').hidden = true; });
  await p.click('#btn-history');
  await p.waitForSelector('#history-list .conv-old');
  same('historique : toutes là, 6 marquées', [(await p.$$('#history-list .conv')).length, (await p.$$('#history-list .conv-old')).length], [306, 6]);
  same('   à leur date', await p.$eval('#history-list .conv:last-of-type .t', (e) => e.textContent), 'Sujet 305');
  await p.fill('#history-filter', 'orion');
  verify('filtre : prévient que le texte des anciennes n’est pas fouillé', await p.isVisible('#history-old'));
  await p.fill('#history-filter', 'sujet 30');
  await p.locator('#history-list .conv:not([hidden]) .conv-old').first().scrollIntoViewIfNeeded();
  verify('   rien ne déborde du panneau étroit', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#history-list .conv:not([hidden])')].every((r) => r.scrollWidth <= r.clientWidth + 1)));
  await p.screenshot({ path: shot('old-chats-380.png') });

  slow = 250;
  await p.click('#history-list .conv:has-text("Sujet 304")');
  await p.waitForFunction(() => /Relecture de « Sujet 304 »/.test(document.getElementById('banner').textContent) && !document.getElementById('banner').hidden);
  verify('réouverture : Mia dit ce qu’elle fait', true);
  await p.waitForFunction(() => /budget Orion/.test(document.getElementById('messages')?.textContent || document.body.textContent) && document.getElementById('banner').hidden);
  slow = 0; s = await store();
  same('   rouverte, de retour sur l’ordinateur', [s.ids.at(-1), s.ids.length], ['c304', 301]);

  offline = true;
  await p.click('#btn-history'); await p.fill('#history-filter', '');
  await p.click('#history-list .conv:has-text("Sujet 303")');
  await p.waitForFunction(() => /non rouverte/.test(document.getElementById('banner').textContent));
  verify('hors ligne : dit pourquoi, la conversation affichée reste', (await p.textContent('body')).includes('budget Orion'));
  offline = false;

  // Lien d'une autre page de Mia vers une ancienne conversation.
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?conv=c302`);
  await p.waitForFunction(() => /réponse 302/.test(document.body.textContent));
  verify('adresse « ?conv= » : relue aussi', true);
  // Suppression d'une ancienne depuis l'historique.
  await p.click('#btn-history');
  const row = p.locator('#history-list .conv:has-text("Sujet 305")'); await row.hover(); await row.locator('button[title="Supprimer"]').click();
  await p.click('#history-list .conv.confirming .danger');
  await p.waitForFunction(() => ![...document.querySelectorAll('#history-list .conv .t')].some((t) => t.textContent === 'Sujet 305'));
  await p.evaluate(async () => (await import('/lib/sync.js')).requestSync());
  verify('supprimée : retirée du dépôt', !gh.paths().includes('old-conversations/c305.json') && gh.paths().includes('old-conversations/c303.json'));
  await waitFor(p, async () => !(await chrome.storage.local.get('githubSyncStatus')).githubSyncStatus.error);
  same('aucune erreur de page', errors, []);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
