// Repères de l'en-tête (lib/headinfo.js) : semaine ISO, sprint déduit de Jira (Cloud et Data Center), cache, repères absents.
import assert from 'node:assert/strict';

let store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
    set: async (o) => { Object.assign(store, structuredClone(o)); },
  }, onChanged: { addListener() {} } },
  runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}` },
};
const { isoWeek, parseSprint, pickSprint, readSprint, refreshSprint, sprintStale, teamsIn, teamsJql, findTeams, teamsOfTicket, headItems, sprintStatus, SPRINT_TTL } = await import('../../lib/headinfo.js');
const { getSettings } = await import('../../lib/storage.js');

for (const [d, w] of [[[2026, 11, 28], 53], [[2027, 0, 3], 53], [[2027, 0, 4], 1], [[2024, 11, 30], 1], [[2021, 0, 1], 53], [[2026, 5, 15], 25]]) assert.equal(isoWeek(new Date(...d)), w, d.join('-'));

const DC = (id, name, goal, state = 'ACTIVE', start = '2026-12-21T09:00:00.000+01:00') => `com.atlassian.greenhopper.service.sprint.Sprint@1f[id=${id},rapidViewId=3,state=${state},name=${name},startDate=${start},endDate=2027-01-08T18:00:00.000+01:00,completeDate=<null>,activatedDate=<null>,sequence=${id},goal=${goal},autoStartStop=false,synced=false]`;
const s = parseSprint(DC(42, 'Sprint 42, équipe A', 'Hors ligne, puis [paiement]'));
assert.deepEqual([s.id, s.state, s.name, s.goal, s.end], ['42', 'active', 'Sprint 42, équipe A', 'Hors ligne, puis [paiement]', '2027-01-08T18:00:00.000+01:00']);
assert.equal(parseSprint(DC(1, 'A', '<null>')).goal, '');
assert.equal(parseSprint('illisible'), null);
const issue = (...v) => ({ fields: { customfield_7: v } });
assert.equal(pickSprint([issue(DC(1, 'A', '')), issue(DC(2, 'B', '')), issue(DC(2, 'B', ''), DC(3, 'C', '', 'CLOSED'))], 'customfield_7').name, 'B', 'le plus présent');
assert.equal(pickSprint([issue(DC(1, 'A', '')), issue(DC(2, 'B', '', 'ACTIVE', '2026-12-27T09:00:00.000+01:00'))], 'customfield_7').name, 'B', 'égalité : le dernier commencé');
assert.equal(pickSprint([issue(DC(3, 'C', '', 'CLOSED')), { fields: {} }], 'customfield_7'), null);

// Jira simulé.
let answer; const asked = [];
globalThis.fetch = async (url) => {
  const u = new URL(url); asked.push(u.pathname + (u.searchParams.get('jql') || ''));
  const body = answer(u);
  return { ok: !!body, status: body ? 200 : 404, redirected: false, url, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body || {}, text: async () => JSON.stringify(body || {}) };
};
const FIELDS = [{ id: 'summary' }, { id: 'customfield_7', schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } }];
store = { settings: { headInfo: { on: true }, services: { jira: { enabled: true, baseUrl: 'https://jira.exemple.test/' } } } };
const settings = await getSettings();
// Data Center : rien d'assigné, sprint des tickets suivis, objectif lu sur la fiche du sprint.
answer = (u) => (u.pathname.endsWith('/field') ? FIELDS : u.pathname.endsWith('/sprint/42') ? { goal: 'Hors ligne' }
  : u.pathname.endsWith('/search') ? { total: 1, issues: /assignee/.test(u.search) ? [] : [issue(DC(42, 'Sprint 42', ''))] } : null);
const found = await readSprint(settings);
assert.deepEqual([found.name, found.goal], ['Sprint 42', 'Hors ligne']);
answer = (u) => (u.pathname.endsWith('/field') ? [{ id: 'summary' }] : null);
assert.equal(await readSprint(settings), null, 'Jira sans sprint');
// Cloud.
const end = new Date(Date.now() + 5 * 86400000).toISOString();
answer = (u) => (u.pathname.endsWith('/field') ? FIELDS : { issues: [issue({ id: 7, state: 'active', name: 'Sprint 7', goal: 'Paiement', endDate: end })] });
await Promise.all([refreshSprint(settings), refreshSprint(settings)]);
assert.equal(asked.filter((a) => a.endsWith('/field')).length, 3, 'une seule lecture pour deux demandes simultanées');
assert.equal(store.headSprint.sprint.name, 'Sprint 7');

// Équipes suivies (champ Team) : tous leurs tickets comptent, l'emporte le sprint qui en a le plus ; changer d'équipe relit.
const CLOUD = { id: 'customfield_9', name: 'Team', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:atlassian-team' } };
assert.deepEqual(teamsIn({ fields: { a: { id: 'uuid-1', name: 'Paiement' }, b: '12', c: { id: '5', value: 'Mobile' }, d: null } }, ['a', 'b', 'c', 'd']), [{ field: 'a', id: 'uuid-1', name: 'Paiement' }, { field: 'b', id: '12', name: '' }, { field: 'c', id: 'Mobile', name: 'Mobile' }]);
assert.equal(teamsJql([{ field: 'customfield_9', id: 'uuid-1' }, { field: 'customfield_9', id: '12' }, { field: 'customfield_8', id: 'A "B"' }]), '(cf[9] in ("uuid-1", 12) OR cf[8] in ("A \\"B\\""))');
const team = (id, name) => ({ fields: { customfield_9: { id, name } } });
answer = (u) => (u.pathname.endsWith('/field') ? [...FIELDS, CLOUD] : u.pathname.endsWith('/issue/PROJ-3') ? team('u3', 'Data') : u.pathname.includes('/issue/') ? { fields: {} } : { issues: [team('u1', 'Paiement'), team('u2', 'Mobile'), team('u2', 'Mobile')] });
assert.deepEqual((await findTeams(settings)).map((t) => t.name), ['Mobile', 'Paiement'], 'la plus fréquente d’abord');
assert.deepEqual(await teamsOfTicket(settings, 'https://jira.exemple.test/browse/proj-3'), [{ field: 'customfield_9', id: 'u3', name: 'Data' }]);
await assert.rejects(teamsOfTicket(settings, 'PROJ-4'), /pas d’équipe/); await assert.rejects(teamsOfTicket(settings, 'bonjour'), /clé de ticket/);
answer = (u) => (u.pathname.endsWith('/field') ? [{ id: 'customfield_9', name: 'Team', schema: { custom: 'com.atlassian.teams:rm-teams-custom-field-team' } }] : u.pathname.endsWith('/team/12') ? { title: 'Équipe douze' } : { issues: [{ fields: { customfield_9: '12' } }] });
assert.deepEqual((await findTeams(settings)).map((t) => [t.id, t.name]), [['12', 'Équipe douze']], 'Data Center : nom lu à part');
const lead = { ...settings, headInfo: { ...settings.headInfo, teams: [{ field: 'customfield_9', id: 'u1', name: 'Paiement' }, { field: 'customfield_9', id: 'u2', name: 'Mobile' }] } };
assert.equal(sprintStale(lead, store.headSprint), true, 'équipes changées : à relire'); assert.equal(headItems(lead, store.headSprint).some((i) => i.id === 'sprint'), false, 'ancien sprint pas montré');
const sp = (id) => issue({ id, state: 'active', name: `Sprint ${id}`, goal: 'G' });
answer = (u) => (u.pathname.endsWith('/field') ? FIELDS : { issues: u.searchParams.get('jql').startsWith('(cf[9] in ("u1", "u2")) AND sprint in openSprints()') ? [sp(1), sp(2), sp(2)] : [sp(1)] });
assert.deepEqual([(await readSprint(lead)).name, (await readSprint(lead)).tickets], ['Sprint 2', 2]);
answer = (u) => (u.pathname.endsWith('/field') ? FIELDS : { issues: /assignee/.test(u.searchParams.get('jql')) ? [sp(1)] : [] });
assert.equal(await readSprint(lead), null, 'équipes sans sprint : pas de repli sur ses tickets');

// Cache : une heure, plus court après un échec ou une fin de sprint ; un échec garde le dernier sprint connu.
const c = store.headSprint; const min = 60000;
assert.deepEqual([sprintStale(settings, c, c.at + 59 * min), sprintStale(settings, c, c.at + SPRINT_TTL), sprintStale(settings, { ...c, error: 'x' }, c.at + 16 * min), sprintStale(settings, { ...c, sprint: { end: '2020-01-01' } }, c.at + 16 * min)], [false, true, true, true]);
store.headSprint.at = 0; answer = () => null; await refreshSprint(settings);
assert.equal(store.headSprint.sprint.name, 'Sprint 7'); assert.ok(sprintStatus(settings, store.headSprint).startsWith('Sprint non lu.'));

const now = new Date(2026, 11, 28, 9, 5);
assert.deepEqual(headItems(settings, store.headSprint, now).map((i) => i.text), ['09:05', 'lun. 28 déc.', 'S53', 'Sprint 7', 'Paiement']);
const withInfo = (h, jira = {}) => ({ ...settings, headInfo: { ...settings.headInfo, ...h }, services: { ...settings.services, jira: { ...settings.services.jira, ...jira } } });
assert.deepEqual(headItems(withInfo({ date: false }), null, now).map((i) => i.id), ['time', 'week'], 'sprint inconnu : absent');
assert.deepEqual(headItems(withInfo({}, { enabled: false }), store.headSprint, now).map((i) => i.id), ['time', 'date', 'week'], 'Jira coupé : pas de sprint');
assert.equal(sprintStale(withInfo({ sprint: false, goal: false }), null), false, 'sprint décoché : aucune lecture');
assert.match(sprintStatus(withInfo({}, { enabled: false }), null), /service Jira/);
// Anciens réglages, sans headInfo : rien d'affiché, rien de lu.
store = { settings: { services: { jira: { enabled: true, baseUrl: 'https://jira.exemple.test' } } } };
const old = await getSettings();
assert.deepEqual([headItems(old, c, now), sprintStale(old, null), sprintStatus(old, null)], [[], false, '']);
console.log('headinfo: ok');
