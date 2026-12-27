// Réglages fusionnés champ par champ entre deux ordinateurs (faux GitHub) : le lexique complété sur l'un et le modèle choisi sur
// l'autre sont gardés des deux côtés. Avant, la synchronisation du second envoyait tout son bloc et effaçait le lexique.
import { device, on, wait, file, raw, stat } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;

const start = { userName: 'U', model: { anthropic: 'opus' }, transcription: { lexicon: { enabled: true, entries: [] } }, services: { gitlab: { token: '' } } };
const A = device({}, {});
A.store.settings = { ...start, ...A.store.settings, services: { gitlab: { token: 'glpat-A' } } };
const B = device({}, {});
globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');
const st = await import('../../lib/storage.js');
const lexicon = (d) => d.store.settings.transcription?.lexicon?.entries?.map((e) => e.term) || [];
const model = (d) => d.store.settings.model?.anthropic;
const leaked = () => /glpat-|"token": "t"/.test(raw('state.json'));
const both = async () => { for (const d of [A, B, A, B]) await on(d, githubSync); };

await on(A, githubSync);
await on(B, githubSync);
verify('0. départ : B a reçu les réglages, garde son jeton GitHub:', B.store.settings.userName === 'U', B.store.settings.sync.github.token === 't', !leaked());
verify('   base gardée sur chaque ordinateur (cache local), sans secret:', !!A.store.githubSyncCache.fields?.settings, !!B.store.githubSyncCache.fields?.settings, !JSON.stringify(A.store.githubSyncCache).includes('glpat-A'));

// 1. Première synchronisation après la mise à jour : pas de base → en bloc, comme avant ; la base est posée ensuite.
const entries = [{ term: 'Oryon', variants: ['Orion'] }, { term: 'Kotlin', variants: ['cotline'] }];
delete A.store.githubSyncCache.fields; delete B.store.githubSyncCache.fields;
await on(A, async () => { await st.saveSettings({ userName: 'Avant' }); await githubSync(); });
await wait();
await on(B, async () => { await st.saveSettings({ model: { anthropic: 'haiku' } }); await githubSync(); });
verify('1. sans base : le bloc le plus récent gagne (comportement d\'avant):', file('state.json').settings.userName === 'U', file('state.json').settings.model.anthropic === 'haiku');
await both();
verify('   base posée par cette synchronisation, sans migration:', !!A.store.githubSyncCache.fields?.settings, !!B.store.githubSyncCache.fields?.settings, A.store.settings.userName === 'U');

// 2. Lexique sur A (envoyé), modèle sur B qui n'a pas encore reçu : les deux gardés des deux côtés.
await on(A, async () => { await st.saveSettings({ transcription: { lexicon: { enabled: true, entries } } }); await githubSync(); });
await wait();
let status = await on(B, async () => { await st.saveSettings({ model: { anthropic: 'sonnet' } }); return githubSync(); });
same('2. B : lexique de A reçu', lexicon(B), ['Oryon', 'Kotlin']);
verify('   B garde son modèle ; réglages d\'avant gardés de côté ; état « réglages reçus »:', model(B) === 'sonnet', B.store.settingsBackup?.settings?.model?.anthropic === 'sonnet' && !B.store.settingsBackup.settings.transcription?.lexicon?.entries?.length, status.settingsReceived === true);
verify('   dépôt : les deux, sans secret:', file('state.json').settings.transcription.lexicon.entries.length === 2, file('state.json').settings.model.anthropic === 'sonnet', !leaked());
await on(A, githubSync);
same('   A : lexique toujours là', lexicon(A), ['Oryon', 'Kotlin']);
verify('   A : modèle de B reçu, jeton de service gardé:', model(A) === 'sonnet', A.store.settings.services.gitlab.token === 'glpat-A', A.store.settings.sync.github.token === 't');

// 3. Stabilité : chacun synchronise tour à tour sans rien changer → aucun commit, aucune écriture de réglages.
await both();
let commits = stat.commits; const snap = () => JSON.stringify([A.store.settings, B.store.settings, A.store.syncStamps, B.store.syncStamps]); let before = snap();
await both();
verify('3. à jour des deux côtés : aucun commit, rien de réécrit:', stat.commits === commits, snap() === before);

// 4. Ordre inverse : le changement le plus ancien arrive en second dans le dépôt.
await on(A, async () => { await st.saveSettings({ userName: 'Depuis A' }); });
await wait();
await on(B, async () => { await st.saveSettings({ model: { anthropic: 'opus' } }); await githubSync(); });
await on(A, githubSync);
verify('4. dépôt plus récent, autre champ changé ici : les deux gardés, ici et dans le dépôt:', A.store.settings.userName === 'Depuis A', model(A) === 'opus', file('state.json').settings.userName === 'Depuis A', file('state.json').settings.model.anthropic === 'opus');
await on(B, githubSync);
verify('   B reçoit le nom:', B.store.settings.userName === 'Depuis A', model(B) === 'opus');

// 5. Même champ des deux côtés : le plus récent gagne.
await both();
await on(A, async () => { await st.saveSettings({ userName: 'Ancien' }); await githubSync(); });
await wait();
await on(B, async () => { await st.saveSettings({ userName: 'Récent' }); await githubSync(); });
await on(A, githubSync);
verify('5. même champ : le plus récent, partout:', A.store.settings.userName === 'Récent', B.store.settings.userName === 'Récent', file('state.json').settings.userName === 'Récent');

// 6. Format du dépôt inchangé (un ordinateur resté à la version d'avant continue de synchroniser), secrets absents, stabilité.
await both();
commits = stat.commits; before = snap();
await both();
verify('6. state.json : mêmes rubriques qu\'avant:', Object.keys(file('state.json')).every((k) => ['settings', 'shortcuts', 'skillOrder', 'stamps', 'tombstones', 'version'].includes(k)), file('state.json').version === 1);
verify('   ni base ni champ nouveau dans le dépôt, aucun secret:', !('fields' in file('state.json')) && !('fieldsBase' in file('state.json')), typeof file('state.json').stamps.settings === 'number', !leaked(), !JSON.stringify(B.store.githubSyncCache).includes('"token":"t"'));
verify('   toujours stable:', stat.commits === commits, snap() === before);

// Adresse d'un service changée sur A : la clé de B ne part pas vers elle, et l'état le dit jusqu'à la ressaisie.
await on(B, async () => { await st.saveSettings({ custom: { baseUrl: 'https://un.test/v1', apiKey: 'CLE-B' } }); await githubSync(); }); await wait();
await on(A, githubSync); await wait();
await on(A, async () => { await st.saveSettings({ custom: { baseUrl: 'https://deux.test/v1' } }); await githubSync(); }); await wait();
status = await on(B, githubSync);
verify('clé : adresse reçue, clé retirée:', B.store.settings.custom.baseUrl === 'https://deux.test/v1', B.store.settings.custom.apiKey === '', !/CLE-B/.test(raw('state.json')));
same('   dit dans l\'état', status.keysCleared, ['Compatible OpenAI']);
same('   toujours dit à la synchronisation suivante', (await on(B, githubSync)).keysCleared, ['Compatible OpenAI']);
await on(B, () => st.saveSettings({ custom: { apiKey: 'CLE-B2' } }));
same('   ressaisie : plus rien à dire', (await on(B, githubSync)).keysCleared, undefined);
