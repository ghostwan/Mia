// Routines planifiées : échéances (jours, heure, rattrapage de 12 h, pas de double lancement), libellés, valeurs
// par défaut des enregistrements incomplets, outils autorisés (lecture seule).
import assert from 'node:assert';
const store = { routines: [{ id: 'old', prompt: 'x', time: 'n/a', days: [] }] };
globalThis.chrome = { storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } }, runtime: { getURL: (p) => p } };
const R = await import('../../lib/routines.js');

const [old] = await R.getRoutines();
assert.deepStrictEqual([old.time, old.days, old.enabled, old.convId], ['09:00', [1, 2, 3, 4, 5], false, 'routine-old'], 'valeurs par défaut');

const at = (s) => new Date(s).getTime();
const mon = { id: 'm', enabled: true, days: [1], time: '09:00', createdAt: at('2026-11-01T00:00'), lastRunAt: 0 };
assert.strictEqual(R.lastOccurrence(mon, at('2026-11-30T09:30')), at('2026-11-30T09:00'), 'lundi 30/11 9 h');
assert.strictEqual(R.lastOccurrence(mon, at('2026-11-30T08:59')), at('2026-11-23T09:00'), 'avant 9 h : lundi précédent');
assert.strictEqual(R.nextOccurrence(mon, at('2026-11-30T09:30')), at('2026-12-07T09:00'));
assert.ok(R.isDue(mon, at('2026-11-30T09:04')), 'due juste après');
assert.ok(R.isDue(mon, at('2026-11-30T20:00')), 'rattrapée le soir');
assert.ok(!R.isDue(mon, at('2026-11-30T21:01')), 'plus de 12 h : abandonnée');
assert.ok(!R.isDue({ ...mon, lastRunAt: at('2026-11-30T09:01') }, at('2026-11-30T09:30')), 'déjà lancée');
assert.ok(!R.isDue({ ...mon, enabled: false }, at('2026-11-30T09:04')), 'désactivée');
assert.ok(!R.isDue({ ...mon, createdAt: at('2026-11-30T09:10') }, at('2026-11-30T09:30')), 'créée après l’échéance : pas de rattrapage');

assert.strictEqual(R.scheduleLabel({ days: [1], time: '09:00' }), 'chaque lundi à 9 h');
assert.strictEqual(R.scheduleLabel({ days: [1, 2, 3, 4, 5], time: '08:30' }), 'en semaine à 8 h 30');
assert.strictEqual(R.scheduleLabel({ days: [0, 1, 2, 3, 4, 5, 6], time: '18:00' }), 'tous les jours à 18 h');

for (const ok of ['jira_search', 'read_tab', 'teams_mentions', 'gitlab_merge_requests', 'todo_list']) assert.ok(R.READ_ONLY.test(ok), ok);
for (const no of ['todo_add', 'jira_create_issue', 'confluence_create_page', 'open_tab', 'navigate_tab', 'create_web_page', 'watch_page', 'save_routine', 'tab_search', 'page_click', 'copy_to_clipboard', 'reload_extension', 'bigquery_query', 'skill_save', 'tempo_fill_timesheet']) assert.ok(!R.READ_ONLY.test(no), no);

assert.strictEqual(R.firstLine('## Priorités\n\n- **[PR 12](https://x)** attend ta relecture'), 'PR 12 attend ta relecture', 'titres sautés');
assert.strictEqual(R.firstLine('# Seul titre'), 'Seul titre');
await assert.rejects(R.upsertRoutine({ name: 'vide' }), /dire ce que Mia doit faire/);
const t = await R.addTemplate('brief');
assert.ok(t.agenda && !t.enabled && t.days.join() === '1,2,3,4,5', 'modèle brief désactivé, avec agenda');
assert.strictEqual((await R.addTemplate('brief')).id, t.id, 'modèle pas ajouté deux fois');
const on = await R.upsertRoutine({ id: t.id, enabled: true });
assert.ok(on.lastRunAt > 0, 'réactivée : pas de rattrapage immédiat');

// Exécution sans fin : arrêtée, avec une raison, et le travail en cours est prévenu.
let stopped = false;
await assert.rejects(R.bounded((signal) => new Promise(() => { signal.addEventListener('abort', () => { stopped = true; }); }), 20), /aucun résultat après/);
assert.ok(stopped, 'exécution abandonnée');
assert.strictEqual(await R.bounded(async () => 'ok', 1000), 'ok');
console.log('routines: ok');
