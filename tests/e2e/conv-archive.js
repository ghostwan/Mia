// Archiver et supprimer une conversation : depuis l'historique (boutons de la ligne, au survol) et depuis le
// menu « ⋯ » de l'en-tête. Une conversation archivée quitte la liste, reste dans « Archivées » et dans la
// recherche de la barre de saisie ; la suppression demande confirmation.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot, waitFor } = require('../lib');

const bodies = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => bodies.push(body));
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(req.url === '/v1/models' ? { data: [{ id: 'mock-1' }] } : {}));
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('convarch'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 760 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const now = Date.now();
  const conv = (id, title, text, ago) => ({ id, mode: 'global', title, pageKeys: [], messages: [{ role: 'user', text }, { role: 'assistant', text: 'Réponse.' }], updatedAt: now - ago });
  await sw.evaluate(([b, list]) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, favorites: { mia: true, chats: true }, experimental: { favorites: true } },
    conversations: list,
  }), [base, [conv('a', 'Budget du trimestre', 'Prépare le budget', 1000), conv('b', 'Recette de crêpes', 'Ingrédients des crêpes', 2000), conv('c', 'Plan de vacances', 'Itinéraire Bretagne', 3000)]]);

  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const titles = () => p.$$eval('#history-list .conv .t', (t) => t.map((x) => x.textContent));
  const stored = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations);

  // Historique : filtrer en tapant des mots (titre ou contenu, sans accents).
  await p.click('#btn-history');
  check('filtre : champ focalisé', await p.waitForFunction(() => document.activeElement?.id === 'history-filter', null, { timeout: 2000 }).then(() => true, () => false));
  await p.fill('#history-filter', 'crepes');
  check('   par le titre, sans accent', JSON.stringify(await p.$$eval('#history-list .conv:not([hidden]) .t', (t) => t.map((x) => x.textContent))) === '["Recette de crêpes"]');
  await p.fill('#history-filter', 'bretagne');
  check('   par le contenu, avec extrait', (await p.textContent('#history-list .conv:not([hidden]) .conv-src')).includes('Itinéraire Bretagne'));
  await p.fill('#history-filter', 'plan bretagne');
  check('   plusieurs mots', (await p.$$('#history-list .conv:not([hidden])')).length === 1);
  await p.fill('#history-filter', 'zzz');
  check('   aucun résultat signalé', await p.isVisible('#history-list .note:has-text("Aucune conversation ne correspond")'));
  await p.screenshot({ path: shot('history-filter.png') });
  await p.fill('#history-filter', '');
  check('   vidé : tout revient', (await p.$$('#history-list .conv:not([hidden])')).length === 3);

  // Historique : archiver une ligne.
  await p.hover('#history-list .conv:has-text("Recette de crêpes")');
  await p.click('#history-list .conv:has-text("Recette de crêpes") button[title="Archiver"]');
  await p.waitForSelector('#history-archived');
  check('archivée : retirée de la liste', !(await titles()).includes('Recette de crêpes'));
  check('   lien « Archivées (1) »', (await p.textContent('#history-archived')).includes('Archivées (1)'));
  check('   enregistrée archivée, rien supprimé', (await stored()).find((c) => c.id === 'b')?.archived > 0 && (await stored()).length === 3);
  await p.click('#history-archived');
  check('   vue Archivées', (await p.textContent('#history-title')) === 'Conversations archivées' && JSON.stringify(await titles()) === '["Recette de crêpes"]');
  await p.screenshot({ path: shot('conv-archived.png') });
  await p.click('#history-list .conv button[title="Désarchiver"]');
  await p.waitForSelector('#history-list .note');
  check('   désarchivée', !(await stored()).find((c) => c.id === 'b').archived);
  await p.click('#history-list button.link:has-text("Conversations")');
  check('   de retour dans la liste', (await titles()).includes('Recette de crêpes'));

  // Historique : renommer (crayon) ; Échap annule, Entrée enregistre sans déplacer la conversation.
  const order = async () => (await stored()).map((c) => c.id).join();
  const before = await order();
  await p.hover('#history-list .conv:has-text("Plan de vacances")');
  await p.click('#history-list .conv:has-text("Plan de vacances") button[title="Renommer"]');
  await p.waitForFunction(() => document.activeElement?.classList.contains('rename'));
  await p.keyboard.type('Annulé');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#history-list input.rename', { state: 'detached' }); // liste réaffichée après lecture du stockage
  check('renommer : Échap annule', (await titles()).includes('Plan de vacances') && await p.isVisible('#history'));
  await p.hover('#history-list .conv:has-text("Plan de vacances")');
  await p.click('#history-list .conv:has-text("Plan de vacances") button[title="Renommer"]');
  await p.waitForFunction(() => document.activeElement?.classList.contains('rename'));
  await p.screenshot({ path: shot('conv-rename.png') });
  await p.keyboard.type('Vacances en Bretagne');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => [...document.querySelectorAll('#history-list .conv .t')].some((t) => t.textContent === 'Vacances en Bretagne'));
  check('   Entrée : renommée, même place', (await stored()).find((c) => c.id === 'c').title === 'Vacances en Bretagne' && (await order()) === before && await p.isVisible('#history'));
  await p.hover('#history-list .conv:has-text("Vacances en Bretagne")');
  await p.click('#history-list .conv:has-text("Vacances en Bretagne") button[title="Renommer"]');
  await p.waitForFunction(() => document.activeElement?.classList.contains('rename'));
  await p.fill('#history-list input.rename', 'Plan de vacances'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => [...document.querySelectorAll('#history-list .conv .t')].some((t) => t.textContent === 'Plan de vacances'));

  // Historique : supprimer demande confirmation, Annuler ne supprime rien.
  await p.hover('#history-list .conv:has-text("Plan de vacances")');
  await p.click('#history-list .conv:has-text("Plan de vacances") button[title="Supprimer"]');
  check('suppression : confirmation demandée', await p.isVisible('#history-list .conv.confirming button.danger'));
  await p.screenshot({ path: shot('conv-delete-confirm.png') });
  await p.click('#history-list .conv.confirming button:has-text("Annuler")');
  check('   annuler : conservée', (await titles()).includes('Plan de vacances') && (await stored()).length === 3);
  await p.hover('#history-list .conv:has-text("Plan de vacances")');
  await p.click('#history-list .conv:has-text("Plan de vacances") button[title="Supprimer"]');
  await p.click('#history-list .conv.confirming button.danger');
  await p.waitForFunction(() => ![...document.querySelectorAll('#history-list .conv .t')].some((t) => t.textContent === 'Plan de vacances'));
  await waitFor(p, async () => !(await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.some((c) => c.id === 'c'));
  check('   confirmée : supprimée', !(await stored()).some((c) => c.id === 'c'));

  // En-tête : menu « ⋯ » de la conversation ouverte.
  check('menu absent sur une conversation vide', await p.isHidden('#btn-conv'));
  await p.click('#history-list .conv:has-text("Budget du trimestre")');
  await p.waitForSelector('#btn-conv:not([hidden])');
  check('titre de l\'onglet = sujet de la conversation', (await p.title()) === 'Budget du trimestre — Mia');
  await p.click('#btn-conv');
  await p.click('#conv-menu .item:has-text("Renommer")');
  await p.waitForFunction(() => document.activeElement?.matches('#conv-menu .rename'));
  await p.keyboard.type('Budget 2027');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#conv-menu', { state: 'detached' });
  await waitFor(p, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.id === 'a').title === 'Budget 2027');
  await p.waitForFunction(() => document.title === 'Budget 2027 — Mia');
  check('menu ⋯ : renommée, onglet à jour', (await stored()).find((c) => c.id === 'a').title === 'Budget 2027' && (await p.title()) === 'Budget 2027 — Mia');
  await p.fill('#input', 'Suite');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.msg.assistant:not(.live)', { state: 'attached' }).catch(() => {});
  await p.waitForTimeout(500);
  check('   titre gardé après un nouvel échange', (await stored()).find((c) => c.id === 'a').title === 'Budget 2027');

  // @ : joindre une autre conversation Mia en entier (ici, enrichir avec les crêpes).
  await p.fill('#input', '@crep');
  await p.waitForSelector('.popup', { timeout: 3000 }).catch(() => {});
  check('@ : conversation proposée', /Recette de crêpes[\s\S]*Conversation Mia/.test(await p.evaluate(() => document.querySelector('.popup')?.textContent || '')));
  await p.keyboard.press('Enter');
  check('   puce de la conversation', (await p.textContent('#chips')).includes('Recette de crêpes'));
  bodies.length = 0;
  await p.keyboard.type('Enrichis avec ça');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('.msg.live'), null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(500);
  check('   jointe en entier au message', bodies.some((b) => b.includes('Conversation Mia') && b.includes('Ingrédients des crêpes')));
  const box = await p.$eval('header.topbar', (h) => ({ fits: h.scrollWidth <= h.clientWidth }));
  check('   menu visible, en-tête sans débordement à 380 px', box.fits);
  await p.click('#btn-conv');
  await p.screenshot({ path: shot('conv-menu.png') });
  await p.click('#conv-menu .item:has-text("Archiver")');
  await p.waitForFunction(() => !document.querySelector('.msg'));
  check('   archivée depuis l\'en-tête : chat vidé, menu masqué', await p.isHidden('#btn-conv'));
  check('   titre de l\'onglet revenu à « Mia »', (await p.title()) === 'Mia');
  check('   enregistrée archivée', (await stored()).find((c) => c.id === 'a')?.archived > 0);

  // Une conversation archivée reste trouvable par la barre de saisie.
  await p.fill('#input', 'budget');
  await p.waitForSelector('.popup', { timeout: 3000 }).catch(() => {});
  check('recherche : archivée trouvée', /Budget 2027/.test(await p.evaluate(() => document.querySelector('.popup')?.textContent || '')));
  await p.fill('#input', '');

  // Supprimer depuis l'en-tête, avec confirmation.
  await p.click('#btn-history');
  await p.click('#history-list .conv:has-text("Recette de crêpes")');
  await p.waitForSelector('#btn-conv:not([hidden])');
  await p.click('#btn-conv');
  await p.click('#conv-menu .item:has-text("Supprimer")');
  check('suppression depuis l\'en-tête : confirmation', await p.isVisible('#conv-menu button.danger'));
  await p.click('#conv-menu button.danger');
  await p.waitForFunction(() => !document.querySelector('.msg'));
  check('   supprimée, chat vidé', !(await stored()).some((c) => c.id === 'b'));

  check('aucune erreur de page', errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
