// Rappels à heure dite (module Liste de tâches) : événement dans l'agenda de l'utilisateur. L'outil agenda_reminder
// ouvre le formulaire déjà rempli ; le prompt envoie d'abord vers un connecteur d'agenda quand il y en a un.
import assert from 'node:assert/strict';

let store = {};
const opened = [];
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
    set: async (o) => { Object.assign(store, structuredClone(o)); },
    remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
  }, onChanged: { addListener() {} } },
  runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}` },
  tabs: { create: async (o) => { opened.push(o.url); return { id: 1 }; } },
};
const { getSettings } = await import('../../lib/storage.js');
const R = await import('../../lib/reminders.js');
const { getToolkit } = await import('../../lib/tools.js');
const { buildSystemPrompt } = await import('../../lib/prompt.js');

// Date et heure locales ; une date qui n'existe pas est refusée.
const start = R.parseStart('2030-03-05T14:30');
assert.deepEqual([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), start.getMinutes()], [2030, 2, 5, 14, 30]);
for (const bad of ['', 'demain 14h', '2030-02-30T10:00', '2030-03-05T25:00', '2030-03-05']) assert.equal(R.parseStart(bad), null, bad);
assert.deepEqual([undefined, 0, 2, 30, 9999, 'x'].map(R.reminderMinutes), [15, 15, 5, 30, 480, 15]);

// Formulaires déjà remplis : heures sans fuseau (lues dans celui de l'agenda), texte encodé.
const g = new URL(R.reminderUrl({ calendar: 'google', title: 'Rappeler Léa & Paul', start, minutes: 15, details: 'Voir https://x/y?a=1' }));
assert.equal(g.origin + g.pathname, 'https://calendar.google.com/calendar/render');
assert.equal(g.searchParams.get('action'), 'TEMPLATE');
assert.equal(g.searchParams.get('text'), 'Rappeler Léa & Paul');
assert.equal(g.searchParams.get('dates'), '20300305T143000/20300305T144500');
assert.equal(g.searchParams.get('details'), 'Voir https://x/y?a=1');
const o = new URL(R.reminderUrl({ calendar: 'outlook', title: 'Appeler le dentiste', start: R.parseStart('2030-03-05T23:50'), minutes: 30 }));
assert.equal(o.origin + o.pathname, 'https://outlook.office.com/calendar/deeplink/compose');
assert.equal(o.searchParams.get('subject'), 'Appeler le dentiste');
assert.equal(o.searchParams.get('startdt'), '2030-03-05T23:50:00');
assert.equal(o.searchParams.get('enddt'), '2030-03-06T00:20:00', 'fin le lendemain');
assert.ok(!o.searchParams.has('body'));

// Agenda de l'utilisateur, d'après les réglages existants (aucun nouveau réglage).
assert.equal(R.reminderCalendar({}), '');
assert.equal(R.reminderCalendar({ dashboard: { source: 'google' } }), 'google');
assert.equal(R.reminderCalendar({ dashboard: { source: 'workiq' }, services: { m365: { enabled: true } } }), 'outlook');
assert.equal(R.reminderCalendar({ dashboard: { source: 'workiq' } }), '', 'Outlook et Teams non utilisés : pas d’agenda Outlook');
assert.equal(R.reminderCalendar({ dashboard: { source: 'auto' }, services: { m365: { enabled: true } } }), 'outlook');
const seen = (name) => ({ provider: 'copilot-cli', services: { m365: { enabled: /work/i.test(name), session: false } }, dashboard: { source: 'auto' }, mcpSeen: [{ name, label: name, status: 'connected' }] });
assert.equal(R.reminderCalendar(seen('google-calendar')), 'google');
assert.equal(R.reminderCalendar(seen('Work IQ')), 'outlook');
assert.equal(R.reminderCalendar({ provider: 'copilot-cli', dashboard: { source: 'auto' } }), '', 'connecteurs inconnus : on ne devine pas');

// Outil : avec le module Liste de tâches seulement.
store = { settings: { features: { todo: false, services: true } } };
assert.ok(!(await getToolkit(await getSettings())).names.includes('agenda_reminder'), 'sans la to-do : pas de rappel');
store = { settings: { features: { todo: true } } };
let kit = await getToolkit(await getSettings());
assert.ok(kit.names.includes('agenda_reminder'));
assert.equal(kit.confirmation('agenda_reminder'), undefined, 'rien n’est écrit par Mia : pas de carte');
// Agenda inconnu, heure passée ou mal écrite : rien ne s'ouvre, le modèle sait quoi corriger.
assert.match(await kit.check('agenda_reminder', { title: 'Appeler Paul', start: '2030-03-05T14:30' }), /Google Agenda ou Outlook/);
assert.match(await kit.check('agenda_reminder', { title: 'Appeler Paul', start: '2020-03-05T14:30', calendar: 'google' }), /déjà passée/);
assert.match(await kit.check('agenda_reminder', { title: 'Appeler Paul', start: 'à 14 h', calendar: 'google' }), /AAAA-MM-JJTHH:MM/);
assert.match(await kit.check('agenda_reminder', { title: ' ', start: '2030-03-05T14:30', calendar: 'google' }), /title/);
assert.equal(opened.length, 0);
assert.equal(await kit.check('agenda_reminder', { title: 'Appeler Paul', start: '2030-03-05T14:30', calendar: 'google' }), '');
let out = await kit.run('agenda_reminder', { title: 'Appeler Paul', start: '2030-03-05T14:30', calendar: 'google' });
assert.match(out, /Google Agenda : « Appeler Paul », mardi 5 mars à 14:30 \(15 min\)/);
assert.match(out, /Rien n'est encore enregistré/);
assert.ok(opened[0].startsWith('https://calendar.google.com/calendar/render?') && opened[0].includes('20300305T143000'));
assert.equal(await kit.label('agenda_reminder', { title: 'Appeler Paul' }), "Rappel dans l'agenda : Appeler Paul");
// Agenda connu par les réglages : pas besoin de le préciser.
store = { settings: { features: { todo: true }, dashboard: { source: 'outlook' } } };
kit = await getToolkit(await getSettings());
assert.equal(await kit.check('agenda_reminder', { title: 'Relancer le devis', start: '2030-03-05T09:00' }), '');
out = await kit.run('agenda_reminder', { title: 'Relancer le devis', start: '2030-03-05T09:00', minutes: 30 });
assert.match(out, /Outlook : « Relancer le devis ».*\(30 min\)/);
assert.ok(opened[1].startsWith('https://outlook.office.com/calendar/deeplink/compose?'));

// Prompt : rappel à heure dite = agenda (connecteur d'abord, validé par la carte), sans heure = tâche.
const rappels = /Rappels : .*heure précise.*agenda_reminder.*todo_add/;
store = { settings: { provider: 'copilot-cli', features: { todo: true } } };
let prompt = await buildSystemPrompt(await getSettings(), { tools: ['todo_add', 'agenda_reminder'] });
assert.match(prompt, rappels);
assert.match(prompt, /valide dans la carte/);
store = { settings: { provider: 'copilot-cli', copilotCli: { allowAll: true }, features: { todo: true } } };
prompt = await buildSystemPrompt(await getSettings(), { tools: ['todo_add', 'agenda_reminder'] });
assert.match(prompt, /accord écrit/, '« tout autoriser » : pas de carte, accord écrit');
assert.doesNotMatch(await buildSystemPrompt(await getSettings(), { tools: ['todo_add'] }), /Rappels :/);
console.log('unit reminders OK');
