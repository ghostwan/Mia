// Captures du README (docs/) : contenus fictifs, réponses du modèle simulées.
// Usage : cd tests && node tools/readme-shots.js <dossier de sortie> [dossier de l'extension, défaut : dist/Mia]
// L'extension visée est de préférence le zip distribué (sh release/build.sh) : identifiant fixe, assistant
// des outils. Captures en résolution 2x.
const { chromium } = require('playwright');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { tmp } = require('../lib');

const OUT = path.resolve(process.argv[2] || 'readme-shots');
const EXT = path.resolve(process.argv[3] || path.join(__dirname, '../../dist/Mia'));
fs.mkdirSync(OUT, { recursive: true });

// ---------- Pages fictives ----------
const ARTICLE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Compose : 5 astuces pour des listes fluides</title>
<style>body{margin:0;font:17px/1.65 Georgia,serif;color:#222;background:#fff}header{border-bottom:1px solid #eee;padding:14px 40px;font:600 15px system-ui;color:#0b6e4f}
main{max-width:680px;margin:36px auto;padding:0 24px}h1{font:700 34px/1.2 system-ui;margin:0 0 8px}.meta{font:14px system-ui;color:#777;margin-bottom:28px}
h2{font:700 21px system-ui;margin:28px 0 8px}code{background:#f3f3f3;padding:1px 5px;border-radius:4px;font-size:14px}</style></head>
<body><header>Le blog Android · blog.exemple.fr</header><main><h1>Jetpack Compose : 5 astuces pour des listes fluides</h1>
<div class="meta">Par Camille Martin · 12 min de lecture</div>
<p>Une <code>LazyColumn</code> qui saccade gâche une application. Voici ce que nous avons appris en optimisant un fil de 10 000 éléments.</p>
<h2>1. Donnez une clé stable à chaque élément</h2><p>Sans <code>key</code>, Compose ne sait pas qu'un élément a seulement bougé : il le recompose entièrement.</p>
<h2>2. Évitez les lambdas instables</h2><p>Une lambda qui capture un objet instable relance la recomposition de toute la ligne.</p>
<h2>3. Précalculez hors de la composition</h2><p>Formatage de dates, tri, filtres : dans le ViewModel, pas dans le Composable.</p>
<h2>4. Mesurez avec les Baseline Profiles</h2><p>Le premier défilement gagne jusqu'à 30 % de fluidité.</p>
<h2>5. Chargez les images à la bonne taille</h2><p>Une vignette de 64 dp n'a pas besoin d'une image de 4 000 pixels.</p></main></body></html>`;

const CONSOLE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Identifiants – Console Nuage</title>
<style>body{margin:0;font:14px system-ui;color:#202124;background:#f8f9fb}header{height:52px;background:#fff;border-bottom:1px solid #e3e3e3;display:flex;align-items:center;padding:0 20px;gap:14px;font-weight:600}
.badge{border:1px solid #ccd;border-radius:16px;padding:4px 12px;font-weight:500}.wrap{display:flex}nav{width:220px;padding:16px 10px}nav div{padding:9px 14px;border-radius:0 20px 20px 0;color:#444}
nav .on{background:#e8f0fe;color:#1a56c4;font-weight:600}main{flex:1;margin:16px;background:#fff;border-radius:12px;padding:24px 28px;min-height:560px}
h1{font-size:22px;font-weight:500;margin:0 0 18px}button{font:500 14px system-ui;border-radius:6px;padding:8px 16px;border:1px solid #c6c6c6;background:#fff;color:#1a56c4}
button.primary{background:#1a56c4;color:#fff;border-color:#1a56c4}table{width:100%;border-collapse:collapse;margin-top:22px}th,td{text-align:left;padding:10px;border-bottom:1px solid #eee}th{color:#555;font-weight:500}</style></head>
<body><header>Console Nuage <span class="badge">projet-synchro</span></header><div class="wrap"><nav><div>Présentation</div><div>Marque</div><div>Audience</div><div class="on">Identifiants</div><div>Accès aux données</div></nav>
<main><h1>Identifiants OAuth</h1><p>Créez un identifiant pour permettre à une application de se connecter à votre compte.</p>
<button class="primary">Créer un identifiant</button> <button>Supprimer</button>
<table><tr><th>Nom</th><th>Type</th><th>Créé le</th></tr><tr><td colspan="3" style="color:#888">Aucun identifiant pour l'instant</td></tr></table></main></div></body></html>`;

const pageHtml = (title, body, accent = '#6d3df5') => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title><style>
body{font:15px/1.5 system-ui;margin:0;padding:28px;background:#fbfaff;color:#1c1b22}h1{color:${accent};margin:0 0 16px;font-size:26px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.card{background:#fff;border:1px solid #e6e2f0;border-radius:12px;padding:14px}
.big{font-size:28px;font-weight:700;color:${accent}}label{display:block;margin:6px 0}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:8px;text-align:left}</style></head><body><h1>${title}</h1>${body}</body></html>`;
const PAGES = [
  { title: 'Week-end à Lisbonne', summary: 'Budget, réservations et liste à cocher', html: pageHtml('Week-end à Lisbonne', '<div class="grid"><div class="card">Budget<div class="big">640 €</div></div><div class="card">Nuits<div class="big">3</div></div><div class="card">Jours restants<div class="big">12</div></div></div><h3>À faire</h3><label><input type="checkbox" checked> Billets d’avion</label><label><input type="checkbox"> Hôtel à l’Alfama</label><label><input type="checkbox"> Réserver le tram 28</label>', '#e4572e') },
  { title: 'Comparatif casques audio', summary: 'Trois modèles comparés à partir des onglets ouverts', html: pageHtml('Comparatif casques audio', '<table><tr><th>Modèle</th><th>Autonomie</th><th>Réduction de bruit</th><th>Prix</th></tr><tr><td>Modèle A</td><td>30 h</td><td>Excellente</td><td>349 €</td></tr><tr><td>Modèle B</td><td>40 h</td><td>Bonne</td><td>249 €</td></tr><tr><td>Modèle C</td><td>24 h</td><td>Très bonne</td><td>299 €</td></tr></table>', '#0b6e4f') },
  { title: 'Suivi de la recette', summary: 'Tickets bloqués et prochaines étapes', html: pageHtml('Suivi de la recette', '<div class="grid"><div class="card">Terminés<div class="big">18</div></div><div class="card">En cours<div class="big">6</div></div><div class="card">Bloqués<div class="big">2</div></div></div><h3>Prochaines étapes</h3><label><input type="checkbox"> Valider le parcours de paiement</label><label><input type="checkbox"> Corriger le crash au démarrage</label>') },
];

// ---------- Modèle simulé ----------
const sse = (res, delta) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); res.end(); };
const call = (res, name, args) => sse(res, { tool_calls: [{ index: 0, id: `c-${name}-${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
const say = (res, text) => sse(res, { content: text });
const SUMMARY = `Voici l'essentiel de l'article :

1. **Clés stables** : donnez une \`key\` à chaque élément de la \`LazyColumn\`, sinon tout est recomposé.
2. **Lambdas stables** : une lambda qui capture un objet instable relance la recomposition de la ligne.
3. **Calculs hors composition** : dates, tris et filtres se préparent dans le ViewModel.
4. **Baseline Profiles** : jusqu'à 30 % de fluidité en plus au premier défilement.
5. **Images à la bonne taille** : inutile de charger 4 000 pixels pour une vignette.

À retenir : commencez par les clés, c'est le gain le plus simple.`;
const READING = `Cette semaine, vous avez lu **3 articles** sur Compose :

- **Lundi** · [5 astuces pour des listes fluides](https://blog.exemple.fr/compose-listes) : clés stables et Baseline Profiles.
- **Mercredi** · [Animations partagées](https://blog.exemple.fr/compose-animations) : transitions entre écrans en quelques lignes.
- **Jeudi** · [Tester ses Composables](https://blog.exemple.fr/compose-tests) : tests d'interface sans émulateur.

Vous en aviez aussi parlé dans la conversation « Migration vers Compose » de mardi.`;

function model(req, res, body) {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'claude-sonnet' }] })); }
  const j = JSON.parse(body);
  const user = [...j.messages].reverse().find((m) => m.role === 'user');
  const text = typeof user.content === 'string' ? user.content : user.content.map((p) => p.text || '').join(' ');
  const tools = j.messages.filter((m) => m.role === 'tool');
  if (/Résume/.test(text)) return say(res, SUMMARY);
  if (/lu cette semaine/.test(text)) {
    if (tools.length === 0) return call(res, 'search_history', { query: 'Compose' });
    if (tools.length === 1) return call(res, 'search_conversations', { query: 'Compose' });
    return say(res, READING);
  }
  if (/identifiant/.test(text)) {
    if (tools.length === 0) return call(res, 'page_elements', {});
    const ref = (tools[0].content.match(/\[([\d.]+)\][^\n]*Créer un identifiant/) || [])[1] || '1';
    return call(res, 'page_click', { ref });
  }
  return say(res, 'D’accord.');
}

(async () => {
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => body += c);
    req.on('end', () => {
      if (req.url.startsWith('/v1/')) return model(req, res, body);
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(req.url.startsWith('/console') ? CONSOLE : ARTICLE);
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('readme-shots'), {
    channel: 'chromium', headless: true, deviceScaleFactor: 2,
    // Pages fictives servies sous des noms de domaine plausibles (affichés dans les cartes de Mia).
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server',
      `--host-resolver-rules=MAP blog.exemple.fr 127.0.0.1:${server.address().port}, MAP console.nuage.exemple 127.0.0.1:${server.address().port}`],
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const ext = (p) => `chrome-extension://${id}/${p}`;
  const now = Date.now();
  await sw.evaluate(({ b, pages, now }) => chrome.storage.local.set({
    onboarding: { done: now },
    settings: {
      provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'claude-sonnet' },
      features: { todo: true, services: false }, experimental: { pageActions: true, dashboard: true, topics: true },
      usage: { meter: true }, userName: 'Camille',
    },
    pages: pages.map((p, i) => ({ ...p, id: `0000000${i}-0000-4000-8000-00000000000${i}`, createdAt: now - i * 86400000, updatedAt: now - i * 86400000 })),
    // To-do : une tâche de chaque sorte (en cours, épinglée, priorité haute ou basse, échéance) et des sources variées.
    // Tableau de bord : agenda du jour déjà lu (frais : pas de relecture) et fiche de préparation déjà rédigée.
    dashboardAgenda: (() => {
      const at = (h, m) => { const d = new Date(now); d.setHours(h, m, 0, 0); return d.getTime(); };
      const ev = (id, subject, h, m, dur, organizer, attendees, location) => ({ id, subject, start: at(h, m), end: at(h, m) + dur * 60000, organizer, attendees, self: 'Camille Martin', joinUrl: 'https://teams.microsoft.com/l/meetup-join/exemple', location, preview: '' });
      return { day: new Date(now).toDateString(), at: now, pick: 'auto', source: 'Google Agenda', events: [
        ev('e1', 'Daily de l’équipe mobile', 9, 30, 15, 'Camille Martin', ['Camille Martin', 'Paul Durand', 'Léa Bernard', 'Sarah Petit'], ''),
        ev('e2', 'Revue d’architecture : synchronisation hors ligne', 11, 0, 60, 'Léa Bernard', ['Camille Martin', 'Léa Bernard', 'Paul Durand', 'Hugo Leroy'], 'Salle Lovelace'),
        ev('e3', 'Point 1:1 avec Paul', 14, 0, 30, 'Camille Martin', ['Camille Martin', 'Paul Durand'], ''),
        ev('e4', 'Rétrospective du sprint 42', 16, 30, 60, 'Sarah Petit', ['Camille Martin', 'Paul Durand', 'Léa Bernard', 'Sarah Petit', 'Hugo Leroy'], 'Salle Turing'),
      ] };
    })(),
    dashboardPreps: { e2: { start: new Date(new Date(now).setHours(11, 0, 0, 0)).getTime(), subject: 'Revue d’architecture : synchronisation hors ligne', at: now, text: [
      '**Objectif**', 'Choisir comment l’appli Android synchronise les données hors ligne : file d’envoi locale (Room + WorkManager) ou synchronisation par différentiel côté serveur.', '',
      '**Ce qu’on sait déjà**',
      '- Option différentiel écartée pour la V1 : l’API ne fournit pas encore les horodatages par champ (page « ADR 012 », maj 09/12).',
      '- 02/12 (CR du point produit) : la saisie hors ligne doit tenir 48 h sans réseau, conflits résolus « dernier gagne ».',
      '- MOB-318 (Paul, en cours) : prototype de file d’envoi, 3 cas de conflit encore ouverts.',
      '- Léa (Teams, hier) : souhaite trancher aujourd’hui pour lancer le sprint 43.', '',
      '**À aborder**', '- Valider la file d’envoi pour la V1 et la règle de conflit.', '- Qui reprend les cas de conflit de MOB-318 ?', '- Date de la démo au produit.',
    ].join('\n') } },
    // Mes sujets : fiches fraîches (pas d'actualisation au chargement), états variés, attentes dans les deux sens.
    topicsLastRun: now,
    topics: (() => {
      const S = (source, depuis, extra = {}) => ({ source, depuis, ...extra });
      const topic = (id, name, keywords, people, data) => ({ id, name, keywords, people, createdAt: now - 20 * 86400000, updatedAt: now, fiche: { at: now - 3600000, data } });
      return [
        topic('s1', 'Synchronisation hors ligne', ['hors ligne', 'offline', 'MOB-318'], ['Léa Bernard', 'Paul Durand'], {
          etat: 'conception', resume: 'File d’envoi locale retenue pour la V1 ; trois cas de conflit restent à trancher avant le sprint 43.',
          attendu: [{ qui: 'Léa Bernard', quoi: 'Valider la règle de conflit « dernier gagne »', ...S('Teams', '15/12') }],
          j_attends: [{ qui: 'Paul Durand', quoi: 'Prototype de la file d’envoi (MOB-318)', ...S('Jira MOB-318', '14/12') }],
          avancement: [{ volet: 'Stockage local (Room)', niveau: 'fait', responsable: 'Paul Durand', source: 'Jira MOB-312' }, { volet: 'File d’envoi (WorkManager)', niveau: 'en cours', responsable: 'Paul Durand', source: 'Jira MOB-318' }, { volet: 'Résolution des conflits', niveau: 'à faire', responsable: 'Léa Bernard', source: 'Revue du 16/12', deduit: true }],
          decisions: [{ texte: 'Différentiel côté serveur reporté après la V1', date: '09/12', source: 'Confluence ADR 012' }],
          bloquants: [{ texte: 'Horodatages par champ absents de l’API', source: 'Confluence ADR 012' }],
          consulte: 'Jira, Confluence, Teams, réunions enregistrées',
        }),
        topic('s2', 'Refonte de l’écran d’accueil', ['accueil', 'home', 'MOB-290'], ['Sarah Petit', 'Hugo Leroy'], {
          etat: 'recette', resume: 'Nouvelle maquette en recette ; deux anomalies d’accessibilité à corriger avant livraison.',
          attendu: [], j_attends: [{ qui: 'Hugo Leroy', quoi: 'Correctifs d’accessibilité (contraste, TalkBack)', ...S('Jira MOB-301', '15/12') }],
          avancement: [{ volet: 'Maquettes', niveau: 'fait', responsable: 'Sarah Petit', source: 'Figma' }, { volet: 'Recette', niveau: 'en cours', responsable: 'Hugo Leroy', source: 'Jira MOB-301' }],
          decisions: [{ texte: 'Livraison prévue avec la version 4.12', date: '11/12', source: 'CR du point produit' }], bloquants: [], consulte: 'Jira, Confluence, réunions',
        }),
        topic('s3', 'Migration vers Kotlin 2.1', ['Kotlin 2.1', 'K2'], ['Paul Durand'], {
          etat: 'livré', resume: 'Migration terminée et livrée en 4.11 ; temps de compilation réduit de 18 %.',
          attendu: [], j_attends: [], avancement: [{ volet: 'Migration des modules', niveau: 'fait', responsable: 'Paul Durand', source: 'GitLab !842' }],
          decisions: [{ texte: 'Compilateur K2 activé sur tous les modules', date: '28/11', source: 'Daily' }], bloquants: [], consulte: 'GitLab, Jira',
        }),
      ];
    })(),
    todos: [
      { id: 't5', title: 'Répondre à Léa sur la date de release', done: false, createdAt: now - 1800000, source: 'teams', requester: 'Léa', doing: now - 600000, url: 'https://teams.microsoft.com/' },
      { id: 't2', title: 'Préparer la démo de vendredi', done: false, createdAt: now - 7200000, source: 'reunion', requester: 'Paul', pinned: now - 3000000 },
      { id: 't1', title: 'Relire la PR de migration Compose', done: false, createdAt: now - 3600000, source: 'jira', priority: 'high', due: new Date(now + 86400000).toISOString().slice(0, 10), url: 'https://jira.exemple.fr/browse/MOB-142' },
      { id: 't6', title: 'Valider les congés de Sarah', done: false, createdAt: now - 5000000, source: 'mail', requester: 'Sarah', due: new Date(now + 3 * 86400000).toISOString().slice(0, 10) },
      { id: 't4', title: 'Envoyer le compte rendu du point hebdo', done: false, createdAt: now - 5400000, source: 'reunion', priority: 'low' },
      { id: 't3', title: 'Réserver la salle pour la rétro', done: true, createdAt: now - 86400000, source: 'chat' },
    ],
  }), { b: base, pages: PAGES, now });
  for (const p of ctx.pages()) if (p.url().includes('welcome')) await p.close();

  // Page ramenée au premier plan avant la capture : sur le runner macOS de GitHub, une page d'une fenêtre en arrière-plan
  // (panneau simulé dans sa propre fenêtre) a déjà été capturée avec le contenu d'une autre.
  const shot = async (page, name) => { await page.bringToFront(); await page.waitForTimeout(150); return page.screenshot({ path: path.join(OUT, name) }); };
  // Composition : page du site à gauche, panneau de Mia à droite.
  // Capture du site, refaite si elle montre le fond mauve d'un assemblage (capture prise sur la mauvaise fenêtre).
  async function siteShot(page) {
    for (let i = 0; i < 3; i++) {
      const buf = await shot(page, '_site.png');
      const probe = await ctx.newPage();
      const corner = await probe.evaluate(async (src) => { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = 4; c.height = 4; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 4, 4, 0, 0, 4, 4); return [...g.getImageData(1, 1, 1, 1).data].slice(0, 3); }, `data:image/png;base64,${buf.toString('base64')}`);
      await probe.close();
      if (!(Math.abs(corner[0] - 0xdc) < 8 && Math.abs(corner[1] - 0xd8) < 8 && Math.abs(corner[2] - 0xe8) < 8)) return;
      console.warn('Capture du site prise sur la mauvaise fenêtre : nouvel essai');
      await page.waitForTimeout(800);
    }
    throw new Error('capture du site impossible (mauvaise fenêtre)');
  }

  async function compose(left, right, name) {
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1400, height: 800 });
    const img = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
    await page.setContent(`<body style="margin:0;background:#dcd8e8;display:flex;justify-content:center;align-items:center;height:100vh">
      <div style="display:flex;border-radius:12px;overflow:hidden;box-shadow:0 12px 40px rgba(40,20,90,.25)">
      <img src="${img(left)}" style="width:960px;height:760px;display:block"><img src="${img(right)}" style="width:400px;height:760px;display:block;border-left:1px solid #e6e2f0"></div></body>`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    await shot(page, name);
    await page.close();
  }

  // Panneau simulé dans une fenêtre à part (comme les tests) : l'onglet affiché de la fenêtre principale est la page.
  const site = await ctx.newPage();
  await site.setViewportSize({ width: 960, height: 760 });
  async function openPanel(winId, mode) {
    await ctx.addInitScript((w) => {
      if (!location.search.includes('sim')) return;
      chrome.tabs.getCurrent = async () => undefined;
      chrome.windows.getCurrent = async () => ({ id: w });
    }, winId);
    const [panel] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate((u) => chrome.windows.create({ url: u, type: 'popup', width: 400, height: 760 }), ext(`sidepanel/sidepanel.html?sim&m=${mode}`))]);
    await panel.setViewportSize({ width: 400, height: 760 });
    await panel.waitForSelector('#model option', { state: 'attached' });
    return panel;
  }
  const ask = async (panel, text, n) => {
    await panel.fill('#input', text); await panel.press('#input', 'Enter');
    await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    await panel.evaluate(() => document.activeElement?.blur());
  };
  const winOf = async (page) => (await sw.evaluate((u) => chrome.tabs.query({ url: u }), page.url()))[0].windowId;

  // 1. Chat de la page
  await site.goto('http://blog.exemple.fr/compose-listes');
  const panel = await openPanel(await winOf(site), 'page');
  await panel.click('#mode button[data-mode="page"]').catch(() => {});
  await ask(panel, 'Résume cette page en 5 points', 1);
  await siteShot(site); await shot(panel, '_panel.png');
  await compose(path.join(OUT, '_site.png'), path.join(OUT, '_panel.png'), 'chat-page.png');

  // 2. Chat global : historique et conversations
  await panel.click('#mode button[data-mode="global"]');
  await ask(panel, 'Qu’ai-je lu cette semaine sur Compose ?', 1);
  await shot(panel, 'chat-global.png');

  // 3. Skills
  await panel.click('#mode button[data-mode="page"]');
  await panel.fill('#input', '/');
  await panel.waitForSelector('#popup .item');
  await shot(panel, 'skills.png');
  await panel.fill('#input', '');

  // 4. Agir dans les pages : carte de validation d'un clic
  await site.goto('http://console.nuage.exemple/console');
  await panel.waitForTimeout(600);
  await panel.click('#btn-new');
  await panel.waitForTimeout(300);
  await panel.fill('#input', 'Crée un identifiant OAuth pour la synchronisation'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm');
  await panel.evaluate(() => document.activeElement?.blur());
  await siteShot(site); await shot(panel, '_panel.png');
  await compose(path.join(OUT, '_site.png'), path.join(OUT, '_panel.png'), 'page-actions.png');
  await panel.click('.confirm-bar button:not(.primary):not(.trust)');

  // 5. Assistant de premier lancement (étape du modèle, comme sur un Mac)
  const welcome = await ctx.newPage();
  await welcome.addInitScript(() => { Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'macOS' }) }); });
  await welcome.setViewportSize({ width: 720, height: 900 });
  await welcome.goto(ext('welcome/welcome.html'));
  await welcome.click('[data-step="intro"] [data-next]');
  // Première question : dépôt Mia existant ? Nouvelle installation, puis l'étape du modèle.
  await welcome.click('label.card:has(input[name=sync][value=none])');
  await welcome.click('[data-step="sync"] [data-next]');
  await welcome.click('label.card:has(input[value=copilot-cli])');
  await shot(welcome, 'welcome.png');

  // 6. Mes pages
  const gallery = await ctx.newPage();
  await gallery.setViewportSize({ width: 1100, height: 720 });
  await gallery.goto(ext('viewer/pages.html'));
  await gallery.waitForTimeout(1500);
  await shot(gallery, 'pages.png');

  // 7. Enregistreur de réunion
  const rec = await ctx.newPage();
  await rec.setViewportSize({ width: 1000, height: 760 });
  await rec.goto(ext(`record/recorder.html?title=${encodeURIComponent('Point hebdo de l’équipe')}&people=${encodeURIComponent('Camille\nPaul\nLéa\nSarah')}`));
  await rec.waitForTimeout(800);
  await shot(rec, 'recorder.png');

  // 8. Réglages : fonctions et services
  const opt = await ctx.newPage();
  await opt.setViewportSize({ width: 1000, height: 900 });
  await opt.goto(ext('options/options.html'));
  await opt.click('button[data-tab="services"]');
  await opt.waitForTimeout(400);
  await shot(opt, 'settings.png');

  // 9. To-do
  const todo = await ctx.newPage();
  await todo.setViewportSize({ width: 1000, height: 940 });
  await todo.goto(ext('todo/todo.html'));
  await todo.waitForTimeout(800);
  await shot(todo, 'todo.png');

  // 10. Tableau de bord : la journée, puis la fiche d'une réunion
  const dash = await ctx.newPage();
  await dash.setViewportSize({ width: 1100, height: 760 });
  // Horloge figée à 10 h 40 : la revue d'architecture de 11 h est imminente, quelle que soit l'heure de la capture.
  await dash.clock.setFixedTime(new Date(new Date(now).setHours(10, 40, 0, 0)));
  await dash.goto(ext('meetings/meetings.html?view=day'));
  await dash.waitForSelector('.event');
  await dash.waitForTimeout(800);
  await shot(dash, 'dashboard.png');
  await dash.goto(ext('meetings/meetings.html?event=e2'));
  await dash.waitForFunction(() => (document.getElementById('m-prep')?.dataset.text || '').length > 50);
  await dash.waitForTimeout(500);
  await shot(dash, 'meeting-prep.png');

  // 11. Mes sujets
  const topics = await ctx.newPage();
  await topics.setViewportSize({ width: 1100, height: 1100 });
  await topics.goto(ext('topics/topics.html'));
  await topics.waitForTimeout(1200);
  // Détails du premier sujet dépliés : avancement par volet, décisions, blocages.
  await topics.locator('details summary').first().click().catch(() => {});
  await topics.waitForTimeout(400);
  await shot(topics, 'topics.png');

  for (const f of ['_site.png', '_panel.png']) fs.unlinkSync(path.join(OUT, f));
  await ctx.close(); server.close();
  console.log(`Captures dans ${OUT}`);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
