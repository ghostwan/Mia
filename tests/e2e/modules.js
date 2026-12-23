// Modules de Mia : sans module (ou ancien « Mode Dia » activé), Mia est réduite au chat (onglet + plein écran)
// + skills + mémoire + enregistreur simple. Chaque module (to-do) et chaque service (Jira…) s'active dans les réglages.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, verify } = require('../lib');

const sse = (res, chunks) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
let lastTools = null; let lastSystem = '';
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c); req.on('end', () => {
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/v1/chat/completions') { const bd = JSON.parse(body); lastTools = (bd.tools || []).map((t) => t.function.name); lastSystem = (bd.messages.find((m) => m.role === 'system') || {}).content || ''; return sse(res, [{ choices: [{ delta: { content: 'Bonjour.' } }] }]); }
    if (req.url === '/v1/models') return json({ data: [{ id: 'mock-1' }] });
    json({});
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('dia'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  // Ancien Mode Dia activé (migré : aucun module), avec Jira configuré (pour prouver qu'il est bien masqué)
  await sw.evaluate((base) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: base + '/v1' }, model: { custom: 'mock-1' }, diaMode: true, services: { jira: { baseUrl: base + '/jira' } } } }), b);
  await new Promise((r) => setTimeout(r, 300));
  const errors = []; const panel = await ctx.newPage();
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await panel.waitForSelector('#model option', { state: 'attached' });

  const vis = (sel) => panel.isVisible(sel);
  verify('1. panneau sans module — plus de bouton Sprint:', !(await panel.$('#btn-sprint')), '| to-do caché:', !(await vis('#btn-todo')), '| enregistreur visible:', await vis('#btn-record'), '| plein écran présent:', !!(await panel.$('#btn-full')), '| skills (/):', await vis('#btn-skill'), '| mention (@):', await vis('#btn-mention'));

  await panel.fill('#input', 'Bonjour'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions');
  const dia = lastTools || [];
  verify('2. outils sans module: socle présent', ['read_tab', 'search_history', 'create_web_page', 'recorded_meetings_search', 'copy_to_clipboard'].every((n) => dia.includes(n)), '| aucun outil de service', !dia.some((n) => /^(jira|confluence|gitlab|datadog|bigquery|tempo|outlook|teams)_/.test(n)));
  verify('   onglets gardés:', dia.includes('list_tabs'), '| Jira masqué:', !dia.includes('jira_search'), '| to-do masquée:', !dia.includes('todo_add'), '| plus de module Sprint:', !dia.some((n) => n.startsWith('sprint')));
  verify('   actions navigateur:', ['open_tab', 'switch_tab', 'close_tab', 'set_tab_bar', 'reload_extension'].every((n) => dia.includes(n)));
  verify('   prompt générique — aucune idée préconçue:', /aucune idée préconçue/i.test(lastSystem), '| peut apprendre (tout domaine):', /apprends et appliques/i.test(lastSystem), '| pas d\'intégration pré-codée (Jira):', !/jira/i.test(lastSystem), '| aucun mot métier (sprint/équipe/jours-homme):', !/sprint|jours-homme|capacité|\béquipe\b/i.test(lastSystem), '| parle du navigateur:', /navigateur/i.test(lastSystem));

  // Page d'enregistrement
  const rec = await ctx.newPage(); const recErr = [];
  rec.on('pageerror', (e) => recErr.push(e.message));
  await rec.goto(`chrome-extension://${id}/record/recorder.html`); await rec.waitForSelector('#rec-start');
  verify('3. enregistreur: titre', /^✦ Mia — enregistrement/.test(await rec.textContent('h1')), '| bouton Enregistrer:', await rec.isVisible('#rec-start'), '| aucune erreur', !recErr.length, recErr);

  // Suggestion « à compléter » : pré-remplit la saisie sans envoyer.
  const panelS = await ctx.newPage();
  await panelS.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await panelS.waitForSelector('#model option', { state: 'attached' });
  const sent = lastTools; lastTools = null;
  await panelS.click('.suggest:has-text("Retrouver une page")');
  await panelS.waitForTimeout(300);
  verify('   suggestion à compléter: saisie pré-remplie', /consultée sur $/.test(await panelS.inputValue('#input')), '| rien envoyé', lastTools === null);
  lastTools = sent;

  // Réglages : seul le module to-do activé.
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  await opt.addStyleTag({ content: '.tabpane{display:block!important}' }).catch(() => {});
  verify('4. réglages: modules décochés', !(await opt.$('#feat-sprint')) && !(await opt.isChecked('#feat-todo')) && !(await opt.isChecked('#svc-jira')), '| plus de case Mode Dia', !(await opt.$('#dia-mode')));
  await opt.check('#feat-todo'); await opt.waitForTimeout(300);
  const ask = async () => {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
    await p.fill('#input', 'Bonjour'); await p.press('#input', 'Enter'); await p.waitForSelector('.msg.assistant:not(.live) .actions');
    return p;
  };
  let p = await ask();
  verify('   to-do seule — bouton to-do', await p.isVisible('#btn-todo'), '| outil todo_add', lastTools.includes('todo_add'), '| Jira masqué', !lastTools.includes('jira_search'));
  await opt.check('#svc-jira'); await opt.waitForTimeout(300);
  p = await ask();
  verify('5. tous les modules — Jira présent:', lastTools.includes('jira_search'), '| enregistreur toujours visible:', await p.isVisible('#btn-record'));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
