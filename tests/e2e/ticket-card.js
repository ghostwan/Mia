// Carte d'un ticket : sans service, ce que Mia a lu et ses boutons ; avec Jira, lecture en direct, changement de statut et
// assignation confirmés dans la carte, transition à formulaire renvoyée à Jira, erreurs dites ; merge request GitLab en lecture seule.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

const fence = (body) => `\`\`\`ticket\n${typeof body === 'string' ? body : JSON.stringify(body)}\n\`\`\``;
const SAID = { cle: 'PROJ-12', titre: 'Connexion lente depuis la mise à jour du serveur de recette', statut: 'À faire', porteur: 'Paul', priorite: 'Haute', echeance: '2026-01-16', url: 'https://jira.test/browse/PROJ-12',
  commentaire: { qui: 'Paul', date: '2026-01-12', texte: 'Reproduit en recette avec un compte neuf ; les journaux du serveur montrent plusieurs appels en double au premier lancement, je regarde pourquoi et je reviens vers vous.' }, actions: ['Passer en revue', 'Me l’assigner'] };
let base, turns = [], system = '', asked = '', down = false, refuse = false; const writes = [], reads = [];
const issue = { status: ['À faire', 'new'], assignee: { name: 'paul', displayName: 'Paul Durand' } };
const MOVES = [{ id: '11', name: 'Démarrer', to: { name: 'En cours', statusCategory: { key: 'indeterminate' } } }, { id: '21', name: 'Clore', to: { name: 'Terminé' }, fields: { resolution: { required: true, hasDefaultValue: false } } }];
const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x'); const path = decodeURIComponent(u.pathname);
    if (path === '/v1/models') return json({ data: [{ id: 'mock' }] });
    if (path === '/v1/chat/completions') {
      const b = JSON.parse(raw); system = b.messages[0].content; asked = b.messages.at(-1).content;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: turns.shift() ?? 'Entendu.' } }] })}\n\ndata: [DONE]\n\n`);
    }
    if (path === '/jira/rest/api/2/myself') return json({ name: 'lea', key: 'lea', displayName: 'Léa Martin' });
    // Comme Jira Cloud : un POST du navigateur sans l'origine du site est refusé, en texte brut annoncé comme du JSON.
    if (req.method === 'POST' && path.startsWith('/jira/') && (refuse || req.headers.origin !== base)) { res.writeHead(403, { 'content-type': 'application/json' }); return res.end('XSRF check failed'); }
    if (path === '/jira/rest/api/2/issue/PROJ-12/transitions') { writes.push(['transition', JSON.parse(raw)]); const m = MOVES.find((x) => x.id === JSON.parse(raw).transition.id); issue.status = [m.to.name, m.to.statusCategory.key]; res.writeHead(204); return res.end(); }
    if (path === '/jira/rest/api/2/issue/PROJ-12/assignee') { writes.push([req.method, JSON.parse(raw)]); issue.assignee = { name: 'lea', displayName: 'Léa Martin' }; res.writeHead(204); return res.end(); }
    if (path === '/jira/rest/api/2/issue/PROJ-12') {
      reads.push(req.url);
      if (down) return json({ errorMessages: ['Maintenance en cours'] }, 503);
      return json({ key: 'PROJ-12', fields: { summary: 'Connexion lente', status: { name: issue.status[0], statusCategory: { key: issue.status[1] } }, assignee: issue.assignee, priority: { name: 'Haute' }, duedate: '2026-01-16', comment: { comments: [{ author: { displayName: 'Zoé' }, created: '2026-01-02T09:00:00', body: 'Ancien' }, { author: { displayName: 'Paul Durand' }, created: '2026-01-12T09:00:00', body: 'Reproduit <b>en recette</b>' }] } }, transitions: MOVES });
    }
    if (path === '/api/v4/projects/mobile/app/merge_requests/42') return json({ iid: 42, title: 'Paiement en un clic', state: 'opened', draft: false, web_url: `${base}/mobile/app/-/merge_requests/42`, author: { name: 'Léa' }, reviewers: [{ name: 'Paul' }], head_pipeline: { status: 'failed' }, has_conflicts: true });
    if (path === '/api/v4/projects/mobile/app/merge_requests/42/notes') return json([{ system: true, body: 'a poussé' }, { system: false, body: 'Il manque un test', author: { name: 'Paul' }, created_at: '2026-01-10T08:00:00' }]);
    return json({ message: 'inconnu' }, 404);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('ticket-card'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const put = (more) => sw.evaluate(async (m) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, ...m }, panelMode: 'global' }); }, more);
    await put({ features: { todo: false, services: false }, provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } });
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 900 });
    const open = async () => { await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' }); };
    await open();
    const count = () => p.locator('.msg.assistant:not(.live) .actions').count();
    const settle = (n) => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    const ask = async (text, ...then) => { const n = await count(); turns = then; await p.fill('#input', text); await p.press('#input', 'Enter'); await settle(n + 1); };
    const card = p.locator('.msg.assistant').last().locator('.widget-ticket');
    const flat = async (sel) => (await card.locator(sel).innerText()).replace(/\s+/g, ' ').trim();
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.widget, .widget *')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) && document.documentElement.scrollWidth <= document.documentElement.clientWidth);

    await ask('Bonjour'); verify('aucun outil de travail : pas de consigne :', !system.includes('```ticket'));
    await put({ experimental: { signal: true } }); // un outil de travail, sans Jira ni GitLab
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).experimental.signal; });

    // Sans service : ce que Mia a lu, et ses boutons lui envoient la demande.
    await ask('Où en est PROJ-12 ?', fence(SAID));
    verify('consigne :', system.includes('```ticket') && !system.includes('l\'état en direct'));
    same('carte', [await flat('.w-head'), await flat('.w-facts').then((t) => t.replace(' 2026', ''))], ['PROJ-12 À faire', 'Paul · Haute · pour le 16 janv.']);
    same('rien n\'est lu sans service', reads.length, 0);
    verify('380 px : rien ne déborde :', await inside()); await p.screenshot({ path: shot('ticket-380.png') });
    let n = await count(); await card.locator('.w-moves button').first().click(); await settle(n + 1);
    same('bouton : demande à Mia', asked, 'PROJ-12 (« Connexion lente depuis la mise à jour du serveur de recette ») : Passer en revue.');

    // Jira activé : lecture en direct, écriture seulement après confirmation.
    await put({ services: { jira: { enabled: true, baseUrl: `${base}/jira` }, gitlab: { enabled: true, baseUrl: base, token: '', projects: '' } } });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).services.gitlab.enabled; });
    await ask('Et maintenant ?', fence({ cle: 'PROJ-12' }));
    await card.locator('.w-title').waitFor();
    verify('consigne avec service :', system.includes('{"cle":"PROJ-12"}') && system.includes('{"mr":42'));
    same('lu en direct', [await flat('.w-title'), await flat('.w-status'), await flat('.w-comment').then((t) => t.replace(' 2026', ''))], ['Connexion lente', 'À faire', 'Paul Durand, 12 janv. Reproduit <b>en recette</b>']);
    same('actions possibles', await card.locator('.w-moves .w-link').allInnerTexts().then((a) => a.map((x) => x.trim())), ['Démarrer', 'Clore', 'Me l’assigner']);
    same('formulaire obligatoire : dans Jira', await card.locator('a.w-link').getAttribute('href'), `${base}/jira/browse/PROJ-12`);
    await card.locator('button', { hasText: 'Démarrer' }).click();
    same('confirmation, rien d\'écrit', [await flat('.w-ask'), writes.length], ['Passer PROJ-12 de « À faire » à « En cours » dans Jira ?', 0]);
    await p.screenshot({ path: shot('ticket-confirmer-380.png') });
    await card.locator('button', { hasText: 'Annuler' }).click(); same('annulé', [await card.locator('.w-ask').count(), writes.length], [0, 0]);
    refuse = true;
    await card.locator('button', { hasText: 'Démarrer' }).click(); await card.locator('.w-main').click(); await card.locator('.w-problem').waitFor();
    same('refus : la raison de Jira', await card.locator('.w-problem').innerText(), 'Jira a répondu 403 (accès refusé) : XSRF check failed');
    refuse = false;
    await card.locator('button', { hasText: 'Démarrer' }).click(); await card.locator('.w-main').click();
    await p.waitForFunction(() => document.querySelector('.msg.assistant:last-of-type .w-status')?.textContent === 'En cours');
    await card.locator('button', { hasText: 'assigner' }).click(); same('à la place de qui', await flat('.w-ask'), 'Vous assigner PROJ-12 dans Jira, à la place de Paul Durand ?');
    await card.locator('.w-main').click();
    await p.waitForFunction(() => /Léa Martin/.test(document.querySelector('.msg.assistant:last-of-type .w-facts')?.textContent));
    same('écritures faites', writes, [['transition', { transition: { id: '11' } }], ['PUT', { name: 'lea' }]]);
    same('déjà à moi : plus proposé', await card.locator('button', { hasText: 'assigner' }).count(), 0);
    await waitFor(p, async () => JSON.stringify((await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations).includes('Léa Martin'));
    await ask('La merge request ?', fence({ mr: 42, projet: 'mobile/app' }));
    verify('Mia apprend le changement :', asked.includes('Blocs interactifs') && /PROJ-12\].*: Connexion lente \(En cours, Léa Martin/.test(asked), asked.slice(0, 400));

    // Merge request : lecture seule.
    await card.locator('.w-title').waitFor();
    same('merge request', [await flat('.w-head'), await flat('.w-facts'), await card.locator('.w-moves').count()], ['mobile/app !42 Ouverte', 'Léa · Relecture : Paul · Pipeline en échec · Conflits à résoudre', 0]);
    verify('380 px : rien ne déborde :', await inside());
    await p.setViewportSize({ width: 470, height: 1100 }); verify('470 px : rien ne déborde :', await inside()); await p.screenshot({ path: shot('ticket-470.png') });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: shot('ticket-sombre.png') }); await p.emulateMedia({ colorScheme: 'light' });

    // Service en panne : dit, et ce que Mia avait lu reste.
    down = true; const old = p.locator('.msg.assistant .widget-ticket').nth(1);
    await old.locator('[title="Relire maintenant"]').click(); await old.locator('.w-problem').waitFor();
    same('panne dite, carte gardée', [await old.locator('.w-problem').innerText(), await old.locator('.w-title').innerText()], ['Jira a répondu 503 : Maintenance en cours', 'Connexion lente']);
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})();
