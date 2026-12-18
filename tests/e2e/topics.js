// Suivi de sujets : ajout d'un sujet → fiche construite à partir des réunions (faux modèle), vue d'ensemble « on m'attend /
// j'attends », mise à jour incrémentale (fiche précédente fournie), page désactivée tant que le réglage est décoché.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
const http = require('http');
const requests = [];
const fiche = (n) => JSON.stringify({ etat: 'implémentation', resume: `Le paiement avance (mise à jour ${n}).`,
  attendu: [{ qui: 'Sarah', quoi: 'valider le design du bouton', depuis: '2026-11-20', source: 'réunion « Rétro » 2026-11-20 56:40', url: 'mia-meeting:m1', deduit: true }],
  j_attends: [{ qui: 'Bob', quoi: 'la spec de l\'API', depuis: '2026-12-01', source: 'Teams 2026-12-01', url: 'https://teams.example/m/42' }],
  avancement: [{ volet: 'API', niveau: 'implémentation', responsable: 'Bob', source: 'Rétro' }, { volet: 'Écran', niveau: 'conception', responsable: 'Sarah' }],
  decisions: [{ texte: 'Pas de mode hors ligne', date: '2026-11-20', source: 'Rétro', url: 'javascript:alert(1)' }], bloquants: [], consulte: '1 réunion enregistrée, Confluence non configurée' });
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '```json\n' + fiche(requests.length) + '\n```' } }] })}\n\n`);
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
  console.log('réglage décoché : page invitant à activer la fonction', /expérimentale/.test(await page.textContent('#off')), '| boutons masqués', await page.isHidden('#add'));

  await set(true);
  await page.reload();
  await page.waitForSelector('#empty:not([hidden])');
  await page.click('#add');
  await page.fill('#f-name', 'Paiement en un clic');
  await page.fill('#f-keywords', 'bouton paiement, un clic');
  await page.click('#form button.primary');
  await page.waitForSelector('.topic .state', { timeout: 20000 });
  const first = requests[0].messages.map((m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join(''))).join('\n');
  console.log('1re fiche : passages de la réunion transmis au modèle', /Sarah : Erwan, il faudra valider le design du bouton/.test(first), '| première fiche sur 4 mois', /première fiche/.test(first));
  console.log('   état affiché', await page.textContent('.topic .state'), '| résumé', /Le paiement avance/.test(await page.textContent('.topic')));
  const ov = await page.textContent('#overview');
  console.log('vue d\'ensemble : on m\'attend (à confirmer) et j\'attends', /Sarah/.test(ov) && /valider le design/.test(ov) && /à confirmer/.test(ov) && /Bob/.test(ov) && /\d+ j/.test(ov));
  console.log('   avancement par volet', /API : implémentation/.test(await page.textContent('.topic')) && /Écran : conception/.test(await page.textContent('.topic')));
  const hrefs = await page.$$eval('#overview a.src', (as) => as.map((a) => a.href));
  console.log('liens vers les sources : réunion Mia → enregistreur, Teams → URL', hrefs.some((h) => /record\/recorder\.html\?meeting=m1$/.test(h)) && hrefs.includes('https://teams.example/m/42'));
  console.log('source masquée derrière une icône (texte au survol)', !/réunion « Rétro »/.test(ov) && await page.$eval('#overview a.src', (a) => /Rétro/.test(a.title)));
  await page.locator('#ov-attendu .reply').first().click();
  const pend = await sw.evaluate(async () => { for (let i = 0; i < 20; i++) { const { pending } = await chrome.storage.session.get('pending'); if (pending) return pending; await new Promise((r) => setTimeout(r, 100)); } return null; });
  console.log('« répondre » : chat ouvert avec la ligne et sa source, rien envoyé', !!pend && pend.autoSend === false && /Sarah m’attend : valider le design/.test(pend.text) && /Source : réunion « Rétro »/.test(pend.text) && /record\/recorder\.html\?meeting=m1/.test(pend.text) && /Aide-moi à répondre : $/.test(pend.text));
  console.log('pas de doublon : « On m\'attend » seulement dans la vue d\'ensemble', (await page.textContent('.topic')).includes('valider le design') === false);
  console.log('lien non http(s) écarté', await page.$$eval('.topic a.src', (as) => as.length) === 0);
  await page.screenshot({ path: shot('topics.png') });

  const stored = await sw.evaluate(() => chrome.storage.local.get('topics'));
  console.log('sujet enregistré (à synchroniser)', stored.topics.length === 1 && stored.topics[0].fiche.data.etat === 'implémentation');

  // Marquer fait : la ligne disparaît, « Annuler » la remet ; la marque est gardée (synchronisée avec le sujet).
  await page.locator('#ov-attends .done-btn').first().click();
  await page.waitForFunction(() => !/la spec de l'API/.test(document.querySelector('#ov-attends')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const marked = await sw.evaluate(async () => (await chrome.storage.local.get('topics')).topics[0].done || []);
  console.log('marquer fait : ligne retirée, marque enregistrée', !/la spec de l'API/.test(await page.textContent('#ov-attends')) && marked.length === 1 && marked[0].kind === 'j_attends', '| message « Annuler »', await page.isVisible('.toast'));
  await page.screenshot({ path: shot('topics-done.png') });
  await page.click('.toast button');
  await page.waitForFunction(() => /la spec de l'API/.test(document.querySelector('#ov-attends')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  console.log('« Annuler » : ligne revenue', /la spec de l'API/.test(await page.textContent('#ov-attends')));
  await page.locator('#ov-attends .done-btn').first().click();
  await page.waitForFunction(() => !/la spec de l'API/.test(document.querySelector('#ov-attends')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});

  // Mise à jour : la fiche précédente est donnée, la recherche se limite à la période récente.
  await page.click('.topic-actions button:has-text("Actualiser")');
  await page.waitForFunction(() => /mise à jour 2/.test(document.querySelector('.topic')?.textContent || ''), null, { timeout: 20000 });
  const second = requests[1].messages.map((m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join(''))).join('\n');
  console.log('mise à jour incrémentale : fiche précédente fournie', /<fiche_precedente à_jour_au=/.test(second) && /Le paiement avance \(mise à jour 1\)/.test(second));
  console.log('marque gardée à l\'actualisation : transmise au modèle, ligne toujours masquée', /<deja_fait>[^]*Bob — la spec de l'API/.test(second) && !/la spec de l'API[^]*<\/fiche_precedente>/.test(second.split('<deja_fait>')[0].split('<fiche_precedente')[1] || '') && !/la spec de l'API/.test(await page.textContent('#ov-attends')));
  console.log('   consigne : sources, « à confirmer », lecture seule', /deduit=true/.test(second) && /Lecture seule/.test(second));

  // Correction depuis le chat : topics_list numérote la fiche visible, topic_fix corrige et retient la correction.
  const tk = (name, args) => page.evaluate(async ([n, a]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const k = await getToolkit(await getSettings()); return { names: k.names.filter((x) => /^topic/.test(x)), out: n ? await k.run(n, a) : '' }; }, [name, args]);
  console.log('outils des sujets proposés', (await tk()).names.sort().join() === 'topic_fix,topics_list');
  const fiches = (await tk('topics_list', {})).out;
  const tid = (await sw.evaluate(async () => (await chrome.storage.local.get('topics')).topics[0].id));
  console.log('topics_list : fiche numérotée, sans la ligne marquée faite', /On l'attend \(attendu\) :\n  1\. Sarah — valider le design du bouton/.test(fiches) && !/la spec de l'API/.test(fiches) && /Avancement \(avancement\) :\n  1\. API : implémentation/.test(fiches));
  const fixed = (await tk('topic_fix', { id: tid, etat: 'recette', changes: [{ section: 'attendu', action: 'remove', index: 1 }, { section: 'avancement', action: 'edit', index: 2, item: { niveau: 'implémentation' } }, { section: 'decisions', action: 'add', item: { texte: 'Lancement en janvier', date: '2026-12-16' } }], note: 'Sarah a déjà validé le design' })).out;
  const after = (await sw.evaluate(async () => (await chrome.storage.local.get('topics')).topics[0]));
  console.log('topic_fix : état, retrait, correction, ajout', /corrigée/.test(fixed) && after.fiche.data.etat === 'recette' && !after.fiche.data.attendu.length
    && after.fiche.data.avancement[1].niveau === 'implémentation' && after.fiche.data.decisions.some((d) => d.texte === 'Lancement en janvier') && after.fiche.data.j_attends.length === 1,
    '| correction retenue', after.corrections?.[0]?.text === 'Sarah a déjà validé le design');
  await page.click('.topic-actions button:has-text("Actualiser")');
  await page.waitForFunction(() => /mise à jour 3/.test(document.querySelector('.topic')?.textContent || ''), null, { timeout: 20000 });
  const third = requests[2].messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  console.log('actualisation : correction redonnée au modèle', /<corrections_utilisateur>[^]*Sarah a déjà validé le design/.test(third) && /"etat":"recette"/.test(third));

  // Archivage : exclu de la vue d'ensemble.
  await page.click('.topic-actions button[title^="Archiver"]');
  await page.waitForSelector('#overview[hidden]', { state: 'attached' });
  console.log('sujet archivé : retiré de la vue d\'ensemble', await page.isHidden('#overview'));
  const requestsBefore = requests.length;
  // Accès depuis le chat : bouton « Mes sujets » dans la barre, seulement quand la fonction est activée ; rien ne déborde.
  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#btn-record');
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...(settings?.experimental || {}), topics: false } } }); });
  await panel.reload(); await panel.waitForSelector('#btn-record');
  console.log('bouton « Mes sujets » masqué quand la fonction est désactivée', await panel.isHidden('#btn-topics'));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, topics: true } } }); });
  await panel.reload(); await panel.waitForSelector('#btn-topics:not([hidden])', { timeout: 5000 }).catch(() => {});
  console.log('bouton visible quand elle est activée', await panel.isVisible('#btn-topics') || await panel.locator('#btn-more').isVisible());
  for (const w of [380, 470]) {
    await panel.setViewportSize({ width: w, height: 700 });
    await panel.waitForTimeout(300);
    console.log(`${w} px : barre sans débordement`, await panel.evaluate(() => { const t = document.querySelector('header.topbar'); return t.scrollWidth <= t.clientWidth + 1; }));
    await panel.locator('header.topbar').screenshot({ path: shot(`topics-topbar-${w}.png`) });
  }
  await panel.setViewportSize({ width: 470, height: 700 });
  await panel.waitForTimeout(300);
  if (await panel.isVisible('#btn-topics')) {
    await page.close(); // la page ouverte plus haut serait réutilisée : on vérifie l'ouverture d'un onglet neuf
    const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }), panel.click('#btn-topics')]);
    console.log('le bouton ouvre la page « Mes sujets »', /topics\/topics\.html/.test(tab.url()));
  } else console.log('bouton replié dans « … » à cette largeur', await panel.locator('#btn-more').isVisible());
  // Commande /sujets : ouvre la page sans passer par le modèle ; absente de la liste quand la fonction est désactivée.
  const listed = await panel.evaluate(async () => { const { getAllSkills } = await import('/lib/skills.js'); return (await getAllSkills()).some((x) => x.id === 'sujets'); });
  console.log('/sujets proposée quand la fonction est activée', listed);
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
  console.log('/sujets ouvre la page, sans message envoyé au modèle', /topics\/topics\.html/.test(tab2.url()) && requests.length === requestsBefore, `(${requests.length} requêtes)`);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, topics: false } } }); });
  console.log('/sujets absente quand la fonction est désactivée', !(await panel.evaluate(async () => { const { getAllSkills } = await import('/lib/skills.js'); return (await getAllSkills()).some((x) => x.id === 'sujets'); })));
  console.log('erreurs de page:', errors.length ? errors : 'aucune');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
