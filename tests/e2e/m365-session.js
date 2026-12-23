// Accès Microsoft 365 par la session : lecture du cache MSAL dans l'onglet, appel Graph avec ce jeton.
const { chromium } = require('playwright'); const https = require('https'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (payload) => `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(payload)}.sig`;
const now = Math.floor(Date.now() / 1000);
const graphTok = jwt({ aud: 'https://graph.microsoft.com', scp: 'Chat.Read Mail.Read User.Read', exp: now + 3000, upn: 'erwan@corp.test' });
const graphOld = jwt({ aud: 'https://graph.microsoft.com', scp: 'User.Read', exp: now - 100 }); // expiré
const owaTok = jwt({ aud: 'https://outlook.office.com', scp: 'Mail.Read', exp: now + 3000 });
const chatTok = jwt({ aud: 'https://chatsvcagg.teams.microsoft.com', scp: 'Teamwork.Read Chat.ReadWrite', exp: now + 3600 });
let auth = '';
const srv = https.createServer(certs(), (q, r) => {
  if (q.url.startsWith('/v1.0/')) { auth = q.headers.authorization || ''; r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ displayName: 'Erwan', mail: 'erwan@corp.test', value: [{ subject: 'Budget', from: { emailAddress: { name: 'Paul' } } }] })); }
  if (q.url === '/inner') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end('<title>inner</title><script>localStorage.setItem("uid-login.windows.net-accesstoken-5e3ce6c0-corp-https://ic3.teams.office.com/.default", JSON.stringify({ credentialType: "AccessToken", secret: "HDR.eyJhdWQiOiJodHRwczovL2ljMy50ZWFtcy5vZmZpY2UuY29tIiwic2NwIjoiVGVhbXMuQWNjZXNzQXNVc2VyIiwiZXhwIjo5OTk5OTk5OTk5fQ.sig", target: "https://ic3.teams.office.com/.default", expiresOn: String(Math.floor(Date.now()/1000)+2700) }));</script>'); }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end('<title>Microsoft Teams</title><h1>Teams</h1>');
});
(async () => {
  await new Promise((r) => srv.listen(8443, '127.0.0.1', r)); const base = 'https://graph.microsoft.com';
  const ctx = await chromium.launchPersistentContext(tmp('ms'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP teams.cloud.microsoft 127.0.0.1:8443, MAP teams.microsoft.com 127.0.0.1:8443, MAP graph.microsoft.com 127.0.0.1:8443', '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const call = (fn) => ext.evaluate(async (fn) => { const m = await import('/lib/m365session.js'); return m[fn](); }, fn);
  same('0. sans onglet', await call('m365SessionDiagnostic'), /^Aucun onglet Microsoft ouvert\. Ouvre Teams ou Outlook/);
  const teams = await ctx.newPage(); await teams.goto('https://teams.cloud.microsoft/v2/');
  await teams.evaluate(async ([g, go, o, chatTok]) => {
    const home = 'uid.utid'; const env = 'login.windows.net'; const cid = '5e3ce6c0-2b1f-4285-8d4b-75ee78787346';
    localStorage.setItem(`${home}-${env}-accesstoken-${cid}-corp-chat.read mail.read user.read`, JSON.stringify({ credentialType: 'AccessToken', secret: g, target: 'Chat.Read Mail.Read User.Read', expiresOn: String(Math.floor(Date.now() / 1000) + 3000) }));
    localStorage.setItem(`${home}-${env}-accesstoken-${cid}-corp-user.read-old`, JSON.stringify({ credentialType: 'AccessToken', secret: go, target: 'User.Read', expiresOn: '1' }));
    localStorage.setItem(`${home}-outlook-accesstoken-${cid}-corp-mail.read`, JSON.stringify({ credentialType: 'AccessToken', secret: o, target: 'Mail.Read', expiresOn: String(Math.floor(Date.now() / 1000) + 3000) }));
    sessionStorage.setItem('whatever', 'not a token');
    // jeton du service de chat Teams, rangé dans IndexedDB (audience non-Graph, portées larges)
    await new Promise((res) => { const r = indexedDB.open('Teams:cache', 1); r.onupgradeneeded = () => r.result.createObjectStore('tokens'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('tokens', 'readwrite'); tx.objectStore('tokens').put({ credentialType: 'AccessToken', secret: chatTok, target: 'https://chatsvcagg.teams.microsoft.com/.default', expiresOn: String(Math.floor(Date.now() / 1000) + 3600) }, 'k1'); tx.oncomplete = () => { db.close(); res(); }; }; });
  }, [graphTok, graphOld, owaTok, chatTok]);
  await teams.waitForTimeout(1500);
  same('page Teams', teams.frames().map((f) => f.url()), ['https://teams.cloud.microsoft/v2/']);
  await ext.bringToFront();
  { const d = await call('m365SessionDiagnostic'); verify('1. diagnostic : 4 jetons, un Graph utilisable', /4 jeton\(s\), dont un Graph utilisable/.test(d), '| IndexedDB lue', /IndexedDB:Teams:cache\/tokens/.test(d), '| jetons jamais montrés', !/eyJ/.test(d)); }
  const tok = await ext.evaluate(async () => { const m = await import('/lib/m365session.js'); const t = await m.sessionGraphToken(); return t && { aud: t.aud, scopes: t.scopes, account: t.account }; });
  same('2. jeton Graph retenu (le plus de portées, non expiré)', tok, { aud: 'https://graph.microsoft.com', scopes: 'Chat.Read Mail.Read User.Read', account: 'erwan@corp.test' });
  const probe = await ext.evaluate(async () => { try { await (await import('/lib/m365session.js')).graphSessionFetch('/me'); return 'ok'; } catch (e) { return e.message; } });
  verify('3. appel Graph via session → atteint Graph avec le jeton (401 attendu sur jeton factice):', /^ok$|Microsoft Graph \d/.test(probe), '|', probe.slice(0, 50));
  // via les outils standards : m365Status connecté en mode session, outils M365 présents
  await sw.evaluate(() => chrome.storage.local.set({ settings: { services: { m365: { enabled: true } } } }));
  const st = await ext.evaluate(async () => { const { m365Status } = await import('/lib/m365.js'); return m365Status(); });
  const names = await ext.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), features: { todo: true, services: true, sprint: true } }, {}); return kit.names.filter((n) => /outlook|teams|meetings|m365|graph/.test(n)); });
  same('4. m365Status', st, { connected: true, mode: 'session', account: 'erwan@corp.test' }); verify('   outils activés', ['outlook_search', 'outlook_read', 'teams_search', 'teams_mentions', 'meetings_list'].every((n) => names.includes(n)));
  const mail = await ext.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), features: { todo: true, services: true, sprint: true } }, {}); try { return await kit.run('outlook_search', { query: 'budget' }); } catch (e) { return e.message; } });
  verify('5. outlook_search passe par la session Graph:', /Microsoft Graph \d|Budget/.test(mail), '|', mail.split('\n')[0].slice(0, 60));
  // jeton jamais stocké
  verify('6. jeton absent du stockage:', !/eyJ|accesstoken|secret/i.test(JSON.stringify(await sw.evaluate(() => chrome.storage.local.get(null)))));
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
