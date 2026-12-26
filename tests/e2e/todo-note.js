// Note de clôture d'une tâche : en la cochant (page to-do, accueil), on note ce qu'on a obtenu ou appris. La note reste
// sur la tâche (rien n'est ajouté à la mémoire, aucun appel au modèle). Mia reçoit les tâches proches de la demande en
// cours, avec leur état et leur note (prompt du chat), cherche dans les notes (todo_notes) ; todo_done accepte une note.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const http = require('http');
const requests = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const r = JSON.parse(body); requests.push(r);
      const text = 'Réponse.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.statusCode = 404; res.end('nope');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  const ctx = await chromium.launchPersistentContext(tmp('todo-note'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 470, height: 800 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  // Tâches à l'ancien format (sans champ note) : rien à migrer, le champ est facultatif.
  await sw.evaluate((base) => chrome.storage.local.set({ settings: { features: { todo: true, services: false }, newTabTodos: true, provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock-1' } },
    todos: [{ id: 't1', title: 'Faire valider le budget du projet Alpha', source: 'manuel', createdAt: Date.now() },
      { id: 't2', title: 'Relancer le fournisseur Zeta', source: 'manuel', priority: 'high', createdAt: Date.now() },
      { id: 't4', title: 'Préparer la démo du projet Gamma', source: 'manuel', due: '2031-01-15', createdAt: Date.now() },
      { id: 't3', title: 'Ancienne tâche faite', source: 'manuel', done: true, doneAt: Date.now(), createdAt: Date.now() }] }), base);
  const errors = [];
  const stored = (id) => sw.evaluate(async (id) => (await chrome.storage.local.get('todos')).todos.find((t) => t.id === id), id);
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/todo/todo.html`);
  await page.waitForSelector('.todo.done .note-add');
  verify('tâche faite sans note : « Ajouter une note »', true, '| pas sur les tâches ouvertes', (await page.$$('.note-add')).length === 1);

  // Cocher : la note s'ouvre, facultative ; Entrée la garde, Mia en retient l'essentiel.
  await page.click('.todo:has-text("budget du projet Alpha") input[type=checkbox]');
  await page.waitForSelector('.note-field');
  verify('cochée → champ de note ouvert, avec le focus', await page.evaluate(() => document.activeElement?.className === 'note-field'), '| tâche faite', (await stored('t1')).done === true);
  await page.keyboard.type('Validation par la direction financière (pas le comité produit), délai 5 jours.');
  await page.screenshot({ path: shot('todo-note-saisie-470.png') });
  await page.keyboard.press('Enter');
  await page.waitForSelector('.note-text');
  const t1 = await stored('t1');
  verify('note gardée sur la tâche', /direction financière/.test(t1.note) && t1.noteAt > 0, '| affichée', /direction financière/.test(await page.$eval('.note-text', (e) => e.textContent)));
  const mem = await sw.evaluate(async () => (await chrome.storage.local.get('memories')).memories || []);
  verify('rien ajouté à la mémoire', mem.length === 0, '| aucun appel au modèle', requests.length === 0);
  verify('sans débordement à 470 px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: shot('todo-note-470.png') });
  await page.setViewportSize({ width: 380, height: 800 });
  verify('sans débordement à 380 px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: shot('todo-note-380.png') });

  // Modifier la note : Échap renonce.
  await page.click('.note-text');
  await page.waitForSelector('.note-field');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.note-text');
  verify('Échap : note inchangée', /délai 5 jours/.test((await stored('t1')).note));

  // Accueil : « Note » à côté d'« Annuler » après avoir coché.
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await p.waitForSelector('.nt-todo[data-id=t2]');
  verify('accueil : « Note » masquée avant de cocher', !(await p.isVisible('.nt-todo[data-id=t2] .nt-todo-note')));
  await p.click('.nt-todo[data-id=t2] .nt-todo-check');
  await p.waitForSelector('.nt-todo.done[data-id=t2] .nt-todo-note', { state: 'visible' });
  verify('accueil : ligne sur une seule ligne avec Note et Annuler', await p.$eval('.nt-todo[data-id=t2]', (l) => l.getBoundingClientRect().height < 44 && l.scrollWidth <= l.clientWidth + 1));
  await p.click('.nt-todo[data-id=t2] .nt-todo-note');
  await p.keyboard.type('Zeta livre le 12, contact : service logistique');
  await p.screenshot({ path: shot('todo-note-accueil-470.png') });
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.querySelector('.nt-todo[data-id=t2] small')?.textContent === 'note gardée');
  for (let i = 0; i < 50 && !(await stored('t2')).note; i++) await p.waitForTimeout(50);
  verify('accueil : note gardée', /service logistique/.test((await stored('t2')).note) && (await stored('t2')).done === true);

  // Mia : la note revient quand la demande s'y rapporte, pas sinon ; outils todo_done (note) et todo_notes.
  const out = await p.evaluate(async () => {
    const { buildSystemPrompt } = await import('../lib/prompt.js');
    const { getSettings } = await import('../lib/storage.js');
    const { getToolkit } = await import('../lib/tools.js');
    const { renderTodosMarkdown, getTodos } = await import('../lib/todos.js');
    const s = await getSettings();
    const kit = await getToolkit(s, {});
    const sys = (ask) => buildSystemPrompt(s, { tools: kit.names, global: true, ask });
    const lie = await sys('Qui doit valider le budget du projet Alpha ?');
    const ouverte = await sys('Où en est la démo du projet Gamma ?');
    const sansNote = await sys('Que disait l’ancienne tâche faite ?');
    const loin = await sys('Résume-moi cette page sur les fleurs');
    const done = await kit.run('todo_done', { id: 't3', note: 'Le gabarit est dans le dossier partagé Modèles' });
    const has = (t) => /Tâches de la to-do de l'utilisateur qui semblent liées/.test(t);
    return { lie: has(lie) && /- faite le [^\n]*budget du projet Alpha[^\n]*direction financière/.test(lie) && !/Zeta livre/.test(lie), loin: has(loin),
      ouverte: /- à faire, échéance 2031-01-15 · « Préparer la démo du projet Gamma »/.test(ouverte), sansNote: /- faite le [^\n]*« Ancienne tâche faite »\n|- faite le [^\n]*« Ancienne tâche faite »$/.test(sansNote),
      sources: /todo_notes\)/.test(lie),
      done, found: await kit.run('todo_notes', { query: 'gabarit' }), none: await kit.run('todo_notes', { query: 'licorne' }), all: await kit.run('todo_notes', {}),
      md: renderTodosMarkdown(await getTodos()) };
  });
  verify('prompt : tâche faite et sa note jointes à une demande liée', out.lie, '| rien pour une demande sans rapport', !out.loin);
  verify('prompt : tâche ouverte avec son état', out.ouverte, '| tâche faite sans note', out.sansNote, '| notes citées parmi les sources de recherche', out.sources);
  verify('todo_done avec note', /note gardée/.test(out.done), '| todo_notes la retrouve', /dossier partagé Modèles/.test(out.found) && !/Zeta/.test(out.found));
  verify('todo_notes : rien sur un autre sujet', /Aucune note/.test(out.none), '| sans mots-clés : toutes', /Zeta livre/.test(out.all) && /direction financière/.test(out.all));
  verify('todo.md : note sous la tâche faite', /- \[x\] Relancer le fournisseur Zeta[^\n]*\n {2}- Note : Zeta livre le 12/.test(out.md));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
