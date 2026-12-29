// Tri des messages reçus (widget ```tri) : décisions proposées puis corrigées, validation en une fois (to-do sans modèle, le
// reste demandé à Mia), lignes sans décision gardées, état retrouvé à la réouverture, sans module to-do, 380 et 470 px.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

const TRI = { titre: 'À traiter', elements: [
  { de: 'Paul Durand', demande: 'Attend ton accord sur le devis du serveur de recette avant vendredi, voir https://piege.example/a', source: 'mail', date: new Date().toISOString().slice(0, 10), url: 'https://mail.example.com/1', decision: 'repondre' },
  { de: 'Une personne au nom vraiment très long de la direction technique', demande: 'Relire le plan de reprise', source: 'Teams', date: '2026-01-12', url: 'https://teams.example.com/2', decision: 'repondre' },
  { de: 'Léa', demande: 'Confirmer le dîner de samedi', source: 'WhatsApp', decision: 'rappel' },
  { de: 'Fournisseur', demande: 'Propose une démonstration', source: 'mail', decision: 'ignorer' },
  { de: 'Chloé', demande: 'Demande un avis sur la maquette', source: 'Teams' }] };
let turns = [], system = '', asked = '', calls = 0;
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    system = body.messages[0].content; asked = body.messages.at(-1).content; calls++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: turns.shift() ?? 'Entendu.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('triage'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const put = (more) => sw.evaluate((s) => chrome.storage.local.set({ settings: s, panelMode: 'global' }), { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, model: { custom: 'mock' }, features: { todo: false }, ...more });
    await put({});
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 900 });
    const open = async () => { await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' }); };
    const settle = (n) => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    const replies = () => p.locator('.msg.assistant:not(.live) .actions').count();
    const ask = async (text, ...then) => { const n = await replies(); turns = then; await p.fill('#input', text); await p.press('#input', 'Enter'); await settle(n + 1); };
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.widget, .widget *')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) && document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const reply = `Voici.\n\n\`\`\`tri\n${JSON.stringify(TRI)}\n\`\`\``;

    // ---- Réglage : décoché par défaut, la case s'enregistre.
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${id}/options/options.html#functions/exp-trial`);
    const box = opt.locator('#exp-trial'); await box.waitFor();
    verify('décoché par défaut, badge Expérimental :', !(await box.isChecked()) && await box.evaluate((x) => x.closest('label').querySelector('.badge')?.textContent === 'Expérimental'));
    await box.check();
    await waitFor(opt, async () => (await chrome.storage.local.get('settings')).settings.experimental?.triage === true);
    await opt.close();

    // ---- Sans module to-do : ni tâche ni rappel.
    await open();
    await ask('Qu’est-ce qui m’attend ?', reply);
    verify('consigne envoyée, sans to-do ni rappel :', system.includes('```tri') && !system.includes('todo, rappel, deleguer'));
    const w = p.locator('.msg.assistant:last-of-type .widget-triage');
    same('trois décisions par ligne', await w.locator('li').nth(0).locator('.w-decide').count(), 3);
    same('rappel proposé : à décider', await w.locator('li').nth(2).locator('[aria-pressed="true"]').count(), 0);

    // ---- Avec le module : cinq décisions, celles de Mia déjà posées.
    await put({ features: { todo: true }, experimental: { triage: true } });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).features.todo; });
    await ask('Encore', reply);
    const row = (i) => w.locator('li').nth(i);
    const chosen = () => w.locator('li').evaluateAll((all) => all.map((li) => li.querySelector('[aria-pressed="true"]')?.innerText || li.querySelector('.w-decided')?.innerText || ''));
    same('cinq décisions par ligne', await row(0).locator('.w-decide').count(), 5);
    same('décisions proposées', await chosen(), ['Répondre', 'Répondre', 'Rappel', 'Ignorer', '']);
    same('barre', [await w.locator('.w-hint').innerText(), await w.locator('.w-main').innerText()], ['1 à décider', 'Valider les 4 décisions']);
    same('lien du message', await row(0).locator('a.w-tool').getAttribute('href'), 'https://mail.example.com/1');
    verify('380 px : rien ne déborde :', await inside());
    await w.evaluate((m) => m.scrollIntoView()); await p.screenshot({ path: shot('triage-380.png') });

    // ---- Correction puis validation : la tâche s'ajoute, Mia reçoit le reste, la ligne sans décision reste.
    await row(1).locator('[title="To-do"]').click();
    same('décision corrigée', (await chosen())[1], 'To-do');
    let n = await replies(); let before = calls; turns = ['Brouillons prêts.'];
    await w.locator('.w-main').click();
    await settle(n + 1);
    const todos = () => sw.evaluate(async () => ((await chrome.storage.local.get('todos')).todos || []).map((t) => [t.title, t.source, t.url]));
    same('une tâche ajoutée', await todos(), [['Une personne au nom vraiment très long de la direction technique : Relire le plan de reprise', 'teams', 'https://teams.example.com/2']]);
    verify('demande : réponse et rappel seulement, sans adresse :', calls === before + 1 && asked.startsWith('Prépare un brouillon de réponse pour chacun :\n- Paul Durand') && asked.includes('Crée un rappel') && !asked.includes('piege') && !/plan de reprise|démonstration|Blocs interactifs/.test(asked), asked);

    // ---- Réouverture : lignes closes, la dernière se décide encore, sans appeler le modèle.
    await waitFor(p, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.some((c) => c.messages.some((m) => /"decision": "ignorer",\s*"fait": true/.test(m.text))));
    await p.reload(); await p.waitForSelector('#model option', { state: 'attached' });
    await p.waitForSelector('.widget-triage');
    const kept = p.locator('.widget-triage').last();
    same('quatre lignes closes', [await kept.locator('li.done').count(), await kept.locator('.w-count').innerText()], [4, '4 sur 5']);
    before = calls;
    await kept.locator('li').nth(4).locator('[title="Ignorer"]').click();
    await kept.locator('.w-main').click();
    await kept.locator('li.done').nth(4).waitFor();
    verify('tout traité, barre cachée, aucun appel au modèle :', calls === before && await kept.locator('.w-bar').isHidden());
    await ask('Merci');
    verify('Mia apprend l’état du tri :', asked.includes('Blocs interactifs') && asked.includes('Demande un avis sur la maquette (Teams) → Ignorer, validé'), asked);
    await p.setViewportSize({ width: 470, height: 900 });
    verify('470 px : rien ne déborde :', await inside());
    await ask('Encore une fois', reply);
    await p.emulateMedia({ colorScheme: 'dark' }); await w.evaluate((m) => m.scrollIntoView()); await p.screenshot({ path: shot('triage-470-sombre.png') });
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})();
