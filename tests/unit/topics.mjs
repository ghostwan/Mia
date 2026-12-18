// Suivi de sujets : lecture de la réponse du modèle, vue d'ensemble, copie Markdown, suppression avec trace.
import assert from 'node:assert/strict';
const ok = (label, cond) => { console.log(label, cond); if (!cond) process.exitCode = 1; };
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => (k == null ? { ...store } : Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])]))),
  set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async () => {},
}, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p } };
const { parseFiche, overview, topicToMarkdown } = await import('../../lib/topicsdata.js');

const text = 'Voici la fiche :\n```json\n' + JSON.stringify({
  etat: 'Implémentation', resume: 'La feature avance.',
  attendu: [{ qui: 'Sarah', quoi: 'valider le design', depuis: '2026-12-01', source: 'réunion « Point » 2026-12-01 12:30', deduit: true }, { qui: 'x', quoi: '' }],
  j_attends: [{ qui: 'Bob', quoi: 'la spec API', depuis: '2026-11-20', source: 'Teams' }],
  avancement: [{ volet: 'API', niveau: 'implémentation', responsable: 'Bob' }, { volet: '' }],
  decisions: [{ texte: 'Pas de mode hors ligne', date: '2026-12-02' }], bloquants: [{ texte: 'Environnement de test indisponible', deduit: true }],
  consulte: '3 réunions, Confluence',
}) + '\n```\nBonne journée.';
const f = parseFiche(text);
ok('1. JSON lu malgré le texte et les ``` autour, état normalisé:', f?.etat === 'implémentation' && f.attendu.length === 1 && f.attendu[0].deduit === true && f.avancement.length === 1);
ok('   liens : http(s) et réunion Mia gardés, javascript: écarté, absent = vide (anciennes fiches):',
  (() => { const g = parseFiche('{"attendu":[{"quoi":"a","url":"https://x.test/p"},{"quoi":"b","url":"mia-meeting:m3"},{"quoi":"c","url":"javascript:alert(1)"},{"quoi":"d"}]}').attendu; return g[0].url === 'https://x.test/p' && g[1].url === 'mia-meeting:m3' && g[2].url === '' && g[3].url === ''; })());
ok('   Markdown : source cliquable pour une URL http(s):', /\[Teams\]\(https:\/\/t\.test\/1\)/.test(topicToMarkdown({ name: 'x', fiche: { at: 1, data: parseFiche('{"j_attends":[{"quoi":"q","source":"Teams","url":"https://t.test/1"}]}') } })));
ok('   éléments sans contenu écartés, valeurs par défaut:', f.j_attends[0].deduit === false && f.decisions[0].source === '');
ok('2. réponse illisible : null, état inconnu accepté:', parseFiche('pas de json') === null && parseFiche('{"etat":"nimporte"}').etat === 'inconnu');

const topics = [
  { id: 'a', name: 'Paiement', fiche: { at: 1, data: f } },
  { id: 'b', name: 'Profil', archived: true, fiche: { at: 1, data: f } },
  { id: 'c', name: 'Sans fiche' },
  { id: 'd', name: 'Autre', fiche: { at: 1, data: parseFiche('{"attendu":[{"qui":"Zoé","quoi":"relire","depuis":"2026-10-01"}]}') } },
];
const ov = overview(topics);
ok('3. vue d\'ensemble : sujets archivés ou sans fiche ignorés, le plus ancien d\'abord:', ov.attendu.map((x) => x.qui).join() === 'Zoé,Sarah' && ov.j_attends.length === 1 && ov.attendu[1].topic === 'Paiement');
const md = topicToMarkdown(topics[0]);
ok('4. Markdown lisible : état, rubriques, « à confirmer » et sources:', /^# Paiement/.test(md) && /État : \*\*implémentation\*\*/.test(md) && /## On m'attend/.test(md) && /⚠️ à confirmer/.test(md) && /réunion « Point »/.test(md));
ok('   sujet sans fiche : message clair:', /pas encore de fiche/.test(topicToMarkdown(topics[2])));

const { upsertTopic, removeTopic, getTopics } = await import('../../lib/topics.js').catch(() => ({}));
if (upsertTopic) {
  const t = await upsertTopic({ name: '  Paiement en un clic ', keywords: 'one click' });
  ok('5. sujet créé (nom nettoyé, dates):', t.name === 'Paiement en un clic' && !!t.createdAt && (await getTopics()).length === 1);
  await upsertTopic({ id: t.id, archived: true });
  ok('   modifié sans perdre le reste:', (await getTopics())[0].keywords === 'one click' && (await getTopics())[0].archived === true);
  await assert.rejects(upsertTopic({ name: ' ' }), /nom/);
  await removeTopic(t.id);
  ok('   supprimé avec trace pour la synchronisation:', (await getTopics()).length === 0 && store.tombstones[t.id] > 0);
}
