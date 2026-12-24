// Fil Activité de Teams (fausse page) : navigation, filtre @Mentions, lecture sans ouvrir les éléments.
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const PAGE = `<title>Microsoft Teams</title><style>body{display:flex;margin:0}nav{width:60px}#left{width:300px}#right{flex:1}</style>
<nav><button id="app-bar-14d6962d-6eeb-4f48-8890-de55454bb136" aria-label="Activité"></button><button aria-label="Conversation">c</button></nav>
<div id="left"><h2>Conversation</h2><ul><li>Chat avec Paul : salut</li></ul></div><div id="right">SharePoint Actualités Vie de l'Ã©quipe</div><script>
const ALL = [['Nicolas FAURE vous a mentionné', '13/11', "Erwan, pour Confluence, j'ai besoin de ton accord", 'TEAM_PROJET > Général', 1, 1], ['Robin a réagi', '12/11', 'pouce', 'Équipe', 0, 1], ['Léa vous a mentionné', '02/11', 'ancien message déjà lu', 'Mobile > Général', 1, 0]];
let f = { m: false, u: true }; let opened = 0;
function draw() { document.getElementById('left').innerHTML = '<h2>Activité</h2><button id="u" aria-pressed="' + f.u + '">Non lu(e)s</button><button id="m" aria-pressed="' + f.m + '">@Mentions</button><div role="list">' + ALL.filter((a) => (!f.m || a[4]) && (!f.u || a[5])).map((a) => '<div role="listitem" onclick="opened++"><b>' + a[0] + '</b><span>' + a[1] + '</span><p>' + a[2] + '</p><small>' + a[3] + '</small></div>').join('') + '</div>';
  document.getElementById('u').onclick = () => { f.u = !f.u; setTimeout(draw, 300); }; document.getElementById('m').onclick = () => { f.m = !f.m; setTimeout(draw, 300); }; }
document.querySelector('nav button').onclick = () => setTimeout(draw, 500);
</script>`;
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(PAGE); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('ta'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP teams.cloud.microsoft 127.0.0.1', '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const call = (args) => ext.evaluate(async (args) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit(await getSettings(), {}); return kit.run('tab_teams_activity', args); }, args);
  await sw.evaluate(() => chrome.storage.local.set({ settings: { todoTabs: false, services: { m365: { enabled: true } } } })); // l'outil va avec le service
  same('0. sans onglet Teams : message clair', await call({}), /onglet Teams/); same('   outil bien proposé', /^Outil inconnu/.test(await call({})), false);
  const teams = await ctx.newPage(); await teams.goto(base + '/v2/'); await ext.bringToFront();
  const run = (unreadOnly) => ext.evaluate(async ([url, unreadOnly]) => { const { readTeamsActivity } = await import('/lib/context.js'); const tab = (await chrome.tabs.query({})).find((t) => t.url === url); return readTeamsActivity({ tabId: tab.id, unreadOnly }); }, [base + '/v2/', unreadOnly]);
  let r = await run(false); same('1. toutes les mentions', [r.count, r.mentions, r.unread, r.scoped, r.text.split('\n').length], [2, 'actif', 'inactif', true, 2]);
  r = await run(true); same('2. non lues seulement', [r.unread, r.text], ['actif', "- Nicolas FAURE vous a mentionné13/11 | Erwan, pour Confluence, j'ai besoin de ton accord | TEAM_PROJET > Général"]);
  same('3. aucun élément ouvert (rien marqué comme lu)', await teams.evaluate(() => opened), 0);
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
