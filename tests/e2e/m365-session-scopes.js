const { chromium } = require('playwright'); const https = require('https'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const now = Math.floor(Date.now() / 1000);
const mk = (scp) => `h.${b64({ aud: 'https://graph.microsoft.com', scp, exp: now + 3000, upn: 'e@corp' })}.s`;
const srv = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Teams</title><h1>Teams</h1>'); });
(async () => {
  await new Promise((r) => srv.listen(8443, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP teams.cloud.microsoft 127.0.0.1:8443', '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: false, services: true }, services: { m365: { enabled: true, session: true } } } })); // Outlook et Teams activés
  const teams = await ctx.newPage(); await teams.goto('https://teams.cloud.microsoft/v2/');
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const probe = async () => ({
    status: await ext.evaluate(async () => (await import('/lib/m365.js')).m365Status()),
    m365tools: await ext.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), services: { ...(await getSettings()).services, m365: { ...(await getSettings()).services.m365, enabled: true } } }, {}); return kit.names.filter((n) => /^(outlook|teams)_/.test(n)); }),
  });
  const set = (t) => teams.evaluate((t) => localStorage.setItem('x-login.windows.net-accesstoken-5e3ce6c0-c-g', JSON.stringify({ credentialType: 'AccessToken', secret: t, target: 'g', expiresOn: String(Math.floor(Date.now() / 1000) + 3000) })), t);
  await set(mk('User.Read Organization.Read User.Read.All')); let r = await probe();
  same('jeton d’annuaire seul : pas connecté, pas d’outil', [r.status, r.m365tools], [{ connected: false, mode: 'session-limited', account: 'e@corp' }, []]);
  await teams.evaluate(() => localStorage.clear()); await set(mk('Mail.Read Chat.Read User.Read')); await ext.evaluate(async () => (await import('/lib/m365session.js')).clearSessionToken()); r = await probe();
  same('jeton mails et chats : connecté', r.status, { connected: true, mode: 'session', account: 'e@corp' }); verify('   outils mails et messages', r.m365tools.includes('outlook_search') && r.m365tools.includes('teams_search'), r.m365tools.join());
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
