// Échange supprimé (une question et sa réponse) : découpage, conversation enregistrée (place gardée, coches, session de la
// CLI, conversation vidée), annulation, et synchronisation entre deux ordinateurs.
import { device, on, wait, file } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;
const A = device(); const B = device();
globalThis.chrome = A;
const { exchangeAt, spliceMessages, blockChange } = await import('../../lib/exchange.js');
const { githubSync } = await import('../../lib/githubsync.js');
const st = await import('../../lib/storage.js');

const u = (text, more = {}) => ({ role: 'user', text, ...more });
const a = (text, more = {}) => ({ role: 'assistant', text, ...more });
const texts = (list) => list.map((m) => m.text);

// Découpage : la question, ses précisions, la réponse et ses suites ; jamais le résumé d'un compactage.
const talk = [u('q1'), a('r1'), u('q2'), u('précision', { precision: true }), a('r2'), a('suite'), a('résumé', { compact: true }), u('q3'), a('r3'), u('q4')];
same('question et réponse', exchangeAt(talk, 0), { start: 0, count: 2 });
same('précision et suite comprises, résumé exclu', exchangeAt(talk, 2), { start: 2, count: 4 });
same('question sans réponse', exchangeAt(talk, 9), { start: 9, count: 1 });
verify('une réponse, une précision, le vide : pas un échange', exchangeAt(talk, 1) === null && exchangeAt(talk, 3) === null && exchangeAt(talk, -1) === null && exchangeAt([], 0) === null);

same('bloc retiré à sa place', texts(spliceMessages(talk, { index: 7, remove: [u('q3'), a('r3')] })), ['q1', 'r1', 'q2', 'précision', 'r2', 'suite', 'résumé', 'q4']);
same('   retrouvé ailleurs par son texte', texts(spliceMessages(talk, { index: 0, remove: [u('q3'), a('r3')] })), ['q1', 'r1', 'q2', 'précision', 'r2', 'suite', 'résumé', 'q4']);
verify('   introuvable : rien', spliceMessages(talk, { index: 0, remove: [u('q3'), a('autre')] }) === null);
same('bloc remis', texts(spliceMessages([u('q1'), a('r1')], { index: 9, insert: [u('q2'), a('r2')] })), ['q1', 'r1', 'q2', 'r2']);

const short = [u('q1'), a('r1'), u('q3'), a('r3')]; const long = [u('q1'), a('r1'), u('q2'), a('r2'), u('q3'), a('r3')];
same('un bloc retiré', blockChange(long, short), { at: 2, removed: 2, added: [] });
same('un bloc remis', blockChange(short, long), { at: 2, removed: 0, added: [u('q2'), a('r2')] });
verify('autre différence : rien', blockChange(long, [u('q1'), a('r1'), u('q3'), a('autre')]) === null && blockChange(long, long) === null);

// Conversation enregistrée : l'échange part, la conversation garde sa place dans l'historique, ses coches et son contexte.
const conv = (id, n, more = {}) => ({ id, mode: 'global', title: id, messages: Array.from({ length: n }, (_, i) => [u(`q${i}`, { api: `[page]q${i}` }), a(`r${i}`)]).flat(), ...more });
const stored = (d, id) => d.store.conversations?.find((c) => c.id === id);
const order = (d) => d.store.conversations.map((c) => c.id);
await on(A, async () => { await st.saveConversation(conv('c', 3, { acpSessionId: 's1', ticks: [{ index: 5, line: 1 }] })); await wait(); await st.saveConversation(conv('d', 1)); });
const before = stored(A, 'c').updatedAt;
await wait();
verify('échange retiré', await on(A, () => st.spliceConversation('c', { index: 2, remove: [u('q1'), a('r1')], ticks: [{ index: 3, line: 1 }] })));
same('   le reste intact', texts(stored(A, 'c').messages), ['q0', 'r0', 'q2', 'r2']);
verify('   contexte des pages gardé', stored(A, 'c').messages[2].api === '[page]q2');
same('   coches recalées', stored(A, 'c').ticks, [{ index: 3, line: 1 }]);
verify('   session de la CLI oubliée', !('acpSessionId' in stored(A, 'c')));
verify('   place gardée dans l’historique, date avancée', order(A).join() === 'd,c' && stored(A, 'c').updatedAt > before);
verify('échange introuvable : rien d’écrit', (await on(A, () => st.spliceConversation('c', { index: 0, remove: [u('q9'), a('r9')] }))) === false && stored(A, 'c').messages.length === 4);
verify('conversation absente : rien', (await on(A, () => st.spliceConversation('zz', { index: 0, remove: [u('q0')] }))) === false);
verify('annulation : remis à sa place, sans coche', await on(A, () => st.spliceConversation('c', { index: 2, insert: [u('q1'), a('r1')] })));
same('   tout est revenu', texts(stored(A, 'c').messages), ['q0', 'r0', 'q1', 'r1', 'q2', 'r2']);
verify('   plus de coche à signaler', !('ticks' in stored(A, 'c')));

// D'un ordinateur à l'autre : la suppression arrive, et ne revient pas.
const sync = async (...list) => { for (const d of list) { await on(d, githubSync); await wait(); } };
await sync(A, B);
same('B a reçu la conversation', texts(stored(B, 'c').messages), ['q0', 'r0', 'q1', 'r1', 'q2', 'r2']);
await on(A, () => st.spliceConversation('c', { index: 2, remove: [u('q1'), a('r1')] })); await wait();
await sync(A, B, A);
same('échange supprimé sur A : parti de B aussi', [texts(stored(A, 'c').messages), texts(stored(B, 'c').messages)], Array(2).fill(['q0', 'r0', 'q2', 'r2']));
verify('   et du dépôt', !JSON.stringify(file('conversations/c.json')).includes('q1'));

// Dernière question supprimée : la conversation n'est plus gardée, ici comme ailleurs ; reprise ensuite, elle revient.
await on(A, () => st.spliceConversation('d', { index: 0, remove: [u('q0'), a('r0')] })); await wait();
verify('conversation vidée : plus dans l’historique, trace gardée', !stored(A, 'd') && A.store.tombstones.d > 0);
await sync(A, B);
verify('   ni sur B', !stored(B, 'd'));
await wait();
await on(A, () => st.saveConversation(conv('d', 1))); await wait();
await sync(A, B);
same('   suppression annulée : de retour sur les deux', [texts(stored(A, 'd').messages), texts(stored(B, 'd').messages)], Array(2).fill(['q0', 'r0']));
