const { chromium } = require('playwright'); const https = require('https'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const now = Math.floor(Date.now() / 1000);
const tok = `h.${b64({ aud: 'https://ic3.teams.office.com', scp: 'Teams.AccessAsUser.All', exp: now + 3000, upn: 'e@corp' })}.s`;
const srv = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Teams</title><h1>Teams</h1>'); });
(async () => {
  await new Promise((r) => srv.listen(8443, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP teams.cloud.microsoft 127.0.0.1:8443', '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const teams = await ctx.newPage(); await teams.goto('https://teams.cloud.microsoft/v2/');
  await teams.evaluate((t) => localStorage.setItem('x-login.windows.net-accesstoken-5e3ce6c0-c-ic3', JSON.stringify({ credentialType: 'AccessToken', secret: t, target: 'ic3', expiresOn: String(Math.floor(Date.now() / 1000) + 3000) })), tok);
  same('jeton posé', await teams.evaluate(() => Object.keys(localStorage)), ['x-login.windows.net-accesstoken-5e3ce6c0-c-ic3']);
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  same('diagnostic : jeton Teams vu, inutilisable pour Graph', await ext.evaluate(async () => (await import('/lib/m365session.js')).m365SessionDiagnostic()), /1 jeton\(s\), aucun Graph utilisable :\s+- https:\/\/ic3\.teams\.office\.com · portées : Teams\.AccessAsUser\.All/);
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
