// « Consulté dans Teams / Outlook / sur le web » : bloc replié dans la réponse, déplié il montre ce que Mia a lu ; « Ouvrir »
// mène à la page ; gardé avec la conversation ; rien quand la lecture échoue. Faux Teams, faux modèle.
const { chromium } = require('playwright'); const http = require('http'); const https = require('https');
const { EXT, ID, tmp, certs, shot, verify, same, waitFor } = require('../lib');

const TEAMS = `<title>Microsoft Teams</title><style>body{display:flex;margin:0;height:100vh}nav{width:60px}#left{width:320px}#right{flex:1}</style>
<nav><button id="app-bar-86fcd49b-61a2-4701-b771-54728cd291fb" aria-label="Conversation">c</button></nav><div id="left"></div><div id="right" role="main">Bienvenue</div><script>
const CHATS = { 'Léa Martin': 'Léa : tu peux valider la PR #42 avant ce soir ? <img src=x>', 'Équipe Orion': 'Paul : qui prend la démo de jeudi ?' };
document.querySelector('button').onclick = () => { const left = document.getElementById('left'); left.textContent = '';
  for (const [n, m] of Object.entries(CHATS)) { const d = document.createElement('div'); d.setAttribute('role', 'treeitem'); d.innerText = n + '\\n' + m; d.onclick = () => { document.getElementById('right').innerText = m; }; left.append(d); } };
</script>`;
let turns = []; let hold = null;
const model = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', async () => {
  if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[{"id":"m"}]}'); }
  const t = turns.shift() ?? 'ok';
  if (t.hold) await new Promise((ok) => { hold = ok; });
  const delta = t.tools ? { tool_calls: t.tools.map(([name, args], i) => ({ index: i, id: `c${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } : { content: t.hold || t };
  r.writeHead(200, { 'content-type': 'text/event-stream' });
  r.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
}); });
const site = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  r.end(q.headers.host.startsWith('teams') ? TEAMS : '<title>Guide des congés</title><main><p>Les congés se posent quinze jours avant le départ.</p></main>'); });

(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r)); await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const at = `127.0.0.1:${site.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('consulted'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
    `--host-resolver-rules=MAP teams.microsoft.com ${at}, MAP guide.exemple.fr ${at}`, '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((url) => chrome.storage.local.set({ settings: { features: { todo: true }, services: { m365: { enabled: true, session: false } }, provider: 'custom', custom: { baseUrl: `${url}/v1` }, model: { custom: 'm' } }, panelMode: 'global' }), `http://127.0.0.1:${model.address().port}`);
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewportSize({ width: 380, height: 800 });
  await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
  const ask = async (text, ...t) => { turns = t; await p.fill('#input', text); await p.press('#input', 'Enter'); };

  await ask('Que me demande Léa ?', { tools: [['tab_teams_chats', { open: ['Léa', 'Orion'] }], ['web_read', { url: 'https://guide.exemple.fr/conges' }]] }, { hold: 'Valider la PR 42.' });
  await p.waitForFunction(() => document.querySelectorAll('.msg.live .consulted').length === 2, null, { timeout: 60000 });
  const line = (n) => p.locator('.consulted', { hasText: n });
  verify('pendant la réponse : deux blocs, repliés', await p.$$eval('.consulted', (l) => l.every((d) => !d.open)));
  await line('Teams').locator('summary').click();
  while (!hold) await p.waitForTimeout(50);
  hold(); await p.waitForSelector('.msg.assistant:not(.live) .consulted');
  verify('déplié pendant la réponse : le reste à la fin', await line('Teams').evaluate((d) => d.open), '| web replié', !await line('web').evaluate((d) => d.open));
  same('libellés', await p.$$eval('.consulted summary', (l) => l.map((x) => x.innerText.replace(/\s*\n\s*/g, ' ')).sort()), ['Consulté dans Teams 2 extraits', 'Consulté sur le web Guide des congés']);
  same('conversations lues', await line('Teams').locator('section strong').allInnerTexts(), ['Léa Martin', 'Équipe Orion']);
  same('en-tête : le nom seul', await line('Teams').locator('.c-head').allInnerTexts(), ['Léa Martin', 'Équipe Orion']);
  verify('texte lu, affiché tel quel', /valider la PR #42/.test(await line('Teams').innerText()), '| jamais du HTML', await p.locator('.consulted img').count() === 0);
  await line('web').locator('summary').click();
  const widths = async (w) => { await p.setViewportSize({ width: w, height: 800 }); return p.evaluate(() => [...document.querySelectorAll('.consulted, .consulted *')].every((e) => e.getBoundingClientRect().right <= innerWidth) && document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.consulted summary')].every((s) => s.offsetHeight < 36)); };
  verify('rien ne déborde à 380 px', await widths(380), '| à 470 px', await widths(470));

  // Rouverte : le bloc est gardé avec la conversation, replié.
  const saved = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
  verify('gardé avec la conversation', /"consulted":\[/.test(saved));

  await waitFor(p, async () => !(await chrome.tabs.query({})).some((t) => /teams\.microsoft/.test(t.url)));
  const [opened] = await Promise.all([ctx.waitForEvent('page'), line('Teams').locator('> .c-open').click()]);
  await opened.waitForURL(/teams\.microsoft\.com/);
  verify('« Ouvrir dans Teams »', true);
  await p.bringToFront(); const n = ctx.pages().length;
  await line('Teams').locator('> .c-open').click();
  await waitFor(p, async () => (await chrome.tabs.query({ active: true })).some((t) => /teams\.microsoft/.test(t.url)));
  verify('déjà ouvert : cet onglet, pas un second', ctx.pages().length === n);
  await p.bringToFront();

  // Lecture en échec : pas de bloc.
  const count = await p.locator('.consulted').count();
  await ask('Encore', { tools: [['tab_search', { query: 'x' }]] }, 'Rien trouvé.');
  await p.waitForSelector('.msg.assistant:not(.live):has-text("Rien trouvé.")');
  same('lecture impossible : aucun bloc', await p.locator('.consulted').count(), count);
  same('aucune erreur de page', errors, []);
  for (const w of [380, 470]) { await p.setViewportSize({ width: w, height: 800 }); await line('Teams').scrollIntoViewIfNeeded(); await p.screenshot({ path: shot(`consulted-${w}.png`) }); }
  await ctx.close(); model.close(); site.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
