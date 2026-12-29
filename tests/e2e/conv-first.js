// Tout en conversation (expérimental) : désactivé par défaut ; activé, un lien collé, une tâche ou une réunion ouvre une
// conversation nourrie de son contenu, une seule par élément ; « Quoi de neuf ? » compare ; page protégée ; accueil.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, ID, tmp, shot, todayAgo, withTodayAgo } = require('../lib');

const calls = []; let version = 1;
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    if (req.url === '/v1/chat/completions') {
      calls.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'text/event-stream' });
      const text = `La spec décrit le **mode hors ligne**. On attend de vous une relecture d'ici vendredi.\n\n- [Détail](http://127.0.0.1:${server.address().port}/detail)\n- Suite possible : préparer une réponse.`;
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`); return res.end('data: [DONE]\n\n');
    }
    if (req.url.startsWith('/prive')) { res.writeHead(302, { location: '/login?next=prive' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<title>Spec hors ligne</title><h1>Spec</h1><p>MARQUEUR_SPEC ${req.url}</p><p>Statut : ${version === 1 ? 'brouillon' : 'validée'}</p>`);
  });
});
const last = () => { const c = calls.at(-1).messages.filter((m) => m.role === 'user').at(-1).content; return typeof c === 'string' ? c : c.map((p) => p.text || '').join('\n'); };
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('conv-first'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 470, height: 860 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw);
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  const watch = (p, n) => p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
  await sw.evaluate((b) => chrome.storage.local.set({
    settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock' }, features: { todo: true, services: false } },
    todos: [{ id: 't1', title: 'Relire la spec hors ligne', source: 'page', url: `${b}/tache`, priority: 'high', createdAt: 1 }, { id: 't2', title: 'Autre tâche', source: 'manuel', createdAt: 2 }],
    recMeetings: [{ id: 'm1', title: 'Rétro sprint', startedAt: todayAgo(3600000), status: 'done', durationSec: 600, segments: [{ t: 0, speaker: 'Alice', text: 'MARQUEUR_RETRO on migre.' }] }],
  }), base);
  const chat = `chrome-extension://${ID}/sidepanel/sidepanel.html`;
  const convs = () => sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations || []);
  const answered = (p, n) => p.waitForFunction((n) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === n, n, { timeout: 40000 });
  const send = async (p, t) => { await p.fill('#input', t); await p.press('#input', 'Enter'); };

  // Désactivé par défaut : l'adresse part telle quelle au modèle, la tâche n'est pas cliquable.
  const p = await ctx.newPage(); watch(p, 'chat');
  await p.goto(chat); await p.waitForSelector('.empty h2');
  check('désactivé : accueil habituel :', (await p.textContent('.empty h2')) !== 'De quoi parle-t-on ?');
  await send(p, `${base}/spec`); await answered(p, 1);
  check('désactivé : adresse envoyée telle quelle, pas de contexte :', !last().includes('MARQUEUR_SPEC') && await p.isHidden('#context'));
  const todo = await ctx.newPage(); watch(todo, 'todo'); await todo.goto(`chrome-extension://${ID}/todo/todo.html`); await todo.waitForSelector('.todo');
  check('désactivé : tâche non cliquable :', !(await todo.$('.title.talk')));

  // Réglages : case décochée, ses options n'apparaissent qu'avec elle.
  const o = await ctx.newPage(); watch(o, 'réglages'); await o.goto(`chrome-extension://${ID}/options/options.html#services`);
  await o.waitForSelector('#exp-conv-first', { state: 'visible' });
  check('réglages : décoché, options masquées :', !(await o.isChecked('#exp-conv-first')) && await o.isHidden('#conv-links'));
  check('réglages : mode de fonctionnement, avant les fonctions, changement annoncé :', await o.evaluate(() => document.querySelector('[data-tab="services"].tabpane .svc').matches('.svc-mode:has(#exp-conv-first)')) && await o.isVisible('.mode-what'));
  await o.check('#exp-conv-first'); await o.waitForSelector('#conv-links', { state: 'visible' });
  check('réglages : liens, tâches, réunions cochés, réponses non :', await o.isChecked('#conv-links') && await o.isChecked('#conv-todos') && await o.isChecked('#conv-meetings') && !(await o.isChecked('#conv-replies')));
  await o.locator('#conv-first-detail').scrollIntoViewIfNeeded(); await o.screenshot({ path: shot('conv-first-reglages.png') });
  await o.close();

  // Accueil : réunion et tâche pressante proposées.
  await p.goto(chat); await p.waitForSelector('.nt-talk .nt-todo');
  const rows = await p.$$eval('.nt-talk .nt-todo-title', (l) => l.map((x) => x.textContent));
  check('accueil : réunion récente et tâche prioritaire :', rows.includes('Rétro sprint') && rows.includes('Relire la spec hors ligne') && !rows.includes('Autre tâche'));
  await p.screenshot({ path: shot('conv-first-accueil-470.png') });

  // Case de la tâche : faite puis rouverte sur place, sans ouvrir de conversation.
  const isDone = (id) => sw.evaluate(async (id) => !!(await chrome.storage.local.get('todos')).todos.find((t) => t.id === id).done, id);
  const doneIs = async (id, want) => { for (let i = 0; i < 50 && await isDone(id) !== want; i++) await p.waitForTimeout(50); return await isDone(id) === want; };
  await p.click('.nt-task[data-id=t1] .nt-todo-check');
  check('accueil : tâche cochée :', await doneIs('t1', true) && await p.isVisible('.nt-task.done .nt-todo-undo') && !(await convs()).some((c) => c.contexts?.length));
  await p.click('.nt-task[data-id=t1] .nt-todo-undo');
  check('accueil : Annuler la rouvre :', await doneIs('t1', false));

  // Lien collé : lu, résumé, sans ouvrir la page.
  await send(p, `${base}/spec?utm_source=mail`); await answered(p, 1);
  check('lien : contenu lu et envoyé :', last().includes('MARQUEUR_SPEC') && last().includes('Imprègne-toi') && !last().includes("ce qu'on attend de moi"));
  check('lien : la page reste fermée :', !(await sw.evaluate(async () => (await chrome.tabs.query({})).some((t) => t.url.includes('/spec')))));
  await p.waitForSelector('#context .pin-text');
  check('lien : titre de la page partout :', (await p.textContent('#context .t')) === 'Spec hors ligne' && (await p.title()).startsWith('Spec hors ligne') && (await p.textContent('.msg.user .bubble')) === 'Parlons de cette page.');
  check('lien : pas de suites toutes faites :', !(await p.$('.ctx-next')));
  for (const w of [380, 470]) {
    await p.setViewportSize({ width: w, height: 860 });
    check(`${w} px : pas de débordement :`, !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.querySelector('#context .pin-row').getBoundingClientRect().height > 34)));
    await p.screenshot({ path: shot(`conv-first-lien-${w}.png`) });
  }

  // Quoi de neuf : comparé à la lecture précédente.
  version = 2;
  await p.click('#context .pin-text'); await answered(p, 2);
  check('quoi de neuf : lignes changées envoyées :', last().includes('<retire>\nStatut : brouillon') && last().includes('<ajoute>\nStatut : validée'));

  // Un autre lien dans la question : lu et ajouté à la conversation.
  await send(p, `Et par rapport à ${base}/autre ?`); await answered(p, 3);
  check('lien dans une question : lu, question gardée :', last().includes('MARQUEUR_SPEC /autre') && last().includes('Et par rapport à'));
  check('deux éléments rappelés :', (await p.textContent('#context .t')).startsWith('2 éléments'));
  await p.click('#context .pin-go');
  check('liste dépliée :', (await p.$$('#context .pin-list .pin-row')).length === 2);

  // Même lien depuis un nouvel onglet : la conversation est reprise, rien n'est renvoyé.
  const n = calls.length;
  const q = await ctx.newPage(); watch(q, 'chat 2'); await q.goto(chat); await q.waitForSelector('.nt-talk .nt-todo');
  await send(q, `${base}/spec#partie-2`); await q.waitForSelector('.msg.user');
  check('même lien : conversation reprise, sans nouvel appel :', (await q.$$('.msg.user')).length === 3 && calls.length === n);

  // Page qui demande une connexion : le modèle le sait, la conversation continue.
  await q.click('#btn-new'); await send(q, `${base}/prive`); await answered(q, 1);
  check('page protégée : dite au modèle, pas de faux contenu :', last().includes('demande de se connecter') && !last().includes('MARQUEUR_SPEC'));
  // ⌘/Ctrl + Entrée : ouvre vraiment la page.
  await q.click('#btn-new'); await q.fill('#input', `${base}/vraie`);
  await q.press('#input', 'Control+Enter'); await q.waitForURL(`${base}/vraie`);
  check('Ctrl + Entrée ouvre la page :', true);

  // Tâche : clic sur son titre, conversation dans un onglet, source lue, tâche en cours ; second clic : même onglet.
  await todo.bringToFront(); await todo.waitForSelector('.title.talk');
  const [t] = await Promise.all([ctx.waitForEvent('page'), todo.click('.title.talk:has-text("Relire")')]); watch(t, 'tâche');
  await answered(t, 1);
  check('tâche : fiche et source lues :', last().includes('identifiant t1') && last().includes('MARQUEUR_SPEC /tache'));
  check('tâche : suites proposées :', (await t.$$('.ctx-next button')).length === 2);
  check('tâche : passée en cours :', !!(await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((x) => x.id === 't1').doing)));
  const pages = ctx.pages().length;
  await todo.bringToFront(); await todo.waitForSelector('.treat:has-text("Reprendre")'); await todo.click('.title.talk:has-text("Relire")');
  await t.waitForFunction(() => !document.hidden);
  check('tâche : second clic, même onglet :', ctx.pages().length === pages && (await convs()).filter((c) => c.contexts?.[0].kind === 'todo').length === 1);
  await p.bringToFront(); await p.click('#btn-new'); await p.waitForSelector('.nt-talk .nt-todo');
  check('accueil : conversation de tâche à reprendre, avec sa case :', /à reprendre/.test(await p.textContent('.nt-task[data-id=t1]')));
  await p.click('.nt-task[data-id=t1] .nt-todo-check'); await doneIs('t1', true); await p.click('.nt-task[data-id=t1] .nt-todo-undo');
  check('accueil : rouverte, toujours en cours :', await doneIs('t1', false) && !!(await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((x) => x.id === 't1').doing)));
  await t.click('#context .pin-text:has-text("Marquer faite")'); await t.waitForSelector('#context .ctx-done');
  check('tâche : marquée faite depuis la conversation :', await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.find((x) => x.id === 't1').done));

  // Réunion : « Discuter » de l'enregistreur.
  const rec = await ctx.newPage(); watch(rec, 'enregistreur'); await rec.goto(`chrome-extension://${ID}/record/recorder.html?meeting=m1`);
  await rec.waitForSelector('#view-publish button.discuss');
  const [r] = await Promise.all([ctx.waitForEvent('page'), rec.click('#view-publish button.discuss')]); watch(r, 'réunion');
  await answered(r, 1);
  check('réunion : transcription lue, conversation retrouvable :', last().includes('MARQUEUR_RETRO') && (await convs()).some((c) => c.id === 'reunion-m1' && c.contexts[0].kind === 'meeting'));

  // Liens des réponses : page par défaut, conversation si l'option est cochée.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, convFirst: { replies: true } } }); });
  await r.waitForTimeout(300);
  const [d] = await Promise.all([ctx.waitForEvent('page'), r.click('.msg.assistant .body a')]); watch(d, 'réponse');
  await answered(d, 1);
  check('lien d’une réponse : conversation :', d.url().startsWith(chat) && last().includes('/detail'));

  await p.bringToFront(); await p.click('#btn-new'); await p.waitForSelector('.nt-talk .nt-todo');
  await p.setViewportSize({ width: 380, height: 700 }); await p.waitForTimeout(400);
  check('accueil 380 px : conversations à reprendre, sans défiler :', await p.evaluate(() => { const m = document.getElementById('messages'); return m.scrollHeight <= m.clientHeight + 1 && document.querySelector('.nt-talk').textContent.includes('à reprendre'); }));
  await p.screenshot({ path: shot('conv-first-accueil-380.png') });

  // En-tête : retour au mode Normal, puis au mode Conversation ; les autres pages de Mia suivent.
  const head = () => p.$$eval('#talk-mode button.on', (l) => l.map((b) => b.dataset.talk).join());
  const fits = () => p.evaluate(() => { const t = document.querySelector('header.topbar'); return t.scrollWidth <= t.clientWidth; });
  check('en-tête : mode Conversation affiché, « Global » seul masqué :', await head() === 'on' && await p.isHidden('#mode') && await fits());
  const meet = await ctx.newPage(); watch(meet, 'réunions'); await meet.goto(`chrome-extension://${ID}/meetings/meetings.html`); await meet.waitForSelector('#record', { state: 'visible' });
  await todo.waitForSelector('.title.talk');
  await p.bringToFront(); await p.click('#talk-mode [data-talk="off"]');
  await p.waitForFunction(() => document.querySelector('.empty h2')?.textContent === 'Que cherchez-vous ?');
  check('mode Normal : en-tête et accueil habituels :', await head() === 'off' && !(await p.$('.nt-talk')) && await fits());
  await todo.waitForFunction(() => document.querySelector('.todo') && !document.querySelector('.title.talk'));
  await meet.waitForSelector('#day', { state: 'visible' }); // même page dans Mia normale : jour par jour par défaut
  await send(p, `${base}/normal`); await answered(p, 1);
  check('mode Normal : adresse envoyée telle quelle :', !last().includes('MARQUEUR_SPEC'));
  await p.click('#btn-new'); await p.click('#talk-mode [data-talk="on"]'); await p.waitForSelector('.nt-talk .nt-todo');
  await todo.waitForSelector('.title.talk'); await meet.waitForSelector('#line-view', { state: 'visible' });
  check('retour au mode Conversation :', await head() === 'on');
  for (const w of [380, 470, 1100]) { await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(200); check(`en-tête ${w} px :`, await fits()); await p.screenshot({ path: shot(`conv-first-mode-${w}.png`) }); }

  // Panneau latéral : une icône à bascule.
  const win = await sw.evaluate(async () => (await chrome.windows.getCurrent()).id);
  const side = await ctx.newPage(); watch(side, 'panneau'); await side.setViewportSize({ width: 380, height: 700 });
  await side.goto(`${chat}?for=${win}`); await side.waitForSelector('#talk-mode [data-talk="on"].on');
  check('panneau : une seule icône, en-tête qui tient :', await side.isHidden('#talk-mode [data-talk="off"]') && await side.isVisible('#mode') && await side.evaluate(() => { const t = document.querySelector('header.topbar'); return t.scrollWidth <= t.clientWidth; }));
  await side.screenshot({ path: shot('conv-first-panneau-on.png') });
  await side.click('#talk-mode button.on'); await side.waitForFunction(() => document.querySelector('#talk-mode [data-talk="on"]').getAttribute('aria-pressed') === 'false');
  await side.screenshot({ path: shot('conv-first-panneau-off.png') });

  // Réglages : décoché, plus de choix dans l'en-tête ; recoché, mode Conversation.
  const o2 = await ctx.newPage(); watch(o2, 'réglages'); await o2.goto(`chrome-extension://${ID}/options/options.html#services`); await o2.waitForSelector('#conv-links', { state: 'visible' });
  await o2.uncheck('#exp-conv-first'); await side.waitForSelector('#talk-mode', { state: 'hidden' });
  await o2.check('#exp-conv-first'); await side.waitForSelector('#talk-mode [data-talk="on"].on');

  check('erreurs de page :', errors.length === 0 || console.log(errors));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
