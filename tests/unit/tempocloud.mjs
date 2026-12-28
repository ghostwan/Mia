// Tempo Cloud : jeton exigé et envoyé à Tempo seulement, lecture paginée, clés de tickets lues dans Jira, saisie, refus parlants.
import lib from '../lib.js';
const { verify, same } = lib;
globalThis.chrome = { runtime: { getURL: (p = '') => p, getManifest: () => ({ version: '1' }) }, storage: { local: { get: async () => ({}), set: async () => {} }, session: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }, tabs: { query: async () => [] } };
const settings = { services: { jira: { enabled: true, baseUrl: 'https://acme.atlassian.net/' }, tempo: { enabled: true, token: ' TOK ', hoursPerDay: 7, defaultIssue: 'GEN-1', comment: '' } } };
const calls = []; let status = 200; let next = 'https://api.tempo.io/4/worklogs/user/me?offset=1'; let gone = false;
globalThis.fetch = async (url, opt = {}) => {
  calls.push({ url, auth: opt.headers?.Authorization || '', body: opt.body && JSON.parse(opt.body), credentials: opt.credentials });
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  const u = new URL(url);
  if (u.host === 'api.tempo.io') {
    if (status !== 200) return json({ errors: [{ message: 'Attribut Compte requis' }] }, status);
    if (opt.method === 'POST') return json({ tempoWorklogId: 1 });
    if (/user-schedule/.test(url)) return json({ results: [{ date: '2026-01-09', requiredSeconds: 25200, type: 'WORKING_DAY' }, { date: '2026-01-10', requiredSeconds: 0, type: 'NON_WORKING_DAY' }], metadata: {} });
    if (/offset=1/.test(url)) return json({ results: [{ issue: { id: 8 }, startDate: '2026-01-09', timeSpentSeconds: 1800 }], metadata: {} });
    return json({ results: [{ issue: { id: 7 }, startDate: '2026-01-09', timeSpentSeconds: 3600, description: 'Point' }], metadata: { next } });
  }
  if (/myself/.test(url)) return json({ accountId: 'me' });
  if (/search/.test(url)) return gone ? json({ errorMessages: ['absent'] }, 400) : json({ issues: [{ id: '7', key: 'PROJ-7', fields: {} }, { id: '8', key: 'PROJ-8', fields: {} }] });
  return json({ id: '42', key: 'GEN-1' });
};
const { tempoCloud } = await import('../../lib/tempocloud.js');
const { tempoDays, logTempo } = await import('../../lib/tools.js');
const at = (jira, token = '') => tempoCloud({ services: { jira: { baseUrl: jira }, tempo: { token } } });
same('Cloud reconnu', [at('https://acme.atlassian.net'), at('acme.atlassian.net/'), at('https://jira.acme.com'), at('https://jira.acme.com', 'x'), at('https://atlassian.net.pirate.test'), at('')], [true, true, false, true, false, false]);

const sheet = await tempoDays(settings, '2026-01-09', '2026-01-10');
same('feuille lue', sheet, { days: [{ date: '2026-01-09', required: 7, work: true, done: 1.5, logs: [{ seconds: 3600, issue: 'PROJ-7', comment: 'Point', hours: 1 }, { seconds: 1800, issue: 'PROJ-8', comment: '', hours: 0.5 }] }, { date: '2026-01-10', required: 0, work: false, done: 0, logs: [] }], unread: '' });
verify('jeton à Tempo seulement, sans cookie', calls.every((c) => (c.url.startsWith('https://api.tempo.io/4/') ? c.auth === 'Bearer TOK' && c.credentials === 'omit' : !c.auth)));
gone = true; same('ticket disparu : heures comptées', (await tempoDays(settings, '2026-01-09', '2026-01-10')).days[0].done, 1.5); gone = false;
calls.length = 0; next = 'https://pirate.test/4/worklogs';
verify('page suivante ailleurs : pas suivie, heures dites inconnues', !!(await tempoDays(settings, '2026-01-09', '2026-01-10')).unread && !calls.some((c) => /pirate/.test(c.url)));

calls.length = 0;
same('saisie', await logTempo(settings, [{ date: '2026-01-09', hours: 1.5, comment: 'Revue' }, { date: '2026-01-09', hours: 1, comment: '' }]), ['2026-01-09 : 1.5 h sur GEN-1', '2026-01-09 : 1 h sur GEN-1']);
same('corps envoyé', calls.filter((c) => c.body).map((c) => [c.url, c.body]), [['https://api.tempo.io/4/worklogs', { authorAccountId: 'me', issueId: 42, startDate: '2026-01-09', timeSpentSeconds: 5400, description: 'Revue' }], ['https://api.tempo.io/4/worklogs', { authorAccountId: 'me', issueId: 42, startDate: '2026-01-09', timeSpentSeconds: 3600 }]]);
const failed = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
status = 400; verify('refus : message de Tempo', /400 : Attribut Compte requis/.test(await failed(() => logTempo(settings, [{ date: '2026-01-09' }]))));
status = 401; verify('jeton expiré', /jeton refusé ou expiré/.test(await failed(() => tempoDays(settings, '2026-01-09', '2026-01-09'))));
status = 403; verify('droit manquant nommé', /« Schemes : voir »/.test(await failed(() => tempoDays(settings, '2026-01-09', '2026-01-09'))));
settings.services.tempo.token = ''; calls.length = 0;
verify('sans jeton : dit, rien d’appelé', /demande un jeton/.test(await failed(() => tempoDays(settings, '2026-01-09', '2026-01-09'))) && !calls.length);
