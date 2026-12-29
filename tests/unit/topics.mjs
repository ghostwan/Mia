// Suivi de sujets : lecture de la réponse du modèle, étape et alerte (fiches d'avant comprises), ordre, copie Markdown, suppression avec trace.
import assert from 'node:assert/strict';
const ok = (label, cond) => { console.log(label, cond); if (!cond) process.exitCode = 1; };
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => (k == null ? { ...store } : Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])]))),
  set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async () => {},
}, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p } };
const { isMine, parseFiche, parseSteps, headline, headKey, sortTopics, topicToMarkdown } = await import('../../lib/topicsdata.js');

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
// Étape et une seule alerte : l'attente la plus ancienne, sinon le blocage. Fiche détaillée d'avant : lue telle quelle.
const h = headline(topics[0]);
ok('3. étape, et celui qui m’attend avant le blocage:', h.step === 2 && h.alert.kind === 'attendu' && h.alert.qui === 'Sarah');
const seen = { ...topics[0], done: [{ kind: 'attendu', qui: 'Sarah', quoi: 'valider le design', at: 1 }] };
ok('   attente réglée : le blocage apparaît; réglé aussi, plus d’alerte:', headline(seen).alert.kind === 'bloquants'
  && headline({ ...seen, done: [...seen.done, { kind: 'bloquants', qui: '', quoi: 'Environnement de test indisponible', at: 1 }] }).alert === null);
const F = (data, more = {}) => ({ name: 'x', createdAt: 1, ...more, fiche: { at: 1, stepAt: more.stepAt, data: parseFiche(JSON.stringify(data)) } });
const old = headline(F({ etat: 'bloqué', avancement: [{ volet: 'A', niveau: 'recette' }, { volet: 'B', niveau: 'conception' }] }));
ok('   ancienne fiche « bloqué » : étape du volet le moins avancé, alerte sans texte:', old.step === 1 && old.alert.kind === 'bloquants');
ok('   sans fiche : ni étape ni alerte; livré : jamais d’alerte:', headline(topics[2]).step === -1 && headline(F({ etat: 'livré', attendu: [{ qui: 'a', quoi: 'b' }] })).alert === null);
ok('   phrase reformulée : pas un changement; étape changée : si:', headKey(F({ etat: 'recette', resume: 'a' })) === headKey(F({ etat: 'recette', resume: 'b' })) && headKey(F({ etat: 'recette' })) !== headKey(F({ etat: 'livré' })));
const trip = { name: 'Voyage', cadre: 'perso', steps: ['Idée', 'Réservations', 'Préparatifs', 'Terminé'] };
const at = (etat) => headline({ ...trip, fiche: { at: 1, data: parseFiche(JSON.stringify({ etat, attendu: [{ qui: 'a', quoi: 'b' }] }), trip.steps) } });
ok('   étapes propres au sujet : rang, casse et accents ignorés, la dernière termine (sans alerte):', at('reservations').step === 1 && at('TERMINE').over && at('TERMINE').alert === null && at('recette').step === -1);
ok('   étapes proposées : 3 à 6, sans doublon, sinon refusées:', parseSteps({ etapes: ['A', 'a', 'B', 'C'] }).join() === 'A,B,C' && parseSteps(['A', 'B']) === null && parseSteps('x') === null && parseSteps(['1', '2', '3', '4', '5', '6', '7']) === null);
ok('   profil : ses sujets et ceux d’avant, pas ceux de l’autre usage:', isMine({}, { topicsCadre: 'perso' }) && isMine({ cadre: 'pro' }, {}) && !isMine({ cadre: 'pro' }, { topicsCadre: 'perso' }) && !isMine({ cadre: 'perso' }, {}));
const now = Date.now(); const ago = (n) => now - n * 86400000;
const order = sortTopics([F({ etat: 'livré' }, { id: 'neuf', stepAt: ago(2) }), F({ etat: 'livré' }, { id: 'vieux', stepAt: ago(30) }), F({ etat: 'livré' }, { id: 'inconnu' }), F({ etat: 'recette' }, { id: 'calme' }),
  F({ etat: 'recette', bloquants: [{ texte: 'x', depuis: '2026-01-01' }] }, { id: 'stop' }), F({ etat: 'recette', attendu: [{ qui: 'a', quoi: 'b', depuis: '2026-12-05' }] }, { id: 'moi2' }), F({ etat: 'recette', attendu: [{ qui: 'a', quoi: 'b', depuis: '2026-12-01' }] }, { id: 'moi1' }), F({}, { id: 'arch', archived: true })], now);
ok('   ordre : on m’attend (le plus ancien d’abord), bloqué, calme, livré de la semaine:', order.open.map((t) => t.id).join() === 'moi1,moi2,stop,calme,neuf');
ok('   terminés : livrés plus tôt ou à une date inconnue, archivés:', order.finished.map((t) => t.id).sort().join() === 'arch,inconnu,vieux');
const md = topicToMarkdown(topics[0]);
ok('4. Markdown lisible : état, rubriques, « à confirmer » et sources:', /^# Paiement/.test(md) && /État : \*\*implémentation\*\*/.test(md) && /## On m'attend/.test(md) && /⚠️ à confirmer/.test(md) && /réunion « Point »/.test(md));
ok('   sujet sans fiche : message clair:', /pas encore de fiche/.test(topicToMarkdown(topics[2])));

const { upsertTopic, removeTopic, getTopics, fixFiche, markDone, topicSettings } = await import('../../lib/topics.js').catch(() => ({}));
if (upsertTopic) {
  const conf = { webSearch: true, services: { jira: { enabled: true }, m365: { enabled: true } }, copilotCli: { mcpOff: [{ name: 'x' }] }, topicsCadre: 'perso' };
  Object.defineProperty(conf, 'mcpSeen', { value: [{ name: 'Atlassian' }, { name: 'gmail' }, { name: 'plugin', label: 'Work IQ' }], enumerable: false });
  const p = topicSettings(conf);
  ok('profil perso : ni service ni connecteur du travail, ni recherche web:', !p.services.jira.enabled && !p.services.m365.enabled && !p.webSearch && p.copilotCli.mcpOff.map((m) => m.name).join() === 'x,Atlassian,plugin' && conf.services.jira.enabled);
  const home = topicSettings({ topicsCadre: 'perso', services: { m365: { enabled: true } }, copilotCli: {} });
  ok('   sans outil du travail, Outlook est le sien : gardé; profil pro : réglages intacts:', home.services.m365.enabled && (() => { const pro = { services: {} }; return topicSettings(pro) === pro; })());
  const t = await upsertTopic({ name: '  Paiement en un clic ', keywords: 'one click' });
  ok('5. sujet créé (nom nettoyé, dates):', t.name === 'Paiement en un clic' && !!t.createdAt && (await getTopics()).length === 1);
  const fx = await fixFiche(t.id, { etat: 'recette', mots_cles: 'one click, paiement', changes: [{ section: 'bloquants', action: 'add', item: { texte: 'API en panne', depuis: '2026-12-01' } }] });
  ok('   corrigé : étape datée, mots-clés, blocage daté:', fx.topic.fiche.stepAt > 0 && fx.topic.keywords === 'one click, paiement' && fx.topic.fiche.data.bloquants[0].depuis === '2026-12-01');
  const renamed = (await fixFiche(t.id, { etapes: ['Comparatif', 'Choix', 'Reçu'], etat: 'choix' })).topic;
  ok('   étapes changées depuis le chat:', headline(renamed).step === 1 && headline(renamed).steps.length === 3);
  const lifted = await markDone(t.id, 'bloquants', headline(fx.topic).alert); ok('   blocage levé:', headline(lifted).alert === null);
  await upsertTopic({ id: t.id, keywords: 'one click', archived: true });
  ok('   modifié sans perdre le reste:', (await getTopics())[0].keywords === 'one click' && (await getTopics())[0].archived === true);
  await assert.rejects(upsertTopic({ name: ' ' }), /nom/);
  await removeTopic(t.id);
  ok('   supprimé avec trace pour la synchronisation:', (await getTopics()).length === 0 && store.tombstones[t.id] > 0);
}
