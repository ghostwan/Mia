// Onglets Teams et Outlook (fausses pages) : conversations Teams listées puis ouvertes (tab_teams_chats) ;
// boîte de réception d'Outlook listée, Prioritaire et Autres, liste défilée, sans ouvrir de mail (tab_outlook_inbox).
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, shot, verify } = require('../lib');

const TEAMS = `<title>Microsoft Teams</title><style>body{display:flex;margin:0;height:100vh}nav{width:60px}#left{width:320px}#right{flex:1}</style>
<nav><button aria-label="Activité">a</button><button id="app-bar-86fcd49b-61a2-4701-b771-54728cd291fb" aria-label="Conversation">c</button></nav>
<div id="left">Accueil</div><div id="right" role="main">Bienvenue</div><script>
const CHATS = { 'Léa Martin': ['Léa : Erwan, tu peux valider la PR #42 avant ce soir ?', 'Moi : oui je regarde'], 'Équipe Orion': ['Paul : qui prend la démo de jeudi ?', 'Paul : Erwan tu peux envoyer le planning ?'], 'Robin': ['Robin : merci pour hier'] };
let opened = [];
document.getElementById('app-bar-86fcd49b-61a2-4701-b771-54728cd291fb').onclick = () => setTimeout(() => {
  document.getElementById('left').innerHTML = '<h2>Conversation</h2><div role="tree">' + Object.entries(CHATS).map(([n, m], i) => '<div role="treeitem" data-n="' + n + '"><b>' + n + '</b><p>' + m.at(-1) + '</p><small>' + (i ? 'hier' : '15:02') + '</small></div>').join('') + '</div>';
  for (const el of document.querySelectorAll('[role=treeitem]')) el.onclick = () => { opened.push(el.dataset.n); document.getElementById('right').textContent = 'Chargement'; setTimeout(() => { document.getElementById('right').innerHTML = CHATS[el.dataset.n].map((m) => '<div>' + m + '</div>').join(''); }, 400); };
}, 400);
</script>`;

const mails = (tab, n) => Array.from({ length: n }, (_, i) => [tab === 'P' ? `Expéditeur ${i}` : `Newsletter ${i}`, `${tab === 'P' ? 'Demande' : 'Promo'} ${i}`, i === 2 && tab === 'P' ? 'Peux-tu relire le budget avant vendredi ?' : 'texte', i < 3]);
const OUTLOOK = `<title>Courrier - Outlook</title><style>body{display:flex;margin:0;height:100vh}#folders{width:200px}#list{width:400px;height:300px;overflow-y:auto}.opt{height:40px}</style>
<div id="folders" role="tree"><div role="treeitem" title="Boîte de réception">Boîte de réception 3</div><div role="treeitem">Éléments envoyés</div></div>
<div><div><button role="tab" id="P" aria-selected="false">Prioritaire</button><button role="tab" id="A" aria-selected="true">Autres</button></div><div id="list">Brouillons</div></div><div id="read">Lecture</div><script>
const DATA = { P: ${JSON.stringify(mails('P', 25))}, A: ${JSON.stringify(mails('A', 4))} };
let tab = 'A'; let inbox = false; let opened = 0;
function draw() { if (!inbox) return; document.getElementById('P').setAttribute('aria-selected', tab === 'P'); document.getElementById('A').setAttribute('aria-selected', tab === 'A');
  document.getElementById('list').innerHTML = '<div role="listbox">' + DATA[tab].map((m) => '<div class="opt" role="option" aria-label="' + (m[3] ? 'Non lu ' : '') + m[0] + ' ' + m[1] + ' ' + m[2] + '">' + m[0] + '<br>' + m[1] + '</div>').join('') + '</div>';
  for (const o of document.querySelectorAll('[role=option]')) o.onclick = () => opened++; }
document.querySelector('[title="Boîte de réception"]').onclick = () => { inbox = true; setTimeout(draw, 300); };
document.getElementById('P').onclick = () => { tab = 'P'; setTimeout(draw, 200); }; document.getElementById('A').onclick = () => { tab = 'A'; setTimeout(draw, 200); };
</script>`;

const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(q.url.startsWith('/mail') ? OUTLOOK : TEAMS); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('wtr'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  await sw.evaluate(() => chrome.storage.local.set({ settings: { todoTabs: false, features: { todo: true, services: false } } }));
  const tools = await ext.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings(), {})).names; });
  verify('outils proposés avec le module to-do:', tools.includes('tab_teams_chats') && tools.includes('tab_outlook_inbox'));
  const noTab = await ext.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings(), {})).run('tab_outlook_inbox', {}); });
  verify('sans onglet Outlook : message clair', /Aucun onglet Outlook/.test(noTab));

  const teams = await ctx.newPage(); await teams.goto(base + '/v2/');
  const outlook = await ctx.newPage(); await outlook.goto(base + '/mail/');
  await ext.bringToFront();
  const tabId = (url) => ext.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, url);
  const t = await ext.evaluate(async (id) => { const { readTeamsChats } = await import('/lib/context.js'); return readTeamsChats({ tabId: id, open: ['lea', 'Orion', 'Inconnu'] }); }, await tabId(base + '/v2/'));
  verify('teams : 3 conversations listées', t.count === 3 && /Léa Martin \| Moi : oui je regarde \| 15:02/.test(t.list));
  verify('   ouvertes (sans accent ni casse) et lues', t.chats[0]?.name === 'Léa Martin' && /valider la PR #42/.test(t.chats[0].text) && /envoyer le planning/.test(t.chats[1]?.text) && !/Chargement/.test(t.chats[1].text));
  verify('   introuvable signalé', t.chats[2]?.error === 'conversation introuvable dans la liste', '| ouvertes dans la page :', (await teams.evaluate(() => opened)).join(', ') === 'Léa Martin, Équipe Orion');
  const o = await ext.evaluate(async (id) => { const { readOutlookInbox } = await import('/lib/context.js'); return readOutlookInbox({ tabId: id }); }, await tabId(base + '/mail/'));
  verify('outlook : boîte de réception, Prioritaire (liste défilée) et Autres', o.count === 29 && /^Prioritaire :\n- Non lu Expéditeur 0 Demande 0/.test(o.text) && /Expéditeur 24 Demande 24/.test(o.text) && /Autres :\n- Non lu Newsletter 0/.test(o.text));
  verify('   aperçu lu', /Peux-tu relire le budget avant vendredi/.test(o.text), '| aucun mail ouvert', await outlook.evaluate(() => opened) === 0, '| onglet Autres rétabli', await outlook.evaluate(() => tab) === 'A');
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
