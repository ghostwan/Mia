const { chromium } = require('playwright'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');
(async () => { const ctx = await chromium.launchPersistentContext(tmp('links'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${ID}/options/options.html`); await p.waitForTimeout(800);
  await p.$eval('#gitlab-url', (i) => { i.value = 'https://gitlab.corp.test/'; }); await p.$eval('#dd-site', (i) => { i.value = 'app.datadoghq.eu'; }); await p.$eval('#bq-project', (i) => { i.value = 'mon-projet'; });
  const keys = await p.$$eval('[data-open]', (l) => l.map((a) => a.dataset.open));
  const urls = await p.evaluate((keys) => { const seen = {}; const orig = chrome.tabs.create; chrome.tabs.create = ({ url }) => { seen.last = url; }; const out = {}; for (const k of keys) { seen.last = null; document.querySelector(`[data-open="${k}"]`).click(); out[k] = seen.last || `(curseur dans ${document.activeElement.id})`; } chrome.tabs.create = orig; return out; }, keys);
  const x = `chrome-extension://${ID}`;
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  same('chaque lien des réglages mène au bon endroit (sans adresse réglée : curseur dans le champ)', sorted(urls), sorted({
    'diagnostic-page': `${x}/diagnostic/diagnostic.html`,
    'gh-token-new': 'https://github.com/settings/personal-access-tokens/new', 'jira-open': urls['jira-open'], 'confluence-open': urls['confluence-open'], 
    'entra-apps': 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', 'gitlab-open': 'https://gitlab.corp.test',
    'gitlab-token': 'https://gitlab.corp.test/-/user_settings/personal_access_tokens?name=Mia&scopes=read_api', 'bq-console': 'https://console.cloud.google.com/bigquery?project=mon-projet',
    'dd-open': 'https://app.datadoghq.eu', 'dd-api-keys': 'https://app.datadoghq.eu/organization-settings/api-keys', 'dd-app-keys': 'https://app.datadoghq.eu/personal-settings/application-keys',
    'chrome-extensions': 'chrome://extensions', 'chrome-shortcuts': 'chrome://extensions/shortcuts', 'usage-token-new': 'https://github.com/settings/personal-access-tokens/new', 'usage-page': `${x}/usage/usage.html`, 'topics-page': `${x}/topics/topics.html` }));
  verify('Jira et Confluence sans adresse : aucun onglet ouvert', ['jira-open', 'confluence-open'].every((k) => urls[k].startsWith('(curseur dans')));
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); })().catch((e) => { console.error('ECHEC', e); process.exit(1); });
