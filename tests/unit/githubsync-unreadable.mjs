// Fichier illisible dans le dépôt (JSON invalide, marqueurs de conflit, mauvais type) ou arbre git tronqué par l'API : la
// synchronisation s'arrête avant toute écriture, avec une erreur qui nomme le fichier. Avant, un fichier illisible passait pour
// « absent du dépôt » : skills et souvenirs étaient effacés ici, dans le dépôt, puis sur les autres ordinateurs.
import { device, on, file, raw, paths, stat, handCommit, head, cut } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;

const data = () => ({
  customSkills: [{ id: 'cr', name: 'CR', description: 'd', prompt: 'Fais le CR.' }, { id: 'brief', name: 'Brief', description: 'd', prompt: 'Brief.' }],
  memories: [{ id: 'm1', text: 'Équipe Orion', ts: 1 }, { id: 'm2', text: 'Préférence X', ts: 2 }],
  todos: [{ id: 't1', title: 'Relire', updatedAt: 5 }],
  conversations: [{ id: 'c1', updatedAt: 10, messages: [{ role: 'user', text: 'Bonjour' }] }],
  copilotAuth: { token: 'copilot-A' },
});
const A = device({ secrets: true }, data());
const B = device({ secrets: true });
globalThis.chrome = A;
const { githubSync, fromFiles, toFiles } = await import('../../lib/githubsync.js');
await on(A, githubSync);
await on(B, githubSync);
await on(A, githubSync);
verify('0. départ : B a reçu skills et souvenirs', B.store.customSkills?.length === 2, B.store.memories?.length === 2, B.store.conversations?.length === 1);

// Ce qu'un ordinateur garde, hors état de la synchronisation (seul endroit où l'erreur s'écrit).
const snapshot = (d) => JSON.stringify({ ...d.store, githubSyncStatus: null });
/** Synchronise `d` : rend le message d'erreur, et vérifie que rien n'a bougé, ni sur l'ordinateur ni dans le dépôt. */
async function refused(label, d) {
  const before = { local: snapshot(d), head: head(), commits: stat.commits, last: d.store.githubSyncStatus?.lastSync };
  const error = await on(d, githubSync).then(() => '', (e) => e.message);
  verify(`${label} : synchronisation refusée`, !!error, '| rien d\'écrit sur l\'ordinateur', snapshot(d) === before.local,
    '| ni dans le dépôt', head() === before.head, stat.commits === before.commits,
    '| erreur dans l\'état, dernière synchronisation gardée', d.store.githubSyncStatus?.error === error, d.store.githubSyncStatus?.lastSync === before.last);
  return error;
}
const good = Object.fromEntries(['state.json', 'memories.json', 'todos.json', 'conversations/c1.json', 'secrets.json'].map((p) => [p, raw(p)]));

// 1. state.json avec des marqueurs de conflit git : avant, tous les skills étaient effacés.
handCommit({ 'state.json': `<<<<<<< HEAD\n${good['state.json']}` });
let error = await refused('1. state.json illisible', A);
same('   message : fichier nommé, quoi faire', error, 'Fichier illisible dans le dépôt : state.json. Rien n’a été modifié. Corrigez-le ou restaurez-le depuis l’historique du dépôt, puis relancez la synchronisation.');
await refused('   sur l\'autre ordinateur aussi', B);
verify('   skills toujours là, ici et dans le dépôt', A.store.customSkills.length === 2, B.store.customSkills.length === 2, paths().filter((p) => p.startsWith('skills/')).length === 2);

// 2. memories.json avec une virgule en trop, en plus : les deux fichiers sont nommés.
handCommit({ 'memories.json': good['memories.json'].replace(/\]\s*$/, ',]') });
error = await refused('2. deux fichiers illisibles', A);
verify('   les deux nommés', /^Fichiers illisibles dans le dépôt : /.test(error), error.includes('state.json'), error.includes('memories.json'));

// 3. Fichiers restaurés : la synchronisation repart, rien n'a été perdu.
handCommit({ 'state.json': good['state.json'], 'memories.json': good['memories.json'] });
for (const d of [A, B]) await on(d, githubSync);
verify('3. fichiers restaurés : synchronisation reprise, erreur effacée', A.store.githubSyncStatus.error === '', B.store.githubSyncStatus.error === '');
for (const [n, d] of [['A', A], ['B', B]]) {
  same(`   ${n} : skills`, d.store.customSkills.map((s) => s.id).sort(), ['brief', 'cr']);
  same(`   ${n} : souvenirs`, d.store.memories.map((m) => m.text), ['Équipe Orion', 'Préférence X']);
}
same('   dépôt : souvenirs', file('memories.json').map((m) => m.id), ['m1', 'm2']);

// 4. JSON valide mais d'un autre type que prévu : même refus (avant : plantage, ou contenu pris tel quel).
for (const [path, text] of [['memories.json', '{}'], ['state.json', '[]'], ['todos.json', 'null'], ['memories.json', '']]) {
  handCommit({ [path]: text });
  error = await refused(`4. ${path} = ${JSON.stringify(text)}`, A);
  verify('   fichier nommé', error.includes(path));
  handCommit({ [path]: good[path] });
}

// 5. Fichier d'un élément (conversations/…) illisible : jamais pris pour une suppression. Avant, un ordinateur sans copie locale
// (ici un ordinateur qui rejoint) retirait le fichier du dépôt.
handCommit({ 'conversations/c1.json': '{"id":"c1",' });
const C = device();
error = await refused('5. conversation illisible, ordinateur sans copie', C);
verify('   fichier nommé, toujours dans le dépôt', error.includes('conversations/c1.json'), paths().includes('conversations/c1.json'));
await refused('   ordinateur qui a la conversation', B);
verify('   conversation gardée ici', B.store.conversations.length === 1);
handCommit({ 'conversations/c1.json': '[]' });
verify('   mauvais type : nommé aussi', (await refused('   élément qui n\'est pas un objet', B)).includes('conversations/c1.json'));
handCommit({ 'conversations/c1.json': good['conversations/c1.json'] });

// 6. Jetons déposés (secrets.json) illisibles : refus aussi, le fichier d'un autre ordinateur n'est ni réécrit ni retiré.
handCommit({ 'secrets.json': '{"copilotAuth":' });
verify('6. secrets.json illisible : nommé', (await refused('6. secrets.json illisible', A)).includes('secrets.json'));
verify('   sans l\'option « jetons et clés » : refus aussi', (await refused('   ordinateur sans l\'option', C)).includes('secrets.json'));
handCommit({ 'secrets.json': good['secrets.json'] });

// 7. Arbre git tronqué par l'API : les fichiers coupés (state.json, todos.json…) ne passent plus pour supprimés.
cut.after = 3;
error = await refused('7. arbre tronqué', A);
verify('   message clair', /liste des fichiers incomplète/.test(error), /Rien n’a été modifié/.test(error));
cut.after = 1000; // limite non atteinte : rien de tronqué
await on(A, githubSync);
verify('   liste complète : synchronisation normale', A.store.githubSyncStatus.error === '');
cut.after = null;

// 8. Ce qui reste normal : fichier absent (ancien format : tout dans state.json), copies lisibles .md, fichier étranger dans un dossier.
{
  const old = { ...JSON.parse(good['state.json']) };
  delete old.skillOrder;
  const remote = fromFiles({ 'state.json': JSON.stringify({ ...old, customSkills: [{ id: 'x', name: 'X', prompt: 'P' }], memories: [{ id: 'm', text: 'T' }] }) });
  verify('8. ancien format, fichiers absents : lu sans erreur', remote.customSkills.length === 1, remote.memories.length === 1, remote.todos === undefined, remote.conversations.length === 0);
  verify('   dépôt vide : état vide', Object.keys(fromFiles({})).length === 8);
  const files = toFiles({ stamps: {}, crs: [{ id: 'cr1', title: 'CR', updatedAt: 1 }], topics: [{ id: 'tp1', title: 'Sujet', updatedAt: 1 }] });
  verify('   copies .md des comptes rendus et sujets : jamais relues', !!files['crs/cr1.md'], !!files['topics/tp1.md'], fromFiles({ ...files, 'pages/LISEZMOI.txt': 'pas du JSON' }).crs.length === 1);
}
await on(C, githubSync);
verify('   ordinateur qui rejoint, dépôt sain : tout reçu', C.store.customSkills?.length === 2, C.store.memories?.length === 2, C.store.conversations?.length === 1);
for (const d of [A, B]) await on(d, githubSync);
const commits = stat.commits;
for (const d of [A, B, C]) await on(d, githubSync);
verify('9. tout le monde à jour : plus aucun commit', stat.commits === commits, A.store.customSkills.length === 2, A.store.memories.length === 2);
