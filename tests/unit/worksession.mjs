// Séances de travail avec Mia (lib/worksession.js) : temps libre, tâches qui pressent, conversation préparée, réservation validée.
import assert from 'node:assert';
const store = { settings: { features: { todo: true }, dashboard: { source: 'google' }, experimental: { trial: true } } }; const alarms = []; const tabs = [];
globalThis.chrome = { runtime: { id: 'x', getURL: (p) => `chrome-extension://x/${p}` }, alarms: { create: async (n, o) => alarms.push([n, o.when]) }, tabs: { create: async ({ url }) => tabs.push(url), query: async () => [] }, storage: { onChanged: { addListener() {} }, session: { get: async () => ({}), set: async () => {} },
  local: { get: async (k) => { const ks = k == null ? Object.keys(store) : typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k); return structuredClone(Object.fromEntries(ks.filter((x) => x in store).map((x) => [x, store[x]]))); }, set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete store[x]; } } } };
const { freeSlots, workDays, pressing, sessionTools, sessionOf } = await import('../../lib/worksession.js'); const { parseSlots, sessionAsk } = await import('../../lib/widgets.js'); const { getSettings } = await import('../../lib/storage.js'); const { contextConv, eventContext } = await import('../../lib/convcontext.js'); const { READ_ONLY } = await import('../../lib/routines.js');

const t = (h, m = 0, d = 13) => new Date(2099, 0, d, h, m).getTime(); // mardi 13 janvier 2099
const show = (list) => list.map((s) => [s.start, s.end].map((x) => new Date(x).toTimeString().slice(0, 5)).join('-'));
const day = t(12); const early = t(6);
assert.deepStrictEqual(show(freeSlots([], day, { now: early })), ['09:00-12:30', '13:30-18:00']);
assert.deepStrictEqual(show(freeSlots([{ start: t(9), end: t(9, 20) }, { start: t(11), end: t(12) }, { start: t(11, 30), end: t(14, 5) }, { start: t(17), end: t(19) }], day, { now: early })), ['09:30-11:00', '14:15-17:00'], 'chevauchements, quart d’heure');
assert.deepStrictEqual(show(freeSlots([{ start: t(0), end: t(23, 59), subject: 'Congés de Paul' }, { start: t(14), end: t(18), subject: 'Annulé : Revue' }], day, { now: t(15, 2) })), ['15:15-18:00'], 'journée entière et annulé ne bloquent pas ; jamais dans le passé');
assert.deepStrictEqual(freeSlots([], day, { now: t(17, 30) }), []);
const days = workDays(3, t(17, 45, 16)).map((x) => new Date(x).getDay()); assert.ok(days.length === 3 && !days.includes(0) && !days.includes(6)); assert.notStrictEqual(new Date(workDays(1, t(17, 45))[0]).getDate(), 13, 'journée finie : le lendemain');
assert.deepStrictEqual(pressing([{ id: 'a', title: 'x' }, { id: 'b', due: '2099-01-20' }, { id: 'c', due: '2099-01-14' }, { id: 'd', due: '2099-01-01' }, { id: 'e', done: true, due: '2099-01-13' }, { id: 'f', private: true, due: '2099-01-13' }, { id: 'g', doing: 1 }], early).map((x) => x.id), ['d', 'c', 'b', 'g', 'a']);
const w = parseSlots('{"seance":true,"titre":"Panier","tache":"t1","duree":60,"creneaux":["2099-01-13T14:00"]}'); assert.ok(w.work && w.todo === 't1'); assert.match(sessionAsk(w, w.slots[0]), /sur « Panier » le mardi 13 janvier 2099 de 14:00 à 15:00 \(tâche id t1\)/); assert.ok(!('work' in parseSlots('{"creneaux":["2099-01-13T14:00"]}')));
assert.ok(READ_ONLY.test('work_slots') && !READ_ONLY.test('work_session'), 'une routine propose, ne réserve pas');

const settings = await getSettings(); assert.ok(settings.experimental.workSlots); const tools = sessionTools((n) => n); const ctx = { settings }; store.todos = [{ id: 't1', title: 'Corriger le panier', due: '2099-01-14', createdAt: 1 }];
const out = await tools.work_slots.run({ days: 1 }, ctx); assert.match(out, /illisible|→/); assert.match(out, /id t1 \| Corriger le panier \| échéance 2099-01-14/); assert.match(out, /"seance":true/);
const a = { title: 'Panier', start: '2099-01-13T14:00', minutes: 60, todo_id: 't1', prep: '## But\nTotal juste. Détail confidentiel.' };
assert.throws(() => tools.work_session.check({ ...a, start: '2020-01-01T10:00' }, ctx), /passé/); assert.throws(() => tools.work_session.check({ ...a, prep: '' }, ctx), /prep/); assert.throws(() => tools.work_session.check(a, { settings: {} }), /Google Agenda ou Outlook/);
await assert.rejects(tools.work_session.run(a, ctx), /non validé/);
store.dashboardAgendaDays = { [new Date(day).toDateString()]: { day: new Date(day).toDateString(), at: 1, events: [{ id: 'z', subject: 'Point', start: t(14, 30), end: t(15), attendees: [] }] } };
const card = await tools.work_session.confirm(a, ctx); assert.match(card.note, /« Point » est au même moment/); assert.match(card.fields[1].show(), /13 janvier.*60 min/);
const said = await tools.work_session.run({ ...a, title: 'Panier : total', ...card.pin }, ctx); const id = store.convIndex[0]; const conv = store[`conv:${id}`];
assert.ok(said.includes(id) && conv.messages.length === 2 && conv.messages[1].text === a.prep && conv.contexts.map((c) => c.kind).join() === 'event,todo'); assert.deepStrictEqual(alarms, [[`mia-seance:${id}`, t(14)]]); assert.strictEqual(sessionOf(alarms[0][0]), id); assert.strictEqual(sessionOf('autre'), '');
const url = new URL(tabs[0]); assert.ok(url.host === 'calendar.google.com' && url.searchParams.get('dates') === '20990113T140000/20990113T150000' && url.searchParams.get('details').includes(id) && !tabs[0].includes('confidentiel'));
// L'événement enregistré, relu dans l'agenda avec un autre identifiant, rouvre la même conversation.
assert.strictEqual(contextConv(eventContext({ id: 'google-123', subject: 'Panier : total', start: t(14), end: t(15) }), [conv])?.id, id);
console.log('Séances de travail : OK');
