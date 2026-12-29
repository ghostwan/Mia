const { chromium } = require('playwright');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
const http = require('http');
const fs = require('fs');
const path = require('path');

const writes = [];
// Faux Confluence : propriétés de largeur de la page 4242 (publiée en largeur fixe au départ).
const props = { 'content-appearance-published': { value: 'fixed-width', version: 3 } };
function confluence(req, res, b) {
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/fake/fullwidth') { props['content-appearance-published'] = { value: 'full-width', version: (props['content-appearance-published']?.version || 0) + 1 }; return json(200, {}); }
  const m = /^\/wiki\/rest\/api\/content\/4242\/property(?:\/([\w-]+))?$/.exec(req.url);
  if (!m) return false;
  const key = m[1] || JSON.parse(b || '{}').key;
  if (req.method === 'GET') return props[key] ? json(200, { key, value: props[key].value, version: { number: props[key].version } }) : json(404, { message: 'absent' });
  const body = JSON.parse(b);
  if (req.method === 'PUT' && body.version?.number !== props[key]?.version + 1) return json(409, { message: 'version' });
  props[key] = { value: body.value, version: body.version?.number || 1 };
  return json(200, { key });
}
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => { if (confluence(req, res, b) !== false) return; if (req.method === 'POST' && req.url === '/jira/rest/api/2/issue') { writes.push(JSON.parse(b)); res.writeHead(201, { 'content-type': 'application/json' }); return res.end('{"key":"MIA-77"}'); } res.end('<title>x</title>x'); }); });
async function run(label, copilotPath, scenario, extra = {}, env = {}) {
  const profile = tmp('acp');
  const launcher = path.join(tmp('launcher'), 'launcher.sh');
  // HOME temporaire par défaut : l'hôte ne touche ni aux sessions ni aux caches réels de la machine.
  env = { HOME: tmp('home'), ...env };
  const exports = Object.entries(env).map(([k, v]) => `export ${k}="${v}"\n`).join('');
  fs.writeFileSync(launcher, `#!/bin/sh\n${exports}exec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${copilotPath}"\n`, { mode: 0o755 });
  for (const dir of [path.join(profile, 'NativeMessagingHosts')]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  }
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 440, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(([b, extra]) => chrome.storage.local.set({ settings: { provider: 'copilot-cli', services: { jira: { baseUrl: b + '/jira' } }, ...extra } }), [`http://127.0.0.1:${server.address().port}`, extra]);
  const errors = [];
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  console.log(`--- ${label}`);
  await scenario(panel, ctx);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
}
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await run('précision pendant la réponse', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', 'PRECISION'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.live'); await panel.waitForTimeout(300);
    await panel.fill('#input', 'fais-le pour toutes'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1, null, { timeout: 30000 });
    same('   donnée au modèle avec la clé des consignes', await panel.$eval('.msg.assistant .body', (e) => e.textContent), /Précision authentique : fais-le pour toutes/);
  });
  await run('faux agent ACP', path.join(FIX, 'fake-copilot.mjs'), async (panel, ctx) => {
    const done = (n) => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    // Avant toute question : l'agent est interrogé en arrière-plan, ses modèles remplissent le sélecteur.
    await panel.waitForFunction(() => document.querySelectorAll('#model option').length > 1, null, { timeout: 15000 }).catch(() => {});
    const before = await panel.$$eval('#model option', (e) => e.map((x) => x.textContent));
    verify('   modèles avant la première question:', before.includes('GPT X') && before.includes('Claude Y'), JSON.stringify(before));
    verify('   modèles mémorisés sur l’ordinateur:', JSON.stringify(await ctx.serviceWorkers()[0].evaluate(async () => (await chrome.storage.local.get('cliModels')).cliModels?.copilot?.map((m) => m.id))) === '["gpt-x","claude-y"]');
    // Requête gardée (expérimental requestView) : ce que Mia envoie à la CLI (préambule de session, message, outils).
    await ctx.serviceWorkers()[0].evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, requestView: true } } }); });
    await panel.waitForTimeout(300);
    await panel.fill('#input', 'Combien ai-je d’onglets ?'); await panel.press('#input', 'Enter'); await done(1);
    { const logs = Object.values((await ctx.serviceWorkers()[0].evaluate(() => chrome.storage.local.get('requestLogs'))).requestLogs || {}); const l = logs[0] || {};
      verify('   requête CLI gardée:', logs.length === 1 && l.kind === 'cli' && l.newSession === true && l.messages?.[0]?.role === 'system' && l.messages.at(-1).text.includes('Combien ai-je') && l.tools?.length > 0, '| bouton:', !!(await panel.$('.msg.assistant .sent-view'))); }
    // Sans le détail technique : les étapes en clair seulement.
    await ctx.serviceWorkers()[0].evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); const { requestView, ...experimental } = settings.experimental; await chrome.storage.local.set({ settings: { ...settings, experimental } }); });
    await panel.waitForTimeout(300); await panel.click('#btn-history'); await panel.click('#history-list .conv'); await panel.waitForSelector('.msg.assistant .steps', { state: 'attached' });
    same('1. réponse par la CLI, outils et consignes transmis', await panel.$eval('.msg.assistant .body', (e) => e.textContent), /^Tour 1\. Outils: \d{2} \(avec Jira\)\. Consignes: true\. Historique: false\. .*--allow-tool=mia --deny-tool=shell --deny-tool=write.*Onglets: \d/); same('   étape', await panel.$$eval('.steps div', (e) => e.map((x) => x.textContent)), ['› Onglets ouverts']);
    { const c = (await ctx.serviceWorkers()[0].evaluate(() => chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })))).conversations; const r = c.flatMap((x) => x.messages).filter((m) => m.role === 'assistant').pop(); verify('   tokens CLI enregistrés:', r?.tokens?.input === 2000 && r?.tokens?.output === 150, '| cache et réflexion', r?.tokens?.cached === 1500 && r?.tokens?.thought === 40, '| requête premium', r?.premium === 1); }
    { const all = await ctx.serviceWorkers()[0].evaluate(() => chrome.storage.local.get(null)); const rows = Object.entries(all).filter(([k]) => k.startsWith('tokenUsage-')).flatMap(([, m]) => Object.entries(m.rows)); const c = rows[0]?.[1] || {};
      const ok = rows.length === 1 && /\|chat\|copilot\|/.test(rows[0][0]) && c.in === 2000 && c.out === 150 && c.hit === 1500 && c.prem === 1 && c.agent > 0 && c.tools > 0 && c.sys > 0;
      verify('   historique de consommation CLI:', ok, ok ? '' : JSON.stringify(rows)); if (!ok) process.exitCode = 1; }
    // Jauge : contexte exact de la CLI, découpé, tokens et requêtes premium de la conversation.
    await ctx.serviceWorkers()[0].evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, usage: { meter: true } } }); });
    await panel.waitForSelector('#ctx-meter', { state: 'visible' });
    await panel.click('#ctx-meter'); await panel.waitForSelector('#ctx-pop:not([hidden]) .legend').catch(() => {});
    const popText = (await panel.textContent('#ctx-pop').catch(() => '')).replace(/\s+/g, ' ');
    verify('   jauge CLI: contexte exact', /Contexte de la conversation : 12 %/.test(popText) && popText.includes('23 000 tokens sur 200 000, annoncés par Copilot CLI'),
      '| découpage', popText.includes('Consignes de Mia') && popText.includes('Outils de Mia') && popText.includes('Libre'),
      '| tokens', /dont 1,5 k tokens en cache/.test(popText) && /dont 40 tokens de réflexion/.test(popText), '| premium', /1 requête premium/.test(popText));
    await panel.locator('#ctx-pop').screenshot({ path: shot('ctx-pop-cli.png') }).catch(() => {});
    await panel.click('#ctx-meter');
    same('   modèles appris', await panel.$$eval('#model option', (e) => e.map((x) => x.textContent)), ['Modèle par défaut de la CLI', 'GPT X', 'Claude Y']);
    await panel.fill('#input', 'CREER_TICKET puis LIRE_FICHIER'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm'); verify('2. carte', (await panel.$eval('.confirm strong', (e) => e.textContent)) === 'Créer ce ticket Jira ?', '| rien écrit avant validation', writes.length === 0);
    await panel.click('.confirm .primary');
    await panel.waitForFunction(() => document.querySelector('.confirm strong')?.textContent.includes('Copilot CLI demande'));
    same('   carte de permission', (await panel.$eval('.confirm textarea', (e) => e.value)).replace(/\s+/g, ' '), 'Lire /etc/hosts { "path": "/etc/hosts" }');
    await panel.click('.confirm-bar button:not(.primary)');
    await done(2);
    { const r = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).textContent); verify('   ticket créé, dit par l’agent', /Jira: Ticket créé : MIA-77/.test(r), '| lecture de fichier refusée', /Permission: \{"outcome":"selected","optionId":"r"\}/.test(r)); }
    same('   ticket écrit', writes[0]?.fields.summary, 'Depuis Copilot CLI');
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${ID}/options/options.html`); await opt.waitForTimeout(400);
    same('3. commande d’installation', await opt.textContent('#acp-install'), `sh native/install.sh ${ID}`);
    await opt.click('#test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('test-result').textContent));
    same('   test des réglages', await opt.textContent('#test-result'), /^✓ Copilot fake-1 répond/);
  });
  // Vraie CLI, à déconnecter au préalable : seulement si MIA_COPILOT_CLI désigne la CLI à utiliser.
  if (process.env.MIA_COPILOT_CLI) await run('vraie CLI Copilot, non connectée', process.env.MIA_COPILOT_CLI, async (panel) => {
    await panel.fill('#input', 'Bonjour'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.error', { timeout: 40000 });
    same('erreur claire', await panel.$eval('.msg.error .body', (e) => e.textContent), /introuvable .*Installez-la|install/i);
  }, {}, { HOME: require('os').homedir() });
  await run('CLI absente', '/nonexistent/copilot', async (panel) => {
    await panel.fill('#input', 'Bonjour'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.error', { timeout: 20000 });
    same('erreur claire', await panel.$eval('.msg.error .body', (e) => e.textContent), /introuvable .*Installez-la|install/i);
  });
  // Connecteurs MCP : tous actifs, plus de liste blanche (le faux agent renvoie ses « Args »).
  await run('connecteurs par défaut', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    verify('connecteurs: allow-tool connecteur absent', !/--allow-tool=(workiq|atlassian|notion)/.test(body), '| disable-builtin-mcps absent', !/--disable-builtin-mcps/.test(body), '| enable-mcp-server absent', !/--enable-mcp-server/.test(body), '| allow-all-tools absent', !/--allow-all-tools/.test(body), '| allow-tool=mia', /--allow-tool=mia/.test(body), '| shell refusé par défaut', /--deny-tool=shell/.test(body), '| write refusé par défaut', /--deny-tool=write/.test(body));
    // Lecture d'un connecteur : acceptée sans carte ; écriture : carte de validation.
    await panel.fill('#input', 'MCP_LECTURE puis MCP_ECRITURE'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm');
    const card = await panel.$eval('.confirm textarea', (e) => e.value.replace(/\s+/g, ' '));
    verify('   carte pour l’écriture seule', /Create Issue/.test(card) && !/Get Issue/.test(card));
    await panel.click('.confirm-bar button:not(.primary)');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
    const out = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).textContent);
    verify('   lecture acceptée', /MCP_LECTURE: \{"outcome":"selected","optionId":"a"\}/.test(out), '| écriture refusée', /MCP_ECRITURE: \{"outcome":"selected","optionId":"r"\}/.test(out));
    // « Autoriser pour cette conversation » : la même écriture repasse ensuite sans carte ; pastille pour revenir en arrière.
    await panel.fill('#input', 'MCP_ECRITURE'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm button.trust');
    same('   bouton conversation', await panel.textContent('.confirm button.trust'), 'Autoriser pour cette conversation');
    await panel.click('.confirm button.trust');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 3);
    const chip = await panel.textContent('#trust');
    await panel.fill('#input', 'MCP_ECRITURE encore'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 4);
    const again = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).textContent);
    verify('   autorisé pour la conversation: pastille', /Autorisé : Create Issue/.test(chip), '| sans carte ensuite', /MCP_ECRITURE: \{"outcome":"selected","optionId":"a"\}/.test(again));
    await panel.setViewportSize({ width: 380, height: 900 });
    await panel.click('#trust .trust-chip button');
    await panel.fill('#input', 'MCP_ECRITURE retirée'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm');
    await panel.locator('.confirm').screenshot({ path: shot('cli-trust-380.png') });
    verify('   confiance retirée: carte de nouveau', true);
    await panel.click('.confirm-bar button:not(.primary):not(.trust)');
    // Chemins hors du dossier de travail : une seule confiance pour toutes les commandes (clé stable).
    const done = (n) => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    await done(5);
    await panel.fill('#input', 'CHEMIN_a'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm button.trust');
    await panel.click('.confirm button.trust');
    await done(6);
    await panel.fill('#input', 'CHEMIN_b CHEMIN_c'); await panel.press('#input', 'Enter');
    await done(7);
    const paths = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).textContent);
    verify('chemins hors du dossier: autres commandes sans carte', /CHEMIN_b: \{"outcome":"selected","optionId":"a"\}/.test(paths) && /CHEMIN_c: \{"outcome":"selected","optionId":"a"\}/.test(paths),
      '| une pastille', await panel.$$eval('#trust .trust-chip', (e) => e.length) === 1, /Fichiers hors du dossier de travail/.test(await panel.textContent('#trust')));
    // Deux confiances : une seule pastille « 2 autorisations », qui déplie la liste.
    await panel.fill('#input', 'MCP_ECRITURE'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm button.trust');
    await panel.click('.confirm button.trust');
    await done(8);
    verify('   2 autorisations: une pastille repliée', await panel.$$eval('#trust .trust-chip', (e) => e.length) === 1 && /2 autorisations/.test(await panel.textContent('#trust .trust-head')), '| liste masquée', !(await panel.$('#trust .trust-list')));
    await panel.click('#trust .trust-head');
    verify('   dépliée: 2 lignes', await panel.$$eval('#trust .trust-row', (e) => e.length) === 2);
    await panel.locator('#trust').screenshot({ path: shot('cli-trust-list-380.png') });
    const fits = await panel.$eval('#trust', (b) => b.scrollWidth <= b.clientWidth + 1);
    await panel.click('#trust .trust-row button');
    verify('   ligne retirée: pastille seule', await panel.$$eval('#trust .trust-row', (e) => e.length) === 0 && /Autorisé :/.test(await panel.textContent('#trust')), '| rien ne déborde à 380 px', fits);
    await panel.fill('#input', 'CHEMIN_d'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm button.trust');
    await panel.click('.confirm button.trust');
    await done(9);
    await panel.click('#trust .trust-head');
    await panel.click('#trust .trust-all');
    verify('   tout retirer', await panel.$eval('#trust', (e) => e.hidden));
  }, { copilotCli: { connectors: 'workiq atlassian notion' } });
  // Serveurs MCP coupés pour Mia : drapeau --disable-mcp-server, retirés des serveurs activés ; inventaire dans les réglages.
  await run('serveurs MCP désactivés', path.join(FIX, 'fake-copilot.mjs'), async (panel, ctx) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    verify('mcp coupé: disable-mcp-server=workiq', /--disable-mcp-server=workiq/.test(body), '| atlassian non coupé', !/--disable-mcp-server=atlassian/.test(body));
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${ID}/options/options.html`); await opt.waitForTimeout(300);
    same('   avant inventaire', await opt.$$eval('#mcp-servers label', (e) => e.map((x) => `${x.textContent}:${x.querySelector('input').checked}`)), ['workiqcoupé pour Mia:false']);
    await opt.click('#mcp-list'); await opt.waitForFunction(() => document.querySelectorAll('#mcp-servers label').length > 1 || /✗/.test(document.getElementById('mcp-list-status').textContent), null, { timeout: 15000 }); same('   statut', await opt.textContent('#mcp-list-status'), '2 en erreur : à décocher');
    same('   inventaire', await opt.$$eval('#mcp-servers label', (e) => e.map((x) => `${x.querySelector('span').textContent}=${x.title.split(' : ')[0]}:${x.querySelector('input').checked}:${x.querySelector('.mcp-state')?.textContent}`)), ['notion=notion:true:en erreur', 'google=google:true:non connecté', 'atlassian=atlassian:true:connecté', 'Work IQ=github-copilot-connector-abc123:true:connecté', 'workiq=workiq:false:coupé pour Mia']);
    verify('   erreurs en tête', await opt.$$eval('#mcp-servers label', (e) => e.slice(0, 2).every((x) => x.classList.contains('err'))), '| annulée vue en erreur', await opt.$eval('#mcp-servers label[title^="notion"]', (x) => x.textContent.includes('en erreur') && x.title.includes('cancelled')), '| désactivé dans la CLI masqué', !(await opt.$('#mcp-servers label[title="WorkIQ"]')));
    await opt.uncheck('#mcp-servers label[title^="github-copilot-connector"] input'); await opt.waitForTimeout(200);
    same('   réglage', (await opt.evaluate(async () => (await chrome.storage.local.get('settings')).settings.copilotCli.mcpOff)).map((m) => m.name), ['workiq', 'github-copilot-connector-abc123']);
    await opt.setViewportSize({ width: 380, height: 900 }); await opt.locator('#mcp-off-block').screenshot({ path: shot('mcp-off-380.png') });
  }, { copilotCli: { mcpOff: [{ name: 'workiq', label: 'workiq' }] } });
  await run('tout autoriser', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    verify('tout autoriser: allow-all-tools', /--allow-all-tools/.test(body), '| shell refusé', /--deny-tool=shell/.test(body), '| write refusé', /--deny-tool=write/.test(body), '| disable-builtin-mcps absent', !/--disable-builtin-mcps/.test(body));
  }, { copilotCli: { allowAll: true } });
  await run('terminal et écriture autorisés', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    verify('shellWrite: shell non refusé', !/--deny-tool=shell/.test(body), '| write non refusé', !/--deny-tool=write/.test(body), '| allow-tool=mia', /--allow-tool=mia/.test(body), '| contexte normal', !/--context/.test(body));
  }, { copilotCli: { shellWrite: true } });
  for (const [name, set, want] of [['carte patiente (par défaut)', {}, 'tenu en vie'], ['carte patiente décochée', { copilotCli: { longConfirm: false } }, 'muet']]) {
    await run(name, path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
      await panel.fill('#input', 'PATIENTE'); await panel.press('#input', 'Enter');
      await panel.waitForSelector('.confirm');
      await panel.waitForSelector('.msg.assistant:not(.live) .actions');
      verify(`${name} :`, (await panel.$eval('.msg.assistant .body', (e) => e.textContent)).includes(`PATIENTE: ${want}`));
    }, set);
  }
  await run('contexte long', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    verify('contexte long: --context long_context', /--context long_context/.test(body));
  }, { copilotCli: { longContext: true } });
  const work = tmp('copilot-projets');
  await run('dossier de travail', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    verify('dossier de travail: utilisé', body.includes(`Cwd: ${fs.realpathSync(work)}`) || body.includes(`Cwd: ${work}`), '| pas un dossier temporaire', !/Cwd: \S*mia-acp-/.test(body));
  }, { copilotCli: { workdir: work } });

  // Reprise d'une session Copilot existante : liste, rechargement de l'historique, puis suite de l'échange.
  const resume = async (panel, title) => {
    await panel.click('#btn-history'); await panel.click('#resume-cli');
    await panel.waitForFunction(() => document.querySelector('#history-list .conv') || document.querySelector('#history-list .note:not(:first-child)'));
    const listed = await panel.$$eval('#history-list .conv .t', (e) => e.map((x) => x.textContent));
    const row = await panel.$(`#history-list .conv:has-text("${title}")`);
    if (row) await row.click();
    return listed;
  };
  await run('reprise de session (liste par le protocole)', path.join(FIX, 'fake-copilot.mjs'), async (panel, ctx) => {
    const listed = await resume(panel, 'Session du protocole');
    await panel.waitForSelector('.msg.user');
    const shown = await panel.$$eval('.msg .bubble, .msg .body', (e) => e.map((x) => x.textContent.trim()));
    verify('reprise protocole: listée', listed.includes('Session du protocole'), '| historique affiché', shown.join(' / ') === 'Ancienne question / Ancienne réponse');
    await panel.fill('#input', 'Et la suite ?'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length >= 1 && /Session:/.test(document.querySelectorAll('.msg.assistant .body')[1]?.textContent || ''));
    const body = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).textContent);
    const [sw] = ctx.serviceWorkers();
    const stored = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.[0]?.acpSessionId);
    verify('   suite: même session', /Session: proto-1/.test(body), '| consignes envoyées', /Consignes: true/.test(body), '| historique non renvoyé', /Historique: false/.test(body), '| lien enregistré', stored === 'proto-1');
  }, {}, { FAKE_ACP_LOAD: '1', FAKE_ACP_LIST: '1' });

  const home = tmp('copilot-home');
  fs.mkdirSync(path.join(home, '.copilot/session-state/old-1'), { recursive: true });
  fs.writeFileSync(path.join(home, '.copilot/session-state/old-1/workspace.yaml'), `id: old-1\ncwd: ${home}\nsummary: "Projet du terminal"\n`);
  fs.writeFileSync(path.join(home, '.copilot/session-state/old-1/events.jsonl'), '{"type":"user.message","data":{"content":"Ancienne question"}}\n');
  fs.writeFileSync(path.join(home, '.copilot/session-state/sans-meta.jsonl'), '{"type":"session.start"}\n{"type":"user.message","data":{"content":"Question d\'un vieux format"}}\n');
  await run('reprise de session (liste par l\'hôte)', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    const listed = await resume(panel, 'Projet du terminal');
    await panel.waitForSelector('.msg.user');
    verify('reprise hôte: titres', JSON.stringify(listed) === '["Projet du terminal","Question d\'un vieux format"]', '| historique affiché', (await panel.$$eval('.msg.user, .msg.assistant', (e) => e.length)) === 2);
  }, {}, { FAKE_ACP_LOAD: '1', HOME: home });

  await run('reprise impossible (CLI sans loadSession)', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await resume(panel, 'Projet du terminal');
    await panel.waitForSelector('#history-list .note.error');
    verify('sans loadSession: erreur claire', /ne permet pas de reprendre/.test(await panel.textContent('#history-list .note.error')));
  }, {}, { HOME: home });
  // Conversation temporaire : la session que la CLI a gardée sur le disque est effacée une fois la conversation fermée, elle seule.
  await run('conversation temporaire', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.click('#btn-temp'); await panel.fill('#input', 'question passagère'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const noted = await panel.evaluate(async () => (await chrome.storage.local.get('tempSessions')).tempSessions);
    const kept = path.join(home, '.copilot/session-state', noted[0].id);
    fs.mkdirSync(kept); fs.writeFileSync(path.join(kept, 'events.jsonl'), 'question passagère');
    await panel.click('#btn-new');
    for (let i = 0; i < 100 && fs.existsSync(kept); i++) await new Promise((r) => setTimeout(r, 50));
    same('temporaire: session de la CLI notée puis effacée, les autres gardées', [noted.length, fs.existsSync(kept), fs.existsSync(path.join(home, '.copilot/session-state/old-1'))], [1, false, true]);
  }, {}, { HOME: home });
  // Claude Code : même hôte, autre agent ; les réglages passent par « _meta » de session/new.
  const claudeEnv = { MIA_CLAUDE_ACP_PATH: path.join(FIX, 'fake-copilot.mjs'), FAKE_ACP_CLAUDE: '1' };
  await run('Claude Code', '/nonexistent/copilot', async (panel, ctx) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    const opts = JSON.parse(body.match(/Meta: (\{.*?\})\. Mode/)[1]).claudeCode.options;
    const models = await panel.$$eval('#model option', (e) => e.map((x) => x.textContent));
    const ok = !/--acp/.test(body) && opts.allowedTools.join().replace(/_/g, '') === 'mcpmia' && opts.disallowedTools.includes('Bash') && !opts.strictMcpConfig
      && /Mode: \./.test(body) && models.includes('Opus 5') && models[0].includes('Claude Code');
    verify('Claude Code : outils et modèles', ok, JSON.stringify(opts), models);
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${ID}/options/options.html`); await opt.waitForTimeout(400);
    // Forfait Claude : lu par la commande /usage de l'agent, dans une session à part.
    await panel.click('#ctx-meter'); await panel.waitForFunction(() => /Forfait Claude Pro/.test(document.getElementById('ctx-pop').textContent), null, { timeout: 20000 }).catch(() => {});
    const quota = (await panel.textContent('#ctx-pop')).replace(/\s+/g, ' ');
    verify('   forfait Claude', /Limite de 5 heures\s*24 %/.test(quota) && /Réinitialisation le .*19:10/.test(quota) && /Hebdomadaire · tous les modèles\s*4 %/.test(quota), quota);
    await panel.locator('#ctx-pop').screenshot({ path: shot('ctx-pop-claude.png') }).catch(() => {});
    same('   moteur affiché', await opt.$eval('#cli-engine', (e) => e.value), 'claude');
    await opt.click('#test'); await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('test-result').textContent));
    const t = await opt.textContent('#test-result');
    verify('   test des réglages', t.startsWith('✓'), t);
  }, { copilotCli: { engine: 'claude', connectors: 'atlassian' }, usage: { meter: true } }, claudeEnv); // ancienne liste blanche : ignorée
  await run('Claude Code, tout autoriser', '/nonexistent/copilot', async (panel) => {
    await panel.fill('#input', 'x'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.msg.assistant:not(.live) .actions');
    const body = await panel.$eval('.msg.assistant .body', (e) => e.textContent);
    const opts = JSON.parse(body.match(/Meta: (\{.*?\})\. Mode/)[1]).claudeCode.options;
    const ok = /Mode: bypassPermissions/.test(body) && !opts.disallowedTools && !opts.strictMcpConfig;
    verify('Claude Code, tout autoriser', ok, body.slice(-300));
  }, { copilotCli: { engine: 'claude', allowAll: true, shellWrite: true } }, claudeEnv);
  await run('activité de la CLI', path.join(FIX, 'fake-copilot.mjs'), async (panel, ctx) => {
    const done = (n) => panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    // Démarrage à froid : connecteurs GitHub pas chargés, la CLI est relancée et la demande reprise.
    const tok = `FROID-${Date.now()}`;
    // Pendant la relance, le « Info: Operation cancelled by user » de la 1re CLI ne doit jamais s'afficher.
    await panel.evaluate(() => { window.__cancelSeen = false; window.__cancelWatch = setInterval(() => { if ([...document.querySelectorAll('.msg.assistant .body')].some((b) => /cancelled/i.test(b.innerText))) window.__cancelSeen = true; }, 10); });
    await panel.fill('#input', tok); await panel.press('#input', 'Enter');
    await done(1);
    const cancelSeen = await panel.evaluate(() => { clearInterval(window.__cancelWatch); return window.__cancelSeen; });
    const coldBody = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).innerText);
    const coldSteps = await panel.$$eval('.msg.assistant', (e) => [...e.at(-1).querySelectorAll('.steps .step')].map((x) => x.textContent));
    verify('   démarrage à froid : réponse complète après relance', /^Tour/.test(coldBody.trim()) && !/Warning/.test(coldBody), '| sans étape d’indisponibilité', !coldSteps.some((t) => /indisponibles/.test(t)), '| sans texte d’annulation', !cancelSeen);
    const bg = await panel.evaluate(async (t) => (await (await import('/lib/providers.js')).chatTurn({ messages: [{ role: 'user', content: t }] })).text, `FROID-bg${Date.now()}`);
    verify('   démarrage à froid en tâche de fond : reprise', /^Tour/.test(bg.trim()));
    // Activité de la CLI : état en cours, étapes en clair, détail technique seulement avec le réglage.
    await panel.fill('#input', 'AVERTISSEMENT'); await panel.press('#input', 'Enter');
    await done(2);
    const warnBody = await panel.$$eval('.msg.assistant .body', (e) => e.at(-1).innerText);
    const warnSteps = await panel.$$eval('.msg.assistant', (e) => [...e.at(-1).querySelectorAll('.steps .step')].map((x) => x.textContent));
    verify('   avertissement de la CLI : hors de la réponse', /^Tour/.test(warnBody.trim()) && !/Warning/.test(warnBody), '| en étape', warnSteps.some((t) => /Connecteurs GitHub indisponibles/.test(t)));
    await panel.fill('#input', 'ACTIVITE'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => /Accès web : Recherche sur le web/.test(document.querySelector('.msg.live .live-status')?.textContent || ''));
    console.log('   activité: état en cours affiché'); // attendu juste au-dessus
    await done(3);
    const stepsTxt = await panel.$$eval('.msg.assistant:last-of-type .steps .step', (e) => e.map((x) => x.textContent));
    verify('   activité: étape web', stepsTxt.some((t) => t.includes('Accès web : Recherche sur le web')), '| pas d’étape technique', !stepsTxt.some((t) => /Réflexion|Plan|Lancement|Session/.test(t)), '| outil de Mia sans doublon', stepsTxt.filter((t) => /list_tabs|Onglets ouverts/.test(t)).length === 1, '| outil interne masqué', !stepsTxt.some((t) => /ToolSearch/.test(t)), '| plus d’état', !(await panel.$('.live-status')));
    verify('   étapes repliées:', await panel.$eval('.msg.assistant:last-of-type .steps-box', (d) => !d.open && /^\d+ étapes · /.test(d.querySelector('summary').textContent)), '| phrases non collées:', !/[a-z]\.[A-Z]/.test(await panel.$eval('.msg.assistant:last-of-type .body', (e) => e.innerText)));
    // Appel à valider abandonné par l'agent (délai dépassé) : la carte se retire, l'étape dit que rien n'a été écrit.
    await panel.fill('#input', 'EXPIRE'); await panel.press('#input', 'Enter');
    await panel.waitForSelector('.confirm');
    const gone = await panel.waitForFunction(() => !document.querySelector('.confirm'), null, { timeout: 8000 }).then(() => true, () => false);
    await done(4);
    verify('   appel abandonné par l’agent : carte retirée', gone, '| étape expirée', (await panel.$$eval('.msg.assistant .steps .step', (e) => e.map((x) => x.textContent))).some((t) => /validation expirée/.test(t)), '| aucun ticket créé', !/Expiré.*MIA-/.test(await panel.textContent('#messages')));
    // Agent silencieux plus de 10 s après un texte : la ligne d'état dit qu'il rédige, avec le temps écoulé.
    await panel.fill('#input', 'SILENCE'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => /rédige la suite…\s*1\d s/.test(document.querySelector('.msg.live .live-status')?.textContent || ''), null, { timeout: 20000 }).then(() => true, () => false)
      .then((seen) => verify('   silence de l’agent : « rédige la suite » avec le temps écoulé', seen));
    await done(5);
    verify('   silence : ligne d’état retirée à la fin', !(await panel.$('.live-status')));
    await ctx.serviceWorkers()[0].evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, showDetails: true } }); });
    await panel.reload(); await panel.waitForSelector('#model option', { state: 'attached' });
    await done(5); // la conversation revient avec l'onglet
    await panel.fill('#input', 'ACTIVITE encore'); await panel.press('#input', 'Enter'); await done(6);
    const det = await panel.$$eval('.msg.assistant:last-of-type .steps details', (e) => e.map((x) => x.textContent));
    verify('   détail technique: web dépliable', det.some((t) => /Recherche sur le web.*"query": "recette".*Trois résultats/s.test(t)), '| réflexion', det.some((t) => /Réflexion.*chercher la recette/s.test(t)), '| plan', det.some((t) => /Plan \(2 étapes\)/.test(t)), '| arguments de l’outil de Mia', det.some((t) => /list_tabs \{/.test(t)));
    await panel.screenshot({ path: shot('cli-activite-detail.png') });
  });
  // Page Confluence mise à jour par un connecteur MCP : largeur fixe rétablie par la session du navigateur.
  const b = `http://127.0.0.1:${server.address().port}`;
  await run('largeur des pages Confluence', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    await panel.fill('#input', `MAJ_PAGE-${server.address().port}`); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => /largeur de la page rétablie/.test(document.body.textContent), null, { timeout: 20000 }).catch(() => {});
    verify('   largeur fixe rétablie après la mise à jour MCP', props['content-appearance-published'].value === 'fixed-width' && props['content-appearance-draft']?.value === 'fixed-width',
      '| étape affichée', /Confluence : largeur de la page rétablie \(largeur fixe\)/.test(await panel.textContent('#messages')));
  }, { services: { jira: { baseUrl: `${b}/jira` }, confluence: { baseUrl: `${b}/wiki`, enabled: true } } });
  // Modèle par fonction : /todo part dans une seconde CLI lancée avec son modèle ; la première reste ouverte.
  await run('modèle par fonction', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    const send = async (text, n) => {
      await panel.fill('#input', text); await panel.press('#input', 'Enter');
      await panel.waitForTimeout(300);
      if (await panel.$eval('#input', (e) => e.value.trim())) await panel.press('#input', 'Enter'); // « /todo » : choix du skill, puis envoi
      await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length >= k && !document.querySelector('.msg.live'), n, { timeout: 30000 });
      return panel.$$eval('.msg.assistant .body', (e) => e.at(-1).innerText);
    };
    const first = await send('Bonjour', 1);
    const todo = await send('/todo', 2);
    const again = await send('Encore', 3);
    verify('   chat : modèle du sélecteur', /^Tour 1\./.test(first.trim()) && !/--model/.test(first),
      '| /todo : CLI lancée avec son modèle', /^Tour 1\./.test(todo.trim()) && /--model claude-y/.test(todo) && /Historique: true/.test(todo),
      '| retour au chat : première CLI gardée, historique repris', /^Tour 2\./.test(again.trim()) && !/--model/.test(again) && /Historique: true/.test(again));
  }, { features: { todo: true }, todoTabs: false, todoSources: { ids: ['chats'] }, taskModels: { todo: { 'copilot-cli': 'claude-y' } } });
  // Gmail par un connecteur : l'expéditeur, lu dans le résultat, décide si la conversation reste fiable (lib/guard.js).
  await run('mails Gmail', path.join(FIX, 'fake-copilot.mjs'), async (panel) => {
    const ask = async (text, n) => {
      await panel.fill('#input', text); await panel.press('#input', 'Enter');
      await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length >= k && !document.querySelector('.msg.live'), n, { timeout: 30000 });
      return panel.evaluate(async () => (await (await import('/lib/storage.js')).getConversations())[0].untrusted || '');
    };
    same('   expéditeur de confiance : conversation non marquée', await ask('GMAIL-paul@exemple.test', 1), '');
    same('   inconnu : marquée, avec son adresse', await ask('GMAIL-x@inconnu.test', 2), 'un mail de x@inconnu.test');
  }, { guard: { senders: ['exemple.test'] } });
  server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
