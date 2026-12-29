// Mes sujets : un nom suffit à suivre un sujet ; une ligne par sujet (étape, une alerte au plus) ; un clic ouvre toujours la même
// conversation ; anciennes fiches détaillées lues et mises de côté ; mise à jour incrémentale ; page inactive tant que le réglage est décoché.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same, waitFor } = require('../lib');
const http = require('http');
const requests = [];
let answer = { etapes: ['Faisabilité', 'Conception', 'Implémentation', 'Recette', 'Livré'], etat: 'implémentation', resume: 'Le paiement avance.', bloquants: [],
  attendu: [{ qui: 'Sarah Petit', quoi: 'valider le design du bouton', depuis: '2026-11-20', source: 'réunion « Rétro »', url: 'mia-meeting:m1', deduit: true }] };
const textOf = (r) => r.messages.map((m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join(''))).join('\n');
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      const topic = /tu suis un sujet pour l'utilisateur/.test(textOf(requests.at(-1)));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: topic ? '```json\n' + JSON.stringify(answer) + '\n```' : 'Le paiement est en implémentation. Sarah attend votre avis.' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.statusCode = 404; res.end('nope');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('topics'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1100, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const set = (experimental) => sw.evaluate(([e, base]) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: base + '/v1' }, model: { custom: 'mock-1' }, experimental: { topics: e }, userName: 'Erwan' },
    recMeetings: [{ id: 'm1', title: 'Rétro', startedAt: Date.now() - 3 * 86400000, status: 'done', durationSec: 600,
      segments: [{ t: 3400, speaker: 'Sarah', text: 'Erwan, il faudra valider le design du bouton paiement un clic.' }] }],
  }), [experimental, base]);
  await set(false);
  const errors = [];
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/topics/topics.html`);
  await page.waitForSelector('#off:not([hidden])');
  verify('réglage décoché : page invitant à activer la fonction', /désactivé/.test(await page.textContent('#off')), '| boutons masqués', await page.isHidden('#add'));

  await set(true);
  await page.reload();
  await page.waitForSelector('#empty:not([hidden])');
  await page.fill('#f-name', 'Paiement en un clic'); // aucun sujet : le champ est déjà là
  await page.press('#f-name', 'Enter');
  const row = (name) => page.locator('.topic', { hasText: name });
  const pay = row('Paiement en un clic');
  await pay.locator('.topic-alert').waitFor({ timeout: 20000 });
  const first = textOf(requests[0]);
  verify('un nom suffit : passages de la réunion transmis', /Rétro/.test(first) || /rien dans les réunions/.test(first), '| 4 mois au premier passage', /premier passage/.test(first), '| lecture seule', /Lecture seule/.test(first));
  same('une ligne : étape et alerte', [await pay.locator('.topic-step').innerText(), await pay.locator('.topic-bar i.on').count(), (await pay.locator('.topic-alert').innerText()).replace(/\d+ j/, 'N j')], ['Implémentation', 3, 'Sarah vous attend · N j']);
  verify('déduit : à confirmer au survol, avec ce qui est attendu et la source', /valider le design du bouton[^]*Rétro[^]*À confirmer/.test(await pay.locator('.topic-alert').getAttribute('title')) && await pay.locator('.topic-alert.maybe').count() === 1);
  verify('rien de plus à l’écran : ni résumé, ni liste', !/avance|valider le design/.test(await page.locator('#topics').innerText()));

  // Un clic : la conversation du sujet, toujours la même.
  const [conv] = await Promise.all([ctx.waitForEvent('page'), pay.locator('.topic-go').click()]); conv.on('pageerror', (e) => errors.push(e.message));
  await conv.waitForSelector('.msg.assistant:not(.live) .actions', { timeout: 20000 });
  const asked = textOf(requests.at(-1));
  verify('conversation ouverte avec l’état du sujet', /Je suis ce sujet/.test(asked) && /valider le design du bouton/.test(asked) && /Mots-clés|Identifiant/.test(asked), '| outils de correction', requests.at(-1).tools?.some((t) => t.function.name === 'topic_fix'));
  verify('   rappelée en haut du fil, avec « Quoi de neuf ? »', /Paiement en un clic/.test(await conv.textContent('#context')) && await conv.locator('#context', { hasText: 'Quoi de neuf' }).count() === 1);
  await conv.screenshot({ path: shot('topics-conversation.png') });
  await conv.locator('#context .pin-text', { hasText: 'Quoi de neuf' }).click();
  await conv.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  verify('« Quoi de neuf ? » : cherche ce qui a changé', /ce qui est nouveau depuis notre dernier échange/.test(textOf(requests.at(-1))));
  const tabs = ctx.pages().length, sentSoFar = requests.length;
  await page.bringToFront(); await pay.locator('.topic-go').click();
  await conv.waitForFunction(() => document.visibilityState === 'visible');
  verify('second clic : la même conversation, sans rien redemander', ctx.pages().length === tabs && requests.length === sentSoFar);
  await conv.close(); await page.bringToFront();

  // « C'est fait » : l'alerte disparaît, « Annuler » la remet ; la marque est transmise à la mise à jour suivante.
  const menu = async (r, label) => { await r.hover(); await r.locator('.topic-more').click(); await page.locator('.topic-menu button', { hasText: label }).click(); };
  await menu(pay, 'C’est fait'); await pay.locator('.topic-alert').waitFor({ state: 'detached' });
  await page.click('.toast button'); await pay.locator('.topic-alert').waitFor();
  await menu(pay, 'C’est fait'); await pay.locator('.topic-alert').waitFor({ state: 'detached' });
  verify('« C’est fait » et « Annuler »', true);
  const updated = async () => { const n = requests.length; await menu(pay, 'Mettre à jour'); await waitFor(page, async (k) => !document.querySelector('.topic-step')?.textContent.endsWith('…') && (await chrome.storage.local.get('topics')).topics.some((t) => t.fiche?.at > k), Date.now() - 5000); return textOf(requests[n]); };
  const second = await updated();
  verify('mise à jour incrémentale : état précédent fourni', /<fiche_precedente à_jour_au=/.test(second) && /Le paiement avance/.test(second), '| point réglé transmis', /<deja_fait>[^]*Sarah Petit — valider le design/.test(second));
  verify('   toujours réglé à l’écran', await pay.locator('.topic-alert').count() === 0);

  // Correction depuis le chat.
  const tk = (name, args) => page.evaluate(async ([n, a]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const k = await getToolkit(await getSettings()); return { names: k.names.filter((x) => /^topic/.test(x)), out: n ? await k.run(n, a) : '' }; }, [name, args]);
  const topicsNow = () => sw.evaluate(async () => (await chrome.storage.local.get('topics')).topics);
  verify('outils des sujets proposés', (await tk()).names.sort().join() === 'topic_fix,topics_list');
  const tid = (await topicsNow())[0].id;
  await tk('topic_fix', { id: tid, etat: 'recette', mots_cles: 'bouton paiement, un clic', changes: [{ section: 'bloquants', action: 'add', item: { texte: 'Environnement de test en panne', depuis: '2026-12-01' } }], note: 'La recette a commencé' });
  await pay.locator('.topic-alert', { hasText: 'Bloqué' }).waitFor();
  same('topic_fix : étape, mots-clés et blocage', [await pay.locator('.topic-step').innerText(), (await topicsNow())[0].keywords, await pay.getAttribute('class')], ['Recette', 'bouton paiement, un clic', 'topic stop']);
  const third = await updated();
  verify('correction redonnée au modèle', /<corrections_utilisateur>[^]*La recette a commencé/.test(third) && /"etat":"Recette"/.test(third));

  // Fiche détaillée d'une version d'avant : lue telle quelle, puis mise de côté à la première mise à jour, et donnée à la conversation.
  const item = { source: 'Rétro', url: '', deduit: false };
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, name: `Sujet calme ${i + 1}`, createdAt: i, updatedAt: i, fiche: { at: Date.now(), data: { etat: 'conception', resume: '', attendu: [], j_attends: [], avancement: [], decisions: [], bloquants: [], consulte: '' } } }));
  await sw.evaluate(async ([more, x]) => { const { topics } = await chrome.storage.local.get('topics'); await chrome.storage.local.set({ topics: [...topics, ...more,
    { id: 'vieux', name: 'Ancien sujet', keywords: 'k', people: 'Bob', createdAt: 1, updatedAt: 1, fiche: { at: 1, data: { etat: 'bloqué', resume: 'r', attendu: [{ qui: 'Zoé', quoi: 'relire la spec', depuis: '2026-10-01', ...x }], j_attends: [{ qui: 'Bob', quoi: 'la réponse', depuis: '', ...x }], avancement: [{ volet: 'API', niveau: 'conception', responsable: 'Bob', ...x }], decisions: [{ texte: 'Pas de mode hors ligne', date: '2026-11-20', source: '', url: '' }], bloquants: [], consulte: 'x' } } },
    { id: 'fini', name: 'Sujet livré', createdAt: 1, updatedAt: 1, fiche: { at: 1, data: { etat: 'livré', resume: '', attendu: [], j_attends: [], avancement: [], decisions: [], bloquants: [], consulte: '' } } }] }); }, [many, item]);
  const old = row('Ancien sujet'); await old.waitFor();
  same('ancienne fiche : étape et attente', [await old.locator('.topic-step').innerText(), (await old.locator('.topic-alert').innerText()).split(' ·')[0]], ['Conception', 'Zoé vous attend']);
  verify('beaucoup de sujets : alertes en tête, huit calmes, le reste replié', /Ancien sujet/.test(await page.locator('.topic').first().innerText()) && await page.locator('.topic').count() === 9 && await page.locator('.topics-fold', { hasText: 'Voir les' }).count() === 2 && await row('Sujet livré').count() === 0);
  for (const w of [1100, 470, 380]) { await page.setViewportSize({ width: w, height: 900 }); verify(`${w} px : rien ne déborde`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.screenshot({ path: shot(`topics-${w}.png`) }); }
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.locator('.topics-fold', { hasText: 'autres' }).click(); await page.locator('.topics-fold', { hasText: 'terminés' }).click();
  verify('dépliés : tous les sujets', await row('Sujet calme').count() === 12 && await row('Sujet livré').count() === 1);
  await menu(old, 'Mettre à jour'); await waitFor(page, async () => (await chrome.storage.local.get('topics')).topics.find((t) => t.id === 'vieux').ancienne);
  const kept = (await topicsNow()).find((t) => t.id === 'vieux');
  verify('ancienne fiche détaillée mise de côté, rien de perdu', kept.ancienne.data.decisions[0].texte === 'Pas de mode hors ligne' && kept.fiche.data.decisions.length === 0 && kept.keywords === 'k');
  const block = await page.evaluate(async () => { const { loadContext } = await import('/lib/convcontext.js'); return (await loadContext({ kind: 'topic', ref: 'vieux', title: 'x' })).blocks; });
  verify('   donnée à la conversation comme ancienne', /Ancienne fiche détaillée/.test(block) && /Pas de mode hors ligne/.test(block));

  // Renommer, archiver.
  await menu(old, 'Renommer'); await page.waitForSelector('.topic-rename:focus'); await page.keyboard.type('Sujet renommé'); await page.keyboard.press('Enter'); await row('Sujet renommé').waitFor();
  await menu(row('Sujet renommé'), 'Archiver'); await waitFor(page, async () => (await chrome.storage.local.get('topics')).topics.find((t) => t.id === 'vieux').archived === true);
  // Profil personnel (réglage du suivi de sujets) : ses sujets, leurs étapes choisies au premier passage puis stables, aucun outil du travail.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, services: { ...settings.services, jira: { enabled: true, baseUrl: 'https://jira.test' } } } }); });
  const usage = async (v) => { const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message)); await o.goto(`chrome-extension://${ID}/options/options.html#functions/exp-topics`); await o.locator('#topics-cadre').selectOption(v); await waitFor(o, async (x) => (await chrome.storage.local.get('settings')).settings.topicsCadre === x, v); await o.close(); await page.bringToFront(); };
  await usage('perso'); await page.locator('.topics-other', { hasText: '1 sujet du travail' }).waitFor();
  verify('sujets d’avant gardés (sans usage connu), ceux du travail seulement dits', await row('Paiement en un clic').count() === 0 && await row('Sujet calme').count() > 0);
  answer = { etapes: ['Idée', 'Réservations', 'Préparatifs', 'En voyage', 'Terminé'], etat: 'Réservations', resume: '', attendu: [], bloquants: [] };
  let n = requests.length; await page.click('#add'); await page.fill('#f-name', 'Voyage au Portugal'); await page.press('#f-name', 'Enter');
  const trip = row('Voyage au Portugal'); await trip.locator('.topic-step', { hasText: 'Réservations' }).waitFor({ timeout: 20000 });
  same('étapes propres au sujet', [await trip.locator('.topic-bar i').count(), await trip.locator('.topic-bar i.on').count()], [5, 2]);
  verify('profil perso : dit au modèle, sans outil du travail', /sujet PERSONNEL/.test(textOf(requests[n])) && !requests[n].tools?.some((t) => /^(jira|confluence|tab_teams|web_)/.test(t.function.name)));
  await page.screenshot({ path: shot('topics-perso.png') });
  answer = { ...answer, etapes: ['A', 'B', 'C'], etat: 'préparatifs' }; n = requests.length; await menu(trip, 'Mettre à jour'); await trip.locator('.topic-step', { hasText: 'Préparatifs' }).waitFor({ timeout: 20000 });
  verify('étapes stables ensuite', !/"etapes"/.test(textOf(requests[n])) && await trip.locator('.topic-bar i').count() === 5);
  await page.locator('.topics-other button').click(); await row('Paiement en un clic').waitFor(); verify('« Les reprendre ici »', await page.locator('.topics-other').count() === 0);
  await usage('pro'); await page.locator('.topics-other', { hasText: '2 sujets personnels' }).waitFor(); await page.locator('.topics-other button').click(); await trip.waitFor(); verify('retour au travail', true);
  verify('renommé, puis archivé parmi les terminés', /\(2\)/.test(await page.locator('.topics-fold', { hasText: 'terminés' }).innerText()));
  const requestsBefore = requests.length;
  // Accès depuis le chat : bouton « Mes sujets » dans la barre, seulement quand la fonction est activée ; rien ne déborde.
  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#btn-record');
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...(settings?.experimental || {}), topics: false } } }); });
  await panel.reload(); await panel.waitForSelector('#btn-record');
  verify('bouton « Mes sujets » masqué quand la fonction est désactivée', await panel.isHidden('#btn-topics'));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, topics: true } } }); });
  await panel.reload(); await panel.waitForSelector('#btn-topics:not([hidden])', { timeout: 5000 }).catch(() => {});
  verify('bouton visible quand elle est activée', await panel.isVisible('#btn-topics') || await panel.locator('#btn-more').isVisible());
  for (const w of [380, 470]) {
    await panel.setViewportSize({ width: w, height: 700 });
    await panel.waitForTimeout(300);
    verify(`${w} px : barre sans débordement`, await panel.evaluate(() => { const t = document.querySelector('header.topbar'); return t.scrollWidth <= t.clientWidth + 1; }));
    await panel.locator('header.topbar').screenshot({ path: shot(`topics-topbar-${w}.png`) });
  }
  await panel.setViewportSize({ width: 470, height: 700 });
  await panel.waitForTimeout(300);
  if (await panel.isVisible('#btn-topics')) {
    await page.close(); // la page ouverte plus haut serait réutilisée : on vérifie l'ouverture d'un onglet neuf
    const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }), panel.click('#btn-topics')]);
    verify('le bouton ouvre la page « Mes sujets »', /topics\/topics\.html/.test(tab.url()));
  } else verify('bouton replié dans « … » à cette largeur', await panel.locator('#btn-more').isVisible());
  // Commande /sujets : ouvre la page sans passer par le modèle ; absente de la liste quand la fonction est désactivée.
  const listed = await panel.evaluate(async () => { const { getAllSkills } = await import('/lib/skills.js'); return (await getAllSkills()).some((x) => x.id === 'sujets'); });
  verify('/sujets proposée quand la fonction est activée', listed);
  for (const p of ctx.pages()) if (/topics\/topics\.html/.test(p.url())) await p.close();
  await panel.bringToFront();
  await panel.fill('#input', '/sujets');
  await panel.waitForTimeout(500);
  await panel.press('#input', 'Enter');
  // La liste proposée peut demander un second Entrée pour valider la commande choisie.
  await panel.waitForTimeout(500);
  if (await panel.inputValue('#input')) await panel.press('#input', 'Enter');
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && !ctx.pages().some((p) => /topics\/topics\.html/.test(p.url()))) await panel.waitForTimeout(100);
  const tab2 = ctx.pages().find((p) => /topics\/topics\.html/.test(p.url())) || { url: () => '' };
  verify('/sujets ouvre la page, sans message envoyé au modèle', /topics\/topics\.html/.test(tab2.url()) && requests.length === requestsBefore, `(${requests.length} requêtes)`);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, topics: false } } }); });
  verify('/sujets absente quand la fonction est désactivée', !(await panel.evaluate(async () => { const { getAllSkills } = await import('/lib/skills.js'); return (await getAllSkills()).some((x) => x.id === 'sujets'); })));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
