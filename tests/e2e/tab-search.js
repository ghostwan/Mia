// Recherche dans une application web ouverte (faux Outlook en React-like) + lecture des cadres.
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const APP = `<title>Courrier – Outlook</title><div role="search"><input id="topSearchInput" aria-label="Rechercher"></div><main id="list">Boîte de réception\nMail du jour : réunion à 14 h</main><iframe src="/frame"></iframe><script>
const MAILS = ['Budget 2027 — de Paul Martin — validé par la direction le 3 novembre', 'Budget formation — de Sarah — en attente', 'Planning des congés — de Camille'];
let typed = '';
const input = document.getElementById('topSearchInput');
// comme React : la valeur n'est prise en compte que par l'événement de saisie, la recherche par la touche Entrée
input.addEventListener('input', (e) => { typed = e.target.value; });
input.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); setTimeout(() => { const r = MAILS.filter((m) => m.toLowerCase().includes(typed.toLowerCase())); document.getElementById('list').innerText = 'Résultats pour ' + typed + '\\n' + (r.join('\\n') || 'Aucun résultat'); history.pushState({}, '', '/mail/search?q=' + encodeURIComponent(typed)); }, 900); });
</script>`;
const calls = [];
const sse = (res, deltas) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const d of deltas) res.write(`data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`); res.end('data: [DONE]\n\n'); };
const srv = http.createServer((q, r) => { let b = ''; q.on('data', (c) => b += c); q.on('end', () => {
  if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[{"id":"mock"}]}'); }
  if (q.url.endsWith('/chat/completions')) { calls.push(JSON.parse(b)); return sse(r, [{ content: 'ok' }]); }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  r.end(q.url === '/frame' ? '<p>' + 'Conversation Teams intégrée : Léa confirme la livraison jeudi. '.repeat(6) + '</p>' : q.url === '/plain' ? '<title>Sans recherche</title><p>rien</p>' : APP); }); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('ts'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const app = await ctx.newPage(); await app.goto(`${base}/mail/`); const plain = await ctx.newPage(); await plain.goto(`${base}/plain`);
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`); // l'onglet de l'appli reste en arrière-plan
  const tool = (name, args) => ext.evaluate(async ([name, args, url]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const [tab] = await chrome.tabs.query({ url }); const kit = await getToolkit(await getSettings(), {}); return kit.run(name, { ...args, tab_id: tab.id }); }, [name, args, `${base}${name === 'x' ? '' : ''}/*`]);
  const run = (name, args, url) => ext.evaluate(async ([name, args, url]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const tab = (await chrome.tabs.query({})).find((t) => t.url === url); const kit = await getToolkit(await getSettings(), {}); return kit.run(name, { ...args, tab_id: tab.id }); }, [name, args, url]);
  verify('1. read_tab lit aussi le cadre:', /Léa confirme/.test(await run('read_tab', {}, `${base}/mail/`)));
  const t0 = Date.now(); const out = await run('tab_search', { query: 'budget' }, `${base}/mail/`);
  same('2. tab_search (onglet en arrière-plan)', out.replace(base, ''), /^Résultats affichés dans l'onglet « Courrier – Outlook » \(\/mail\/search\?q=budget\) pour « budget » :\s+Résultats pour budget\nBudget 2027 — de Paul Martin[^\n]*\nBudget formation — de Sarah/); verify('   sans attendre inutilement', Date.now() - t0 < 15000);
  same('   onglet sur les résultats', app.url().replace(base, ''), '/mail/search?q=budget');
  verify('3. sans résultat:', /Aucun résultat/.test(await run('tab_search', { query: 'licorne' }, app.url())));
  same('4. page sans champ', await run('tab_search', { query: 'x' }, `${base}/plain`), /^Champ de recherche introuvable dans cette page/);
  const sys = await ext.evaluate(async () => { const { buildSystemPrompt } = await import('/lib/prompt.js'); const { getSettings } = await import('/lib/storage.js'); const { getToolkit } = await import('/lib/tools.js'); const s0 = await getSettings(); const s = { ...s0, features: { todo: true, services: true } }; const kit = await getToolkit(s, {}); const tabs = [{ id: 7, title: 'Courrier – Outlook', url: 'https://outlook.office.com/mail/' }, { id: 8, title: 'Wiki', url: 'https://w' }]; return [await buildSystemPrompt(s, { tabs, activeTabId: 7, tools: kit.names }), await buildSystemPrompt(s, { tabs, tools: [...kit.names, 'outlook_search'] })].map((p) => (p.match(/Applications web ouvertes[^\n]*/) || [''])[0]); });
  verify('5. consigne sans Microsoft 365 : onglets en relais, sans citer Work IQ (coupé avec Outlook et Teams)', /tu n'as pas d'accès direct : passe par ces onglets/.test(sys[0]) && !/Work IQ/.test(sys[0]), '| avec Microsoft 365 connecté : pas besoin', !/passe par ces onglets/.test(sys[1]));
  // Copilot CLI : Work IQ d'abord, onglets en repli ; la fiche de préparation reçoit tab_search.
  const cli = await ext.evaluate(async () => { const { buildSystemPrompt } = await import('/lib/prompt.js'); const { getSettings } = await import('/lib/storage.js'); const { getToolkit } = await import('/lib/tools.js'); const { readTools } = await import('/lib/dashboard.js'); const s0 = await getSettings(); const s = { ...s0, provider: 'copilot-cli', features: { todo: true, services: true }, services: { ...s0.services, m365: { ...s0.services.m365, enabled: true } } }; const kit = await getToolkit(s, {}); const tabs = [{ id: 9, title: 'Teams', url: 'https://teams.microsoft.com/v2/' }]; const p = await buildSystemPrompt(s, { tabs, tools: kit.names }); const off = await buildSystemPrompt({ ...s, copilotCli: { ...s.copilotCli, workiqOff: true } }, { tabs, tools: kit.names }); const names = (t) => t.defs.map((d) => d.function.name); return { prompt: (p.match(/Applications web ouvertes[^\n]*/) || [''])[0], off: (off.match(/Applications web ouvertes[^\n]*/) || [''])[0], prep: names(await readTools(s, ['tab_search'])), routine: names(await readTools(s)) }; });
  verify('6. Copilot CLI: repli si Work IQ échoue', /Work IQ échoue/.test(cli.prompt) && /9/.test(cli.prompt), '| fiche avec tab_search', cli.prep.includes('tab_search'), '| routines sans', !cli.routine.includes('tab_search'), '| mentions Teams', cli.prep.includes('tab_teams_activity'));
  verify('7. Work IQ désactivé : la consigne ne le cite plus, les onglets directement', !/Work IQ/.test(cli.off) && /tu n'as pas d'accès direct : passe par ces onglets/.test(cli.off) && /9/.test(cli.off));
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
