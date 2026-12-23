// Favoris rapides (expérimental) : désactivés par défaut ; étoile ☆ pour ajouter la page ; suggestions en tapant
// quelques lettres ; Entrée sans choix = question au chat ; ↓ + Entrée = ouverture (dans l'onglet en pleine page,
// dans un nouvel onglet depuis le panneau), sans appel au modèle.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const http = require('http');

const calls = [];
let failNext = false; // prochain appel au modèle refusé (crédit épuisé)
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    if (req.url === '/v1/chat/completions' && failNext) { failNext = false; res.writeHead(402, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Crédit épuisé"}}'); }
    if (req.url === '/v1/chat/completions') { calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\n`); return res.end('data: [DONE]\n\n'); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<title>${req.url === '/graf' ? 'Grafana production' : req.url === '/cr' ? 'Comptes rendus' : 'Accueil'}</title><h1>${req.url}</h1>`);
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('favorites'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP www.google.com 127.0.0.1'], viewport: { width: 420, height: 700 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock' } } }), base);
  const errors = [];

  // Page affichée dans la fenêtre, et panneau en fenêtre compagne (comme le panneau latéral).
  const site = await ctx.newPage(); await site.goto(`${base}/graf`);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  const wid = await panel.evaluate(async () => (await chrome.windows.getCurrent()).id);
  await site.bringToFront();
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  verify('désactivé par défaut: étoile masquée', await panel.isHidden('#btn-fav'));
  await panel.fill('#input', 'gr'); await panel.waitForTimeout(300);
  verify('   aucune suggestion', await panel.isHidden('#popup'));

  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { favorites: true }, favorites: { ...settings.favorites, smartEnter: false } } }); });
  await panel.waitForSelector('#btn-fav:not([hidden])');
  await panel.click('#btn-fav');
  await panel.waitForSelector('#btn-fav.on');
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get('favorites')).favorites);
  verify('étoile: page ajoutée', stored.length === 1 && stored[0].title === 'Grafana production');
  await sw.evaluate((b) => chrome.storage.local.get('favorites').then(({ favorites }) => chrome.storage.local.set({ favorites: [...favorites, { id: 'f2', title: 'Comptes rendus de réunion', url: `${b}/cr`, addedAt: 1, opens: 0, lastOpened: 0 }] })), base);

  // Suggestions : quelques lettres, sans lancer de chat.
  await panel.fill('#input', ''); await panel.type('#input', 'graf');
  await panel.waitForSelector('#popup .item');
  same('suggestions', await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent)), ['Grafana production', 'Aller sur le site « graf »', 'Rechercher « graf »']); same('   en-tête', await panel.textContent('#popup .head'), 'Favoris');
  const before = ctx.pages().length;
  await panel.press('#input', 'ArrowDown');
  verify('   après ↓: suggestion choisie', !!(await panel.$('#popup .item.sel')));
  await panel.press('#input', 'Enter');
  await ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await panel.waitForTimeout(500);
  const opened = ctx.pages().find((p) => p.url() === `${base}/graf` && p !== site);
  verify('panneau: ouvert dans un nouvel onglet', ctx.pages().length === before + 1 && !!opened, '| aucun appel au modèle', calls.length === 0, '| saisie vidée', (await panel.inputValue('#input')) === '');
  verify('   ouverture comptée', (await sw.evaluate(async () => (await chrome.storage.local.get('favorites')).favorites[0].opens)) === 1);

  // Échap écarte les suggestions pour ce chat ; Tab les fait revenir.
  await panel.fill('#input', ''); await panel.type('#input', 'graf'); await panel.waitForSelector('#popup .item');
  await panel.press('#input', 'Escape'); await panel.type('#input', 'i'); await panel.waitForTimeout(400);
  verify('Échap: plus de suggestions en tapant', await panel.isHidden('#popup'));
  await panel.press('#input', 'Tab'); await panel.waitForSelector('#popup .item', { timeout: 3000 }).catch(() => {});
  verify('   Tab: suggestions de retour', await panel.isVisible('#popup'), '| focus gardé', await panel.evaluate(() => document.activeElement.id === 'input'));
  await panel.type('#input', 'k'); await panel.waitForTimeout(400);
  verify('   puis proposées en tapant', await panel.isVisible('#popup'));
  // Historique (option) : les pages visitées s'ajoutent aux suggestions.
  const home = await ctx.newPage(); await home.goto(`${base}/`); await home.close(); await site.bringToFront();
  await panel.fill('#input', ''); await panel.type('#input', 'accu'); await panel.waitForTimeout(400);
  same('historique désactivé: seule la recherche', await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent)), ['Aller sur le site « accu »', 'Rechercher « accu »']);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { history: true, smartEnter: false } } }); });
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'accu'); await panel.waitForSelector('#popup .item:nth-child(3)').catch(() => {});
  same('historique activé', await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent)), ['Accueil', 'Aller sur le site « accu »', 'Rechercher « accu »']); same('   en-tête', await panel.textContent('#popup .head').catch(() => ''), 'Historique');

  // Favoris automatiques (option) : la suggestion ouverte est retenue pour ce qui a été tapé, puis proposée en tête.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, auto: true } } }); });
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'accu'); await panel.waitForSelector('#popup .item');
  const learnedTab = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await panel.press('#input', 'ArrowDown'); await panel.press('#input', 'Enter');
  await (await learnedTab)?.close();
  await panel.waitForFunction(async () => !!(await chrome.storage.local.get('shortcuts')).shortcuts, null, { timeout: 3000 }).catch(() => {});
  const learned = await panel.evaluate(async () => (await chrome.storage.local.get('shortcuts')).shortcuts || {});
  await panel.fill('#input', ''); await panel.type('#input', 'ac'); await panel.waitForSelector('#popup .item');
  const autoHead = await panel.textContent('#popup .head').catch(() => '');
  verify('favoris automatiques: appris', Object.values(learned).some((x) => x.keys?.accu === 1), '| en tête', /^Automatiques/.test(autoHead), JSON.stringify(autoHead));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, auto: false } }, shortcuts: {} }); });
  await panel.waitForTimeout(300);

  // Supprimer une suggestion (option) : croix au survol ou Maj+Suppr, puis confirmation.
  await panel.fill('#input', ''); await panel.type('#input', 'accu'); await panel.waitForSelector('#popup .item');
  verify('suppression désactivée: pas de croix', !(await panel.$('#popup .item .del')));
  await sw.evaluate(async (b) => {
    const { settings, favorites = [] } = await chrome.storage.local.get(['settings', 'favorites']);
    await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, remove: true } }, favorites: [...favorites, { id: 'z', title: 'Zeta temporaire', url: `${b}/zeta`, opens: 0 }] });
  }, base);
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'accu'); await panel.waitForSelector('#popup .item');
  await panel.press('#input', 'ArrowDown'); await panel.press('#input', 'Shift+Delete');
  await panel.waitForSelector('#popup .item.del-confirm');
  const ask = await panel.textContent('#popup .item.del-confirm');
  await panel.press('#input', 'Escape');
  const kept = !(await panel.$('#popup .item.del-confirm')) && await panel.isVisible('#popup');
  await panel.press('#input', 'Shift+Delete'); await panel.waitForSelector('#popup .item.del-confirm');
  await panel.click('#popup .item.del-confirm button.danger');
  let gone = false;
  for (let i = 0; i < 30 && !gone; i++) { gone = !(await sw.evaluate(async (u) => (await chrome.history.search({ text: '', startTime: 0, maxResults: 100 })).some((h) => h.url === u), `${base}/`)); if (!gone) await panel.waitForTimeout(100); }
  verify('historique: confirmation', /Supprimer « Accueil » de l'historique de Chrome/.test(ask), '| Échap annule', kept, '| supprimée de Chrome', gone);
  await panel.fill('#input', ''); await panel.type('#input', 'zeta'); await panel.waitForSelector('#popup .item .del', { state: 'attached' });
  await panel.hover('#popup .item'); await panel.screenshot({ path: shot('favorites-remove.png') });
  await panel.click('#popup .item .del'); await panel.waitForSelector('#popup .item.del-confirm');
  await panel.screenshot({ path: shot('favorites-remove-confirm.png') });
  await panel.press('#input', 'Enter');
  await panel.waitForFunction(async () => !((await chrome.storage.local.get('favorites')).favorites || []).some((f) => f.id === 'z'));
  verify('favori de Mia: supprimé après confirmation', true, '| aucun appel au modèle', calls.length === 0);
  // « Demander confirmation » décochée : la croix supprime aussitôt.
  await sw.evaluate(async (b) => {
    const { settings, favorites = [] } = await chrome.storage.local.get(['settings', 'favorites']);
    await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, confirmRemove: false } }, favorites: [...favorites, { id: 'y', title: 'Ypsilon temporaire', url: `${b}/ypsilon`, opens: 0 }] });
  }, base);
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'ypsi'); await panel.waitForSelector('#popup .item .del', { state: 'attached' });
  await panel.hover('#popup .item'); await panel.click('#popup .item .del');
  await panel.waitForFunction(async () => !((await chrome.storage.local.get('favorites')).favorites || []).some((f) => f.id === 'y'), null, { timeout: 3000 }).catch(() => {});
  const ypsiGone = await panel.evaluate(async () => !((await chrome.storage.local.get('favorites')).favorites || []).some((f) => f.id === 'y'));
  verify('sans confirmation: supprimé d’un clic', ypsiGone, '| pas de ligne de confirmation', !(await panel.$('#popup .item.del-confirm')));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, remove: false, confirmRemove: true } } }); });

  // Moteur par défaut : celui de Chrome (API search), nommé « Moteur de Chrome ».
  await panel.fill('#input', ''); await panel.type('#input', 'zzqx météo');
  await panel.waitForSelector('#popup .item');
  verify('moteur par défaut: Moteur de Chrome', (await panel.textContent('#popup')).includes('Moteur de Chrome'));
  // Favoris de Chrome cochés (réglage venu d'un autre ordinateur) sans l'autorisation ici : ligne pour la donner.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, chrome: true } } }); });
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'daily'); await panel.waitForSelector('#popup .item');
  verify('favoris Chrome sans autorisation: ligne « Autoriser »', (await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent))).includes('Autoriser les favoris de Chrome'));
  const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${ID}/options/options.html`);
  await opt.waitForFunction(() => !document.getElementById('fav-chrome-grant').hidden, null, { timeout: 3000 }).catch(() => {});
  verify('   réglages: bouton Autoriser affiché', await opt.evaluate(() => !document.getElementById('fav-chrome-grant').hidden));
  await opt.close(); await site.bringToFront();
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, chrome: false } } }); });
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'zzqxsite'); await panel.waitForSelector('#popup .item');
  verify('site jamais visité: « Aller sur le site » avant la recherche', JSON.stringify(await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent))) === JSON.stringify(['Aller sur le site « zzqxsite »', 'Rechercher « zzqxsite »']));
  // Entrée devine l'intention (smartEnter) : nom de favori → présélectionné ; mot inconnu → « Aller sur le site » ;
  // phrase → aucune ligne choisie (chat) ; ↑ sur la première ligne rend Entrée au chat.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, smartEnter: true } } }); });
  await panel.waitForTimeout(300);
  const selected = async (q) => { await panel.fill('#input', ''); await panel.type('#input', q); await panel.waitForSelector('#popup .item'); return panel.$eval('#popup', (p) => p.querySelector('.item.sel .t')?.textContent || null); };
  const favSel = await selected('graf'), siteSel = await selected('qontoz'), chatSel = await selected('quel temps fait il');
  await selected('graf'); await panel.press('#input', 'ArrowUp');
  const upSel = await panel.$eval('#popup', (p) => p.querySelector('.item.sel') ? 'choisie' : 'aucune');
  verify('Entrée devine: favori', favSel === 'Grafana production', '| mot inconnu', siteSel === 'Aller sur le site « qontoz »', '| phrase → chat', chatSel === null, '| ↑ rend au chat', upSel === 'aucune', JSON.stringify([favSel, siteSel, chatSel]));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, smartEnter: false } } }); });
  await panel.waitForTimeout(300);
  await panel.fill('#input', ''); await panel.type('#input', 'zzqx météo'); await panel.waitForSelector('#popup .item');
  await panel.press('#input', 'ArrowDown'); await panel.press('#input', 'Enter');
  let cTab = false;
  for (let i = 0; i < 50 && !cTab; i++) { cTab = await sw.evaluate(async () => (await chrome.tabs.query({})).some((t) => /zzqx/.test(t.pendingUrl || t.url)), null); if (!cTab) await new Promise((r) => setTimeout(r, 100)); }
  verify('   moteur de Chrome: recherche ouverte', cTab, '| aucun appel au modèle', calls.length === 0);
  await sw.evaluate(async () => { for (const t of await chrome.tabs.query({})) if (/zzqx/.test(t.pendingUrl || t.url)) await chrome.tabs.remove(t.id); });
  // Moteur choisi dans les réglages : Google (redirigé : rien ne sort).
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, engine: 'google' } } }); });
  await panel.waitForTimeout(300);
  // Recherche Google : dernière ligne de la liste, même sans favori correspondant.
  await panel.fill('#input', ''); await panel.type('#input', 'zzqx météo');
  await panel.waitForSelector('#popup .item');
  verify('google: seule ligne sans favori', JSON.stringify(await panel.$$eval('#popup .item .t', (e) => e.map((x) => x.textContent))) === '["Rechercher « zzqx météo »"]', '| pas d’en-tête', !(await panel.$('#popup .head')));
  await panel.press('#input', 'ArrowDown'); await panel.press('#input', 'Enter');
  const gUrl = 'https://www.google.com/search?q=zzqx%20m%C3%A9t%C3%A9o';
  let gTab = false;
  for (let i = 0; i < 50 && !gTab; i++) { gTab = await sw.evaluate(async (u) => (await chrome.tabs.query({})).some((t) => (t.pendingUrl || t.url) === u), gUrl); if (!gTab) await new Promise((r) => setTimeout(r, 100)); }
  verify('   recherche ouverte', gTab, '| aucun appel au modèle', calls.length === 0);

  // Sources à la carte : sans Google ni favoris de Mia, plus de ligne de recherche ni d'étoile.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { mia: false, google: false, engine: 'google' } } }); });
  await panel.waitForSelector('#btn-fav', { state: 'hidden' }).catch(() => {});
  await panel.fill('#input', ''); await panel.type('#input', 'graf'); await panel.waitForTimeout(400);
  verify('sources décochées: aucune suggestion', await panel.isHidden('#popup'), '| étoile masquée', await panel.isHidden('#btn-fav'));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { mia: true, google: true, engine: 'google' } } }); });
  await panel.waitForSelector('#btn-fav:not([hidden])');

  // Question restée sans réponse (crédit épuisé) : les suggestions restent proposées.
  failNext = true;
  await panel.fill('#input', ''); await panel.type('#input', 'graf');
  await panel.waitForSelector('#popup .item');
  await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant.error', { timeout: 5000 }).catch(() => {});
  verify('échec du modèle: erreur affichée', !!(await panel.$('.msg.assistant.error')));
  await panel.fill('#input', ''); await panel.type('#input', 'graf');
  await panel.waitForSelector('#popup .item', { timeout: 3000 }).catch(() => {});
  verify('   suggestions toujours proposées', await panel.isVisible('#popup'));

  // Entrée sans avoir choisi : la saisie part au chat comme une question.
  await panel.fill('#input', ''); await panel.type('#input', 'graf');
  await panel.waitForSelector('#popup .item');
  await panel.press('#input', 'Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.user').length === 2);
  for (let i = 0; i < 50 && calls.length < 1; i++) await new Promise((r) => setTimeout(r, 100));
  verify('Entrée sans choix: question envoyée au chat', calls.length === 1);
  await panel.waitForFunction(() => !document.querySelector('.msg.live, .typing'), null, { timeout: 3000 }).catch(() => {});
  await panel.fill('#input', ''); await panel.type('#input', 'graf'); await panel.waitForTimeout(400);
  verify('   conversation lancée: plus de suggestions', await panel.isHidden('#popup'));

  // Pleine page (nouvel onglet de Mia) : le favori s'ouvre dans l'onglet lui-même.
  const full = await ctx.newPage(); full.on('pageerror', (e) => errors.push(e.message));
  await full.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await full.waitForSelector('#model option', { state: 'attached' });
  verify('pleine page: pas d’étoile', await full.isHidden('#btn-fav'));
  await full.type('#input', 'compt');
  await full.waitForSelector('#popup .item');
  await full.press('#input', 'Tab');
  await full.waitForURL(`${base}/cr`, { timeout: 5000 }).catch(() => {});
  verify('   ouvert dans le même onglet', full.url() === `${base}/cr`);
  await full.goBack().catch(() => {});
  // Anciennes conversations (option, décochée par défaut) : titre ou contenu, Entrée rouvre la conversation.
  await sw.evaluate(() => chrome.storage.local.set({ conversations: [
    { id: 'c1', mode: 'global', title: 'Préparer la rétro', updatedAt: Date.now(), pageKeys: [], messages: [{ role: 'user', text: 'Liste les points de la rétrospective' }, { role: 'assistant', text: 'Voici les points : vélocité, kiwi bleu, revues.' }] },
    { id: 'c2', mode: 'global', title: 'Autre sujet', updatedAt: 1, pageKeys: [], messages: [{ role: 'user', text: 'Bonjour' }] },
  ] }));
  await full.waitForSelector('#input'); await full.fill('#input', ''); await full.type('#input', 'kiwi'); await full.waitForTimeout(400);
  verify('conversations désactivées par défaut', !(await full.$('#popup .item .t >> text=Préparer la rétro')));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, favorites: { ...settings.favorites, chats: true } } }); });
  await full.waitForTimeout(300);
  await full.fill('#input', ''); await full.type('#input', 'kiwi'); await full.waitForSelector('#popup .item');
  const conv = await full.$$eval('#popup .item', (e) => e.map((x) => [x.querySelector('.t').textContent, x.querySelector('small').textContent]));
  verify('conversation trouvée par son contenu:', JSON.stringify(conv), conv[0][0] === 'Préparer la rétro' && conv[0][1].includes('kiwi bleu'), '| en-tête', (await full.textContent('#popup .head')) === 'Conversations');
  await full.fill('#input', ''); await full.type('#input', 'rétro'); await full.waitForSelector('#popup .item');
  verify('   par son titre (accents ignorés):', (await full.textContent('#popup .item .t')) === 'Préparer la rétro');
  await full.press('#input', 'ArrowDown'); await full.press('#input', 'Enter');
  await full.waitForSelector('.msg.assistant', { timeout: 5000 }).catch(() => {});
  verify('   Entrée: conversation rouverte', (await full.$$eval('.msg', (e) => e.length)) === 2 && /kiwi bleu/.test(await full.textContent('.msg.assistant')), '| saisie vidée', (await full.inputValue('#input')) === '', '| aucun appel au modèle', calls.length === 1);
  await full.screenshot({ path: shot('favorites-chats.png') });
  await full.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await full.waitForSelector('#input'); await full.type('#input', 'gr'); await full.waitForSelector('#popup .item').catch(() => {});
  await full.screenshot({ path: shot('favorites-popup.png') });
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
