// Pagination Jira : Cloud (nextPageToken) et Data Center (startAt / total).
const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const N = 250; const hits = { cloud: [], dc: [] };
const issue = (n) => ({ key: `APP-${n}`, fields: { summary: `Ticket ${n}`, status: { name: 'To Do', statusCategory: { key: 'new' } }, updated: '2026-11-11T10:00:00.000+0000', issuetype: { name: 'Story' } } });
const server = http.createServer((req, res) => {
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const u = new URL(req.url, 'http://x'); const size = Number(u.searchParams.get('maxResults'));
  if (u.pathname === '/cloud/rest/api/2/search/jql') {
    const start = Number(u.searchParams.get('nextPageToken') || 0); hits.cloud.push(`${start}+${size}`);
    const end = Math.min(N, start + size);
    return json({ issues: Array.from({ length: end - start }, (_, i) => issue(start + i + 1)), ...(end < N ? { nextPageToken: String(end) } : { isLast: true }) });
  }
  if (u.pathname === '/dc/rest/api/2/search/jql') return json({}, 404);
  if (u.pathname === '/dc/rest/api/2/search') {
    const start = Number(u.searchParams.get('startAt') || 0); hits.dc.push(`${start}+${size}`);
    // Data Center plafonne ici ses pages à 50, quelle que soit la taille demandée.
    const end = Math.min(N, start + Math.min(50, size));
    return json({ startAt: start, total: N, issues: Array.from({ length: end - start }, (_, i) => issue(start + i + 1)) });
  }
  json({}, 404);
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('page'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage(); await page.goto(`chrome-extension://${ID}/options/options.html`);
  const run = (kind) => page.evaluate(async ([b, kind]) => {
    const { jiraIssues, JIRA_ALL, getToolkit } = await import('/lib/tools.js');
    const { getSettings } = await import('/lib/storage.js');
    const base = await getSettings(); // réglages complets (valeurs par défaut), comme dans l'extension
    const settings = { ...base, services: { ...base.services, jira: { baseUrl: `${b}/${kind}` }, confluence: { baseUrl: '' } } };
    const issues = await jiraIssues(`${b}/${kind}`, 'project = APP', { max: JIRA_ALL });
    const search = await (await getToolkit(settings, {})).run('jira_search', { query: 'ticket' });
    return { n: issues.length, distinct: new Set(issues.map((i) => i.key)).size, last: issues.at(-1).key, search: search.split('\n').length };
  }, [base, kind]);
  same('Cloud : 250 tickets en 3 pages', [await run('cloud'), hits.cloud], [{ n: 250, distinct: 250, last: 'APP-250', search: 1 }, ['0+100', '100+100', '200+100']]);
  same('Data Center : pages de 50 imposées par le serveur', [await run('dc'), hits.dc], [{ n: 250, distinct: 250, last: 'APP-250', search: 1 }, ['0+100', '50+100', '100+100', '150+100', '200+100']]);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
