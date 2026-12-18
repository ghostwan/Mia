// Sources de /todo : réunions enregistrées par Mia (liste, transcription avec légende des noms), to-do lue en entier
// (ouvertes détaillées, anciennes en une ligne), fil d'activité Teams disponible sans le service Microsoft 365.
const { chromium } = require('playwright');
const { EXT, ID, tmp } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('todosrc'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const now = Date.now();
  const todos = Array.from({ length: 260 }, (_, i) => ({ id: `t${i}`, key: `k${i}`, title: `Tâche numéro ${i} ${'avec un titre assez long pour peser '.repeat(3)}`, source: 'manuel', sourceLabel: 'Saisie', done: i >= 20, doneAt: now - 3600000, createdAt: now - 86400000, updatedAt: now - 3600000 }));
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    settings: { features: { todo: true } },
    todos,
    recSettings: { nicknames: 'Camille Martin = Camille' },
    recMeetings: [
      { id: 'r1', title: 'Point produit', status: 'done', startedAt: now - 3600000, durationSec: 1800, crUrl: 'https://wiki.exemple.test/wiki/pages/9', segments: [{ t: 0, speaker: 'Camille', text: 'Erwan, tu peux relancer le fournisseur ?' }] },
      { id: 'r2', title: 'Vieille réunion', status: 'done', startedAt: now - 40 * 86400000, segments: [{ t: 0, speaker: 'Paul', text: 'x' }] },
    ],
  });
  const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/todo/todo.html`);
  const r = await p.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js');
    const { getSettings } = await import('/lib/storage.js');
    const kit = await getToolkit(await getSettings());
    return {
      names: kit.names,
      list: await kit.run('recorded_meetings', {}),
      transcript: await kit.run('recorded_meeting_transcript', { id: 'r1' }),
      missing: await kit.run('recorded_meeting_transcript', { id: 'zz' }),
      todo: await kit.run('todo_list', {}),
    };
  });
  console.log('réunions enregistrées: récentes seulement', r.list.includes('r1 | Point produit') && !r.list.includes('Vieille'), '| compte rendu', r.list.includes('wiki/pages/9'), '| personnes', r.list.includes('| Camille |'));
  console.log('   transcription avec légende', r.transcript.includes('Camille = Camille Martin') && r.transcript.includes('relancer le fournisseur'), '| inconnue', /introuvable/.test(r.missing));
  console.log('todo_list: pas tronquée', !r.todo.includes('résultat tronqué') && r.todo.includes('Ouvertes (20)') && r.todo.includes('Déjà traitées') && r.todo.includes('Tâche numéro 259'), `(${r.todo.length} car.)`);
  console.log('Teams: fil d’activité sans le service Microsoft 365 (module to-do)', r.names.includes('tab_teams_activity') && !r.names.includes('m365_session_check'));
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: false, services: false } } }));
  const bare = await p.evaluate(async () => (await (await import('/lib/tools.js')).getToolkit(await (await import('/lib/storage.js')).getSettings())).names);
  console.log('   socle seul : pas de fil d’activité', !bare.includes('tab_teams_activity'), '| réunions enregistrées toujours', bare.includes('recorded_meetings'));
  // Réglages : vider la to-do (confirmation sur la ligne), tâches marquées supprimées.
  await sw.evaluate(() => chrome.storage.local.set({ settings: { features: { todo: true } } }));
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${ID}/options/options.html#services`);
  await o.click('#todo-clear');
  console.log('vider: confirmation avec le nombre', (await o.textContent('#todo-clear-ask')).includes('Vider 260 tâches ?'), '| rien d’effacé avant', (await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos.filter((t) => !t.deleted).length)) === 260);
  await o.click('#todo-clear-yes');
  await o.waitForFunction(() => /vidées/.test(document.getElementById('todo-clear-result').textContent));
  const after = await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos);
  console.log('   vidée: toutes marquées supprimées, gardées pour la synchro', after.length === 260 && after.every((t) => t.deleted), '| collecte : plus reproposées', !(await p.evaluate(async () => { const { addTodos } = await import('/lib/todos.js'); return (await addTodos([{ title: 'Tâche numéro 3 avec un titre assez long pour peser avec un titre assez long pour peser avec un titre assez long pour peser ' }])).added.length; })));
  await o.waitForSelector('#todo-restore:not([hidden])');
  await o.click('#todo-restore');
  await o.waitForFunction(() => /restaurées/.test(document.getElementById('todo-clear-result').textContent));
  const back = await sw.evaluate(async () => (await chrome.storage.local.get('todos')).todos);
  console.log('   restaurer: les 260 reviennent', back.filter((t) => !t.deleted).length === 260, '| bouton masqué', await o.isHidden('#todo-restore'));
  // Vidage fait avant le champ « cleared » : reconnu à la date de suppression commune, pas une suppression isolée.
  const old = await p.evaluate(async () => { const { lastCleared } = await import('/lib/todos.js'); return lastCleared([{ id: 'a', deleted: true, updatedAt: 5 }, { id: 'b', deleted: true, updatedAt: 9 }, { id: 'c', deleted: true, updatedAt: 9 }, { id: 'd', updatedAt: 9 }]).map((t) => t.id).join(); });
  console.log('   ancien vidage reconnu', old === 'b,c');
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
