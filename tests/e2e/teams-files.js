// Fichiers d'une conversation Teams (fausse page) : PDF et Word repérés dans le panneau des messages (lien direct,
// carte de fichier avec son adresse en attribut, carte sans adresse), puis téléchargés et lus (tab_teams_files) ;
// un fichier qui demande la session du site est lu par un onglet en arrière-plan qui rejoue la connexion.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp } = require('../lib');

const TEAMS = (base) => `<title>Microsoft Teams</title><div id="left"><div role="treeitem">Léa : a partagé Ancien.pdf</div></div>
<div role="log" data-tid="message-pane-list-viewport">
  <div>Léa : voici le rapport <a href="${base}/sites/equipe/Shared%20Documents/Rapport%20T3.pdf">Rapport T3.pdf</a></div>
  <div data-tid="file-card" data-url="${base}/files/Specs.docx"><span title="Specs.docx">Specs.docx</span></div>
  <div><div aria-label="Budget.pdf, fichier PDF"><a href="${base}/sso/Budget.pdf">Ouvrir</a></div></div>
  <div title="Scan.pdf">Scan.pdf</div>
</div>`;

let pdf; let pdf2;
const docx = fs.readFileSync(path.join(FIX, 'transcript.docx'));
const srv = http.createServer((q, r) => {
  const base = `http://${q.headers.host}`;
  if (q.url.startsWith('/v2')) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(TEAMS(base)); }
  if (q.url.startsWith('/sites/')) { r.writeHead(200, { 'content-type': 'application/pdf' }); return r.end(pdf); }
  if (q.url === '/files/Specs.docx') { r.writeHead(200, { 'content-type': 'application/octet-stream' }); return r.end(docx); }
  if (q.url === '/sso/Budget.pdf') {
    // Navigation : la page de connexion pose la session ; téléchargement sans session : refusé.
    if (q.headers['sec-fetch-dest'] === 'document') { r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sso=1; Path=/' }); return r.end('<title>Connecté</title>ok'); }
    if (!/sso=1/.test(q.headers.cookie || '')) { r.writeHead(401); return r.end('non connecté'); }
    r.writeHead(200, { 'content-type': 'application/pdf' }); return r.end(pdf2);
  }
  r.writeHead(404); r.end();
});
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('tfiles'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const gen = await ctx.newPage();
  await gen.setContent('<h1>Rapport trimestriel</h1><p>Le chiffre d\'affaires progresse de 12 % au troisième trimestre.</p>'); pdf = await gen.pdf();
  await gen.setContent('<h1>Budget 2027</h1><p>Enveloppe validée : 48 000 euros pour l\'équipe.</p>'); pdf2 = await gen.pdf(); await gen.close();

  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const names = await ext.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings(), {})).names; });
  console.log('outil proposé sans module ni service', names.includes('tab_teams_files'));
  const run = (args) => ext.evaluate(async (a) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings(), {})).run('tab_teams_files', a); }, args);
  console.log('sans onglet Teams : message clair', /Aucun onglet Teams/.test(await run({})));

  const teams = await ctx.newPage(); await teams.goto(`${base}/v2/`);
  await ext.bringToFront();
  const tabId = await ext.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, `${base}/v2/`);
  const list = await run({ tab_id: tabId });
  console.log('liste : 4 fichiers du panneau des messages', ['Rapport T3.pdf', 'Specs.docx', 'Budget.pdf', 'Scan.pdf'].every((n) => list.includes(`- ${n}`)), '| hors liste des conversations', !/Ancien\.pdf/.test(list));
  console.log('   carte sans adresse signalée', /- Scan\.pdf \(adresse introuvable/.test(list));
  const read = await run({ tab_id: tabId, files: ['rapport', 'specs', 'Budget.pdf', 'scan', 'absent'] });
  if (process.env.VERBOSE) console.log(list, read);
  console.log('PDF lu (lien direct)', /### Rapport T3\.pdf[^\n]*\n[\s\S]*progresse de 12 %/.test(read));
  console.log('Word lu (adresse de la carte)', /### Specs\.docx \(http[^\n]*\n(?!\()/.test(read));
  console.log('PDF lu après connexion dans un onglet caché', /Enveloppe validée : 48 000 euros/.test(read));
  console.log('sans adresse / introuvable signalés', /### Scan\.pdf\n\(adresse du fichier introuvable/.test(read) && /### absent\n\(introuvable/.test(read));
  console.log('onglet caché refermé', (await ext.evaluate(async () => (await chrome.tabs.query({})).length)) === ctx.pages().length);
  const urls = await ext.evaluate(async () => { const { downloadUrls } = await import('/lib/teamsfiles.js'); return [
    downloadUrls('https://x.sharepoint.com/:b:/g/personal/a/EaBc?e=1'),
    downloadUrls('https://x-my.sharepoint.com/personal/a/Documents/Microsoft%20Teams%20Chat%20Files/R%C3%A9union.pdf'),
    downloadUrls('https://x.sharepoint.com/sites/s/_layouts/15/Doc.aspx?sourcedoc={AB-12}&file=Specs.docx'),
  ]; });
  console.log('sharepoint : lien de partage + download=1', urls[0][0] === 'https://x.sharepoint.com/:b:/g/personal/a/EaBc?e=1&download=1');
  console.log('   chemin direct → download.aspx?SourceUrl', urls[1][0] === 'https://x-my.sharepoint.com/_layouts/15/download.aspx?SourceUrl=%2Fpersonal%2Fa%2FDocuments%2FMicrosoft%20Teams%20Chat%20Files%2FR%C3%A9union.pdf');
  console.log('   Doc.aspx → download.aspx?UniqueId', urls[2][0] === 'https://x.sharepoint.com/sites/s/_layouts/15/download.aspx?UniqueId=AB-12');
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
