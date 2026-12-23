// Rien ne se perd : gestes faits pendant une synchronisation, deux ordinateurs, écritures simultanées, conversation continuée
// ailleurs. Chaque cas a réellement perdu des données avant le verrou du stockage (lib/lock.js) et la fusion par élément.
import { hook, device, on, wait, file, raw, stat } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;
const A = device(); globalThis.chrome = A;
const st = await import('../../lib/storage.js');
const { githubSync } = await import('../../lib/githubsync.js');
const { addTodos, updateTodo, getTodos } = await import('../../lib/todos.js');
const { learnVoice, renameVoice, forgetVoice, importVoices } = await import('../../lib/voices.js');
const conv = (id, ...texts) => ({ id, title: id, messages: texts.map((t, i) => ({ role: i % 2 ? 'assistant' : 'user', text: t })) });

// 1. Gestes faits pendant les téléchargements d'une synchronisation.
await on(A, async () => {
  await st.saveConversation(conv('c1', 'q1', 'r1')); await st.saveConversation(conv('c2', 'à supprimer', 'r'));
  await addTodos([{ title: 'Avant' }]); await st.addMemories(['Souvenir avant']); await githubSync();
  hook.fn = async () => {
    await addTodos([{ title: 'Pendant' }]); await st.addMemories(['Souvenir pendant']);
    await st.saveConversation(conv('c3', 'nouvelle')); await st.deleteConversation('c2');
    await st.saveConversation(conv('c1', 'q1', 'r1', 'q2', 'r2'));
  };
  await githubSync();
  same('pendant la synchro : tâches', (await getTodos()).map((t) => t.title).sort(), ['Avant', 'Pendant']);
  same('   conversations : nouvelle, suite, suppression', (await st.getConversations()).map((c) => `${c.id}:${c.messages.length}`).sort(), ['c1:4', 'c3:1']);
  await githubSync();
  verify('   suppression gardée au tour suivant', !(await st.getConversations()).some((c) => c.id === 'c2'));
  same('   souvenir envoyé aux autres', file('memories.json').map((m) => m.text), ['Souvenir avant', 'Souvenir pendant']);
});

// 2. Deux ordinateurs : souvenirs et skills de chacun réunis ; retraits propagés.
const B = device();
await on(B, githubSync);
const skill = (id, prompt = id) => ({ id, name: id, prompt });
await on(A, async () => { await st.getCustomSkills(); await st.saveCustomSkills([skill('skillA')]); await st.addMemories(['de A']); await githubSync(); });
await wait();
await on(B, async () => { await st.getCustomSkills(); await st.saveCustomSkills([skill('skillB')]); await st.addMemories(['de B']); await githubSync(); });
await on(A, githubSync);
for (const [n, d] of [['A', A], ['B', B]]) await on(d, async () => {
  same(`${n} : skills des deux`, (await st.getCustomSkills()).map((s) => s.id).sort(), ['skillA', 'skillB']);
  verify('   souvenirs des deux', ['de A', 'de B'].every((t) => d.store.memories.some((m) => m.text === t)));
});
await on(B, async () => {
  await st.saveCustomSkills((await st.getCustomSkills()).filter((s) => s.id !== 'skillA').map((s) => ({ ...s, prompt: 'v2' })));
  await st.deleteMemory(B.store.memories.find((m) => m.text === 'de A').id); await githubSync();
});
await on(A, async () => {
  await githubSync();
  same('retrait et modification reçus', (await st.getCustomSkills()).map((s) => `${s.id}:${s.prompt}`), ['skillB:v2']);
  verify('   souvenir oublié partout', !A.store.memories.some((m) => m.text === 'de A'));
  const n = stat.commits; await githubSync(); await on(B, githubSync); await githubSync();
  verify('sans changement : aucun commit', stat.commits === n);
});

// 3. Données d'avant (sans date ni trace) : gardées telles quelles.
const OLD = device({}, { memories: [{ id: 'vieux', text: 'Ancien', ts: 1 }], customSkills: [skill('ancien')], syncStamps: { memories: 5, customSkills: 5 } });
await on(OLD, async () => { await githubSync(); verify('ancien ordinateur : ses skills et souvenirs rejoignent les autres', OLD.store.customSkills.length === 2 && OLD.store.memories.some((m) => m.text === 'Ancien') && OLD.store.memories.some((m) => m.text === 'de B')); });

// 4. Écritures simultanées.
await on(A, async () => {
  await addTodos(['un', 'deux', 'trois'].map((title) => ({ title: `Tâche ${title}` })));
  const ids = (await getTodos()).filter((t) => t.title.startsWith('Tâche')).map((t) => t.id);
  await Promise.all(ids.map((id) => updateTodo(id, { done: true })));
  verify('trois tâches cochées à la fois : trois cochées', (await getTodos()).filter((t) => ids.includes(t.id) && t.done).length === 3);
});

// 5. Conversation ouverte dans deux panneaux (ou continuée sur un autre ordinateur), puis reprise.
await on(A, async () => {
  await st.saveConversation(conv('x', 'q1', 'r1'));
  const open = async () => st.seenConversation(structuredClone((await st.getConversations()).find((c) => c.id === 'x')));
  const [p1, p2] = [await open(), await open()];
  p2.messages.push({ role: 'user', text: 'suite B' }, { role: 'assistant', text: 'réponse B' }); await st.saveConversation(p2);
  p1.messages.push({ role: 'user', text: 'suite A' }); await st.saveConversation(p1);
  same('deux panneaux : les deux suites gardées', (await open()).messages.map((m) => m.text), ['q1', 'r1', 'suite B', 'réponse B', 'suite A']);
  const p3 = await open(); p3.messages.pop(); p3.messages.push({ role: 'user', text: 'refaite' }); await st.saveConversation(p3);
  same('réponse régénérée : l’ancienne ne revient pas', (await open()).messages.map((m) => m.text).slice(-2), ['réponse B', 'refaite']);
});

// 6. Voix remises à leur nom, ou réimportées après un oubli ; mémoire pleine ; horloge d'un autre ordinateur en avance.
const V = device({ voices: true }, {}); const vec = [1, 0, 0];
await on(V, async () => {
  await learnVoice('Tom', vec); await renameVoice('Tom', 'Thomas'); await wait(); await renameVoice('Thomas', 'Tom'); await githubSync();
  verify('voix remise à son nom : gardée', !!V.store.voices.Tom);
  await learnVoice('Léa', vec); const saved = { voices: { Léa: { vec, n: 3, at: 1 } } }; await forgetVoice('Léa'); await wait(); await importVoices(saved); await githubSync();
  verify('voix réimportée après un oubli : gardée', !!V.store.voices.Léa);
  V.store.memories = Array.from({ length: st.MEMORIES_MAX }, (_, i) => ({ id: `m${i}`, text: `s${i}`, ts: i + 1 }));
  const r = await st.addMemories(['de trop']);
  verify('mémoire pleine : dite, et rien d’oublié', r.full && !r.added.length && V.store.memories[0].text === 's0' && V.store.memories.length === st.MEMORIES_MAX);
  V.store.conversations = [{ ...conv('futur', 'q'), updatedAt: Date.now() + 600000 }]; await st.deleteConversation('futur');
  verify('supprimée malgré une horloge en avance', V.store.tombstones.futur >= Date.now() + 500000);
});

// 7. Un ordinateur resté à une version précédente écrit sans date ni trace de suppression : rien n'est annulé, aucun commit en boucle.
const N = device(), P = device(); // N à jour, P « précédente » : elle écrit directement ses listes
const both = async () => { await wait(); await on(P, githubSync); await wait(); await on(N, githubSync); await wait(); await on(P, githubSync); };
const raws = (d, key, fn) => on(d, async () => d.storage.local.set({ [key]: fn(structuredClone(d.store[key])) }));
await on(N, async () => { await st.getCustomSkills(); await st.saveCustomSkills([{ ...skill('vA'), icon: '⚡', description: 'sur\ndeux lignes' }, skill('vB')]); await st.addMemories(['Paris', 'Autre']); await githubSync(); });
await both();
let commits = stat.commits; await both(); await both();
verify('icône, description sur plusieurs lignes : aucun commit superflu', stat.commits === commits);
await on(N, async () => { await st.saveCustomSkills((await st.getCustomSkills()).map((s) => (s.id === 'vA' ? { ...s, prompt: 'modifié ici' } : s))); await githubSync(); });
await both();
verify('skill modifié ici : gardé, chez l’autre aussi', [N, P].every((d) => d.store.customSkills.find((s) => s.id === 'vA').prompt === 'modifié ici'), '| icône gardée', N.store.customSkills.find((s) => s.id === 'vA').icon === '⚡');
await raws(P, 'customSkills', (l) => l.filter((s) => s.id !== 'vB')); await raws(P, 'memories', (l) => l.filter((m) => m.text !== 'Autre').map((m) => (m.text === 'Paris' ? { ...m, text: 'Lyon' } : m)));
await both();
for (const [n, d] of [['à jour', N], ['précédent', P]]) verify(`ordinateur ${n} : retraits et modification sans date respectés`, !d.store.customSkills.some((s) => s.id === 'vB') && d.store.memories.some((m) => m.text === 'Lyon') && !d.store.memories.some((m) => ['Paris', 'Autre'].includes(m.text)));
commits = stat.commits; await both(); verify('   et plus aucun commit ensuite', stat.commits === commits);

// 8. Deux panneaux répondent en même temps : chaque réponse reste avec sa question.
await on(N, async () => {
  await st.saveConversation(conv('d', 'q', 'r'));
  const open = async () => st.seenConversation(structuredClone((await st.getConversations()).find((c) => c.id === 'd')));
  const [a, b] = [await open(), await open()];
  for (const m of [[a, 'user', 'Q1'], [b, 'user', 'Q2'], [a, 'assistant', 'A1'], [b, 'assistant', 'A2']]) { m[0].messages.push({ role: m[1], text: m[2] }); await st.saveConversation(m[0]); }
  same('deux réponses en parallèle : questions et réponses ensemble', (await open()).messages.map((m) => m.text), ['q', 'r', 'Q1', 'A1', 'Q2', 'A2']);
});

// 9. Dossier du dépôt de Mia (ancien réglage) : propre à chaque ordinateur, il ne part plus et celui d'un autre n'arrive plus.
const M1 = device({}, {}), M2 = device({}, {});
M1.store.settings.selfImprove = { dir: '/Users/un/mia' }; M2.store.settings.selfImprove = { dir: '/home/deux/mia' };
await on(M1, async () => { await githubSync(); await wait(); await st.saveSettings({ userName: 'Un' }); await githubSync(); });
verify('chemin du dépôt absent du dépôt de synchronisation', !JSON.stringify(file('state.json')).includes('/Users/un'));
await wait(); await on(M2, githubSync);
verify('   réglages reçus, sans le chemin de l’autre', M2.store.settings.userName === 'Un' && M2.store.settings.selfImprove.dir === '/home/deux/mia');

// 10. Dossiers de travail et des applications : propres à chaque ordinateur ; une version d'avant garde les siens.
const L1 = device(), L2 = device(), L3 = device();
await on(L1, async () => { await githubSync(); await wait(); await st.saveSettings({ copilotCli: { workdir: '/un/projets' }, apps: { dir: '/un/apps' }, userName: 'Local' }); await githubSync(); });
verify('dossiers absents du dépôt', !raw('state.json').includes('/un/'));
await on(L2, async () => { await st.saveSettings({ copilotCli: { workdir: '/deux/projets' } }); await wait(); await githubSync(); });
same('   autres réglages reçus, dossiers gardés', [L2.store.settings.userName, L2.store.settings.copilotCli.workdir, L2.store.settings.apps?.dir || ''], ['Local', '/deux/projets', '']);
await on(L3, githubSync); same('   nouvel ordinateur : dossiers par défaut', [L3.store.settings.userName, L3.store.settings.copilotCli.workdir, L3.store.settings.apps.dir], ['Local', '', '']);
// Dossier déposé par une version d'avant : laissé dans le dépôt (elle le relira), jamais repris ici.
const { mergeState } = await import('../../lib/sync.js');
const old = mergeState({ settings: { copilotCli: { workdir: '/ici' }, a: 2 }, syncStamps: { settings: 9 } }, { settings: { copilotCli: { workdir: '/ancien' }, a: 1 }, stamps: { settings: 5 } });
same('dossier d’une version d’avant : laissé au dépôt', [old.remote.settings.copilotCli.workdir, old.remote.settings.a], ['/ancien', 2]);
const got = mergeState({ settings: { copilotCli: { workdir: '/ici' } }, syncStamps: { settings: 5 } }, { settings: { copilotCli: { workdir: '/ancien' }, a: 3 }, stamps: { settings: 9 } });
same('   et ignoré à la réception', [got.local.settings.copilotCli.workdir, got.local.settings.a], ['/ici', 3]);
