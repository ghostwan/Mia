const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
const http = require('http');
const path = require('path');
const requests = []; const writes = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
const call = (name, args) => [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c' + Date.now(), function: { name, arguments: JSON.stringify(args) } }] } }] }];
const handler = (req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    const json = (o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/v1/models') return json({ data: [{ id: 'mock-1' }] });
    if (req.method === 'POST' && req.url === '/jira/rest/api/2/issue') { const b = JSON.parse(body); writes.push({ jira: b, origin: req.headers.origin, xsrf: req.headers['x-atlassian-token'] }); if (b.fields.issuetype.name === 'Inconnu') return json({ errorMessages: [], errors: { issuetype: 'Type invalide' } }, 400); return json({ key: 'MIA-43' }, 201); }
    if (req.url === '/jira/rest/api/2/serverInfo') return json({ deploymentType: 'Cloud' });
    if (req.method === 'POST' && req.url === '/conf/rest/api/content') { writes.push({ conf: JSON.parse(body), origin: req.headers.origin }); return json({ id: '999', title: JSON.parse(body).title, _links: { base: 'http://conf', webui: '/x/999' } }); }
    if (req.url === '/v1/chat/completions') {
      const j = JSON.parse(body); requests.push(j);
      const last = j.messages[j.messages.length - 1];
      if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: `Résultat : ${last.content}` } }] }]);
      const txt = typeof last.content === 'string' ? last.content : last.content[0].text;
      if (/ticket/i.test(txt)) return sse(res, call('jira_create_issue', { project: 'mia', issue_type: 'Story', summary: 'Livrer vendredi', description: 'h2. Contexte\nDécision en réunion.' }));
      if (/publie/i.test(txt)) return sse(res, call('confluence_create_page', { space: 'TEAM', title: 'CR réunion Mia', content: '## Décisions\n\n- Livrer **vendredi**\n- [ ] Erwan : préparer la release\n\n| Qui | Quoi |\n|---|---|\n| Erwan | Release |\n\nLigne 1  \nLigne <2> & fin\n\n```\ncode\n```' }));
      return sse(res, [{ choices: [{ delta: { content: 'ok' } }] }]);
    }
    res.setHeader('content-type', 'text/html'); res.end('<title>x</title>x');
  });
};
// Confluence sur le même hôte que Jira, à un autre port (Data Center) : chacun doit recevoir sa propre origine.
const server = http.createServer(handler), confServer = http.createServer(handler);
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await new Promise((r) => confServer.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, confBase = `http://127.0.0.1:${confServer.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(([b, c]) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, services: { jira: { baseUrl: b + '/jira' }, confluence: { baseUrl: c + '/conf' } } } }), [base, confBase]);
  await new Promise((r) => setTimeout(r, 500));
  const errors = [];
  const panel = await ctx.newPage();
  panel.on('pageerror', (e) => errors.push(e.message)); panel.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });

  await panel.setInputFiles('#file', [path.join(FIX, 'transcript.docx'), path.join(FIX, 'bin.pdf')]);
  await panel.waitForSelector('#chips .chip');
  same('Word joint', await panel.$$eval('#chips .label', (e) => e.map((x) => x.textContent)), ['transcript.docx']); same('   PDF illisible signalé', await panel.textContent('#banner'), /^Non joint : bin\.pdf \(fichier PDF illisible\)/);
  await panel.fill('#input', 'Crée un ticket à partir de cette transcription'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm');
  verify('transcript sent:', requests.at(-1).messages.at(-1).content.includes('on décide de livrer vendredi. TRANSCRIPT_MARKER'), '| rien écrit avant validation:', writes.length === 0);
  await panel.fill('.confirm input >> nth=2', 'Livrer la v1 vendredi');
  same('   parent facultatif, vide', await panel.inputValue('.confirm input >> nth=3'), ''); await panel.fill('.confirm input >> nth=3', 'MIA-7');
  await panel.screenshot({ path: shot('shot-confirm.png') });
  await panel.setViewportSize({ width: 380, height: 900 }); await panel.screenshot({ path: shot('shot-confirm-380.png') }); await panel.setViewportSize({ width: 440, height: 900 });
  await panel.click('.confirm .primary');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions');
  same('ticket créé, titre corrigé dans la carte', writes[0].jira, { fields: { project: { key: 'MIA' }, issuetype: { name: 'Story' }, summary: 'Livrer la v1 vendredi', description: 'h2. Contexte\nDécision en réunion.', parent: { key: 'MIA-7' } } }); verify('   protection XSRF', writes[0].xsrf === 'no-check', '| origine du site, pas de l\'extension', writes[0].origin === base);
  same('réponse', await panel.$eval('.msg.assistant .body', (e) => e.textContent), /^Résultat : Ticket créé : MIA-43/); same('   étape', await panel.$$eval('.steps div', (e) => e.map((x) => x.textContent)), ['› Jira : création du ticket « Livrer la v1 vendredi »']);

  // Annulation
  await panel.fill('#input', 'Crée un autre ticket'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm'); await panel.click('.confirm-bar button:not(.primary)');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  verify('annulé : rien de plus écrit', writes.length === 1, '| dit au modèle', requests.at(-1).messages.at(-1).content.startsWith("Annulé par l'utilisateur : rien n'a été créé."));

  // Erreur Jira remontée
  await panel.fill('#input', 'Crée un ticket encore'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm'); await panel.fill('.confirm input >> nth=1', 'Inconnu'); await panel.click('.confirm .primary');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 3);
  same('erreur de Jira rapportée', requests.at(-1).messages.at(-1).content, 'Erreur : Jira a répondu 400 : issuetype : Type invalide');

  // Confluence
  await panel.fill('#input', 'Publie le compte rendu'); await panel.press('#input', 'Enter');
  await panel.waitForSelector('.confirm'); await panel.click('.confirm .primary');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 4);
  const c = writes.find((w) => w.conf);
  same('page Confluence', { type: c.conf.type, title: c.conf.title, space: c.conf.space }, { type: 'page', title: 'CR réunion Mia', space: { key: 'TEAM' } }); verify('   origine du site, port compris', c.origin === confBase);
  same('   mise en forme', c.conf.body.storage.value.replace(/\s+/g, ' '), '<h2>Décisions</h2><ul><li>Livrer <strong>vendredi</strong></li><li>☐ Erwan : préparer la release</li></ul><table><thead><tr><th>Qui</th><th>Quoi</th></tr></thead><tbody><tr><td>Erwan</td><td>Release</td></tr></tbody></table><p>Ligne 1 <br />Ligne &lt;2&gt; &amp; fin</p><pre>code</pre>');
  same('   adresse rendue', requests.at(-1).messages.at(-1).content, 'Page publiée : « CR réunion Mia » — http://conf/x/999');
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close(); confServer.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
