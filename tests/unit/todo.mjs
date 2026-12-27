import assert from 'node:assert/strict';
const store = {};
globalThis.chrome = { storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, JSON.parse(JSON.stringify(o))) } }, runtime: { getURL: (p) => 'chrome-extension://x/' + p } };
const { addTodos, getTodos, updateTodo, similar, weekStart, isArchived, bucketOf } = await import('../../lib/todos.js');
// dédoublonnage
let r = await addTodos([{ title: 'Relire la PR de Léa', source: 'jira', key: 'jira:MIA-42', url: 'https://j/browse/MIA-42' }, { title: 'Envoyer le compte rendu du comité', source: 'reunion', source_label: 'Comité 09/11' }]);
assert.equal(r.added.length, 2);
r = await addTodos([{ title: 'Relire la pull request', source: 'jira', key: 'JIRA:mia-42' }, { title: 'Envoyer le compte-rendu du comité à l’équipe', source: 'reunion' }, { title: 'envoyer le compte rendu du comite', source: 'mail' }, { title: 'Préparer la démo', source: 'teams', due: '2026-11-20T10:00', url: 'javascript:alert(1)' }]);
assert.deepEqual(r.added.map((t) => t.title), ['Préparer la démo']); assert.equal(r.skipped.length, 3);
assert.equal(r.added[0].due, '2026-11-20'); assert.equal(r.added[0].url, '');
assert.equal(similar('Relancer Léa sur le budget', 'Relancer Paul sur le planning'), false);
// cochée ou supprimée : jamais rajoutée
const id = (await getTodos()).find((t) => t.title.startsWith('Préparer')).id;
await updateTodo(id, { done: true });
assert.equal((await addTodos([{ title: 'Préparer la démo', source: 'teams' }])).skipped[0].reason, 'déjà faite');
await updateTodo('k:jira-mia-42', { deleted: true });
assert.equal((await addTodos([{ title: 'Autre intitulé', source: 'jira', key: 'jira:MIA-42' }])).skipped[0].reason, 'supprimée');
// semaines : mardi 10 nov. 2026
const tue = new Date(2026, 10, 10, 15).getTime();
assert.equal(new Date(weekStart(tue)).toDateString(), new Date(2026, 10, 9).toDateString());
assert.equal(new Date(weekStart(new Date(2026, 10, 15, 23).getTime())).toDateString(), new Date(2026, 10, 9).toDateString()); // dimanche
assert.equal(isArchived({ done: true, doneAt: new Date(2026, 10, 9, 8).getTime() }, tue), false);   // fait lundi : encore visible
assert.equal(isArchived({ done: true, doneAt: new Date(2026, 10, 8, 22).getTime() }, tue), true);   // fait dimanche dernier : archivé
assert.equal(isArchived({ done: false }, tue), false);
assert.deepEqual(['2026-11-09', '2026-11-10', '2026-11-15', '2026-11-16', ''].map((due) => bucketOf({ due }, tue)), ['late', 'week', 'week', 'later', 'none']);
console.log('unit todo OK');

// Conversation d'origine d'une tâche « Chat Mia » : champ convId, sinon (tâches anciennes) le seul titre identique.
{
  const { todoConv } = await import('../../lib/todos.js');
  const convs = [{ id: 'c1', title: 'Planning' }, { id: 'c2', title: 'Daily' }, { id: 'c3', title: 'Daily' }, { id: 'c4', title: 'Secret', private: true }];
  assert.equal(todoConv({ convId: 'c2', source: 'chat' }, convs)?.id, 'c2');
  assert.equal(todoConv({ convId: 'disparue', source: 'chat', sourceLabel: 'Planning' }, convs), null);
  assert.equal(todoConv({ source: 'chat', sourceLabel: 'Planning' }, convs)?.id, 'c1');
  assert.equal(todoConv({ source: 'chat', sourceLabel: 'Daily' }, convs), null, 'titre ambigu : pas de lien');
  assert.equal(todoConv({ source: 'jira', sourceLabel: 'Planning' }, convs), null);
  assert.equal(todoConv({ convId: 'c4', source: 'chat' }, convs), null, 'conversation privée : pas de lien');
  const { added } = await addTodos([{ title: 'Rappeler Paul', source: 'chat' }, { title: 'Corriger MIA-7', source: 'jira', url: 'https://j/browse/MIA-7' }], { convId: 'c9' });
  assert.equal(added.find((t) => t.source === 'chat').convId, 'c9');
  assert.equal(added.find((t) => t.source === 'jira').convId, undefined);
  console.log('conversation d’origine : ok');
}

{
  // Tâche écrite par un ordinateur dont l'horloge avance : la cocher ici reste la version la plus récente.
  const { added: [late] } = await addTodos([{ title: 'Horloge en avance', source: 'chat' }]);
  const ahead = Date.now() + 5 * 60000;
  const all = await getTodos(); all.find((t) => t.id === late.id).updatedAt = ahead;
  await chrome.storage.local.set({ todos: all });
  assert.ok((await updateTodo(late.id, { done: true })).updatedAt > ahead);
  console.log('horloges décalées : ok');
}
