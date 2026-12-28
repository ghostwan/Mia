// Conversation continuée sur deux ordinateurs entre deux synchronisations : les deux suites sont gardées, une seule fois, et les
// deux ordinateurs finissent d'accord. Une conversation reprise plus haut (question modifiée) n'est jamais mélangée.
import { device, on, wait, file, stat } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;
const A = device(); const B = device();
globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');
const st = await import('../../lib/storage.js');
const { mergeTurns, keepContext, turnKeys } = await import('../../lib/sync.js');
const ask = (d, id, ...texts) => on(d, async () => {
  const c = (await st.getConversations()).find((x) => x.id === id) || { id, mode: 'global', messages: [] };
  st.seenConversation(c);
  for (const t of texts) c.messages.push({ role: 'user', text: t, api: `[page]${t}`, images: ['img'] }, { role: 'assistant', text: `rép. ${t}` });
  await st.saveConversation(c); await wait();
});
const said = (list, id) => list.find((c) => c.id === id)?.messages.filter((m) => m.role === 'user').map((m) => m.text);
const here = (d, id = 'c') => said(d.store.conversations || [], id);
const sync = async (...list) => { for (const d of list) { await on(d, githubSync); await wait(); } };

await ask(A, 'c', 'q0'); await sync(A, B);
await ask(A, 'c', 'a1'); await ask(B, 'c', 'b1', 'b2');
await sync(A, B);
same('deux suites : gardées sur B', here(B), ['q0', 'b1', 'b2', 'a1']);
await sync(A);
same('   et sur A, même ordre', here(A), ['q0', 'b1', 'b2', 'a1']);
verify('   chaque question suivie de sa réponse', A.store.conversations[0].messages.every((m, i, l) => m.role === (i % 2 ? 'assistant' : 'user') && (i % 2 === 0 || m.text === `rép. ${l[i - 1].text}`)));
verify('   images et pages encore là sur A pour ses questions', A.store.conversations[0].messages[0].images?.length === 1 && /page/.test(A.store.conversations[0].messages[0].api));
verify('   jamais envoyées', !JSON.stringify(file('conversations/c.json')).includes('img'));
const commits = stat.commits; await sync(B, A, B, A);
same('   ensuite : plus aucun commit', stat.commits, commits);

await ask(B, 'c', 'b3'); await sync(B); await ask(A, 'c', 'a2'); await sync(A, B, A);
same('suite reçue après coup', [here(A), here(B)], Array(2).fill(['q0', 'b1', 'b2', 'a1', 'a2', 'b3']));

// Renommée ou cochée sur B sans rien y ajouter : la date plus récente de B n'efface pas l'échange ajouté sur A.
await ask(A, 'c', 'a3'); await on(B, () => st.renameConversation('c', 'Nouveau titre')); await wait();
await sync(A, B, A);
verify('titre de B et échange de A gardés', here(A).at(-1) === 'a3' && here(B).at(-1) === 'a3' && A.store.conversations[0].title === 'Nouveau titre');

// Question modifiée sur A (suite remplacée), continuée sur B : pas de mélange, la plus récente gagne.
await ask(A, 'd', 'x0', 'x1'); await sync(A, B);
await ask(B, 'd', 'y'); 
await on(A, async () => { const c = (await st.getConversations()).find((x) => x.id === 'd'); st.seenConversation(c); c.messages.splice(2); c.messages.push({ role: 'user', text: 'x1 corrigée' }, { role: 'assistant', text: 'ok' }); const prev = A.store.conversations.find((x) => x.id === 'd'); prev.messages.splice(2); await st.saveConversation(c); });
await wait(); await sync(B, A, B);
same('conversation reprise plus haut : pas de mélange', [here(A, 'd'), here(B, 'd')], Array(2).fill(['x0', 'x1 corrigée']));

// « /clear » sur A : les échanges déjà synchronisés ne reviennent pas de B, ni d'une copie ouverte avant.
await ask(A, 'e', 'e0', 'e1'); await sync(A, B);
await on(A, async () => { const v = (await st.getConversations()).find((x) => x.id === 'e'); v.messages = [{ role: 'assistant', text: 'Conversation vidée.', cleared: Date.now() }]; await st.saveConversation(v, { replace: true }); });
await wait(); await sync(A, B, A, B);
same('vidée : partout', [A, B].map((d) => d.store.conversations.find((x) => x.id === 'e').messages.map((m) => m.text)), Array(2).fill(['Conversation vidée.']));
await ask(B, 'e', 'e2'); await sync(B, A);
same('   et la suite se synchronise', [here(A, 'e'), here(B, 'e')], Array(2).fill(['e2']));

// Même texte envoyé deux fois ; base inconnue ; coches rattachées à leur réponse.
const c = (...t) => ({ id: 'z', updatedAt: t.length, messages: t.map((x, i) => ({ role: i % 2 ? 'assistant' : 'user', text: x })) });
const base = turnKeys(c('q', 'r'));
const l = c('q', 'r', 'oui', 'a'); const r = c('q', 'r', 'oui', 'b', 'oui', 'c');
same('« oui » répété', mergeTurns(r, l, r, base).messages.map((m) => m.text), ['q', 'r', 'oui', 'a', 'oui', 'b', 'oui', 'c']);
same('réponse arrivée d’un seul côté : pas de question en double', mergeTurns(r, c('q', 'r', 'oui'), c('q', 'r', 'oui', 'b'), base).messages.map((m) => m.text), ['q', 'r', 'oui', 'b']);
verify('base inconnue : comme avant', mergeTurns(r, l, r, null) === r);
const ticked = { ...c('q', 'r', 'b?', 'b!'), ticks: [{ index: 3 }] };
const joined = mergeTurns(ticked, c('q', 'r', 'a?', 'a!'), ticked, base);
same('coches rattachées à leur réponse', joined.messages[joined.ticks[0].index].text, 'b!');
verify('copie d’ici : contexte inchangé', keepContext(l, l) === l);
