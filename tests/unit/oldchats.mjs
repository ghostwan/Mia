// Conversations rangées une par une (lib/convstore.js), et anciennes gardées dans le dépôt (lib/oldchats.js) : migration de l'ancien
// format, rangement au-delà de 300, réouverture, suppression, recherche par période. Rien ne doit se perdre.
import { device, on, wait, file, paths, stat, handCommit } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;
const DAY = 86400000; const NOW = Date.now();
const talk = (i, extra = {}) => ({ id: `c${i}`, mode: 'global', title: `Sujet ${i}`, pageKeys: [], createdAt: NOW - (i + 10) * DAY, updatedAt: NOW - (i + 10) * DAY, messages: [{ role: 'user', text: `question ${i}` }, { role: 'assistant', text: `réponse ${i}` }], ...extra });
const many = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => talk(i, f(i)));
/** Ancien format tel qu'une version d'avant l'a laissé : la clé « conversations », sans la conversion du faux stockage. */
const legacy = (d, list) => Object.defineProperty(d.store, 'conversations', { value: list, enumerable: true, configurable: true, writable: true });

const A = device({ full: true, private: true });
globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');
const st = await import('../../lib/storage.js');
const cs = await import('../../lib/convstore.js');
const old = await import('../../lib/oldchats.js');
const { conversationTools, period } = await import('../../lib/convtools.js');
const { exclusive } = await import('../../lib/lock.js');
const ids = async (d) => on(d, async () => (await cs.readConversations()).map((c) => c.id));
const cards = async (d) => on(d, async () => (await old.getOldConversations(await cs.readConversations())).map((c) => c.id));
const sync = async (...list) => { for (const d of list) { await on(d, githubSync); await wait(); } };

// ---------- Ancien format ----------
{
  const M = device();
  legacy(M, [talk(1), talk(2, { images: 1 }), talk(2)]);
  same('ancien format : lu tel quel, doublon écarté', await ids(M), ['c1', 'c2']);
  verify('   sans rien écrire', !M.store.convIndex);
  await on(M, () => st.renameConversation('c2', 'Renommée'));
  same('   converti à la première écriture, ordre gardé', [M.store.convIndex, Object.keys(M.store).includes('conversations')], [['c1', 'c2'], false]);
  same('   contenu gardé', [M.store['conv:c1'], M.store['conv:c2'].title, M.store['conv:c2'].messages.length], [talk(1), 'Renommée', 2]);
  // Interrompue avant le retrait de l'ancienne liste, puis conversation continuée : rien ne revient en arrière.
  const I = device();
  legacy(I, [talk(1), talk(2)]);
  I.store.convIndex = ['c1']; I.store['conv:c1'] = talk(1, { title: 'Plus récente', updatedAt: NOW });
  await on(I, () => exclusive(cs.migrateConversations));
  same('conversion interrompue puis reprise : la plus récente gagne', [I.store['conv:c1'].title, [...I.store.convIndex].sort()], ['Plus récente', ['c1', 'c2']]);
  // Écriture qui échoue en silence : l'ancienne liste reste.
  const F = device();
  legacy(F, [talk(1), talk(2)]);
  const set = F.storage.local.set;
  F.storage.local.set = async (o) => { const { 'conv:c2': _, ...rest } = o; await set(rest); };
  const err = await on(F, () => exclusive(cs.migrateConversations)).then(() => '', (e) => e.message);
  verify('conversion non vérifiée : ancienne liste gardée, erreur dite', /ancienne liste gardée/.test(err) && Object.getOwnPropertyDescriptor(F.store, 'conversations').value.length === 2);
}

// ---------- Un message n'écrit que sa conversation ----------
{
  const W = device(); W.store.conversations = many(50);
  const seen = []; const set = W.storage.local.set;
  W.storage.local.set = async (o) => { seen.push(...Object.keys(o)); await set(o); };
  await on(W, async () => { const c = await st.getConversation('c30'); c.messages.push({ role: 'user', text: 'suite' }); await st.saveConversation(c); });
  same('un message : sa conversation et l’ordre, rien d’autre', seen.sort(), ['conv:c30', 'convIndex']);
  same('   en tête de l’historique', W.store.convIndex.slice(0, 2), ['c30', 'c0']);
  seen.length = 0; await on(W, () => st.markConversation('c5', { color: 'red' }));
  same('   un repère : seulement elle', seen, ['conv:c5']);
}

// ---------- Sans dépôt : aucune limite ----------
{
  const N = device({ repo: '', token: '' }); N.store.conversations = many(320);
  await on(N, async () => { const c = talk(999, { id: 'neuve' }); await st.saveConversation(c); });
  same('sans dépôt : tout reste sur l’ordinateur', N.store.convIndex.length, 321);
}

// ---------- Rangement au-delà de 300 ----------
A.store.conversations = many(310, (i) => ({
  ...(i === 303 ? { messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'épinglée', pinned: 5 }] } : {}),
  ...(i === 305 ? { contexts: [{ kind: 'link', ref: 'https://exemple.test/spec', title: 'Spec' }], messages: [{ role: 'user', text: 'question 305', api: '[page] contenu', images: ['data:img'] }, { role: 'assistant', text: 'le budget est de 40 k€' }] } : {}),
}));
// Le commit échoue : rien ne quitte l'ordinateur.
{
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => (o.method === 'PATCH' ? { ok: false, status: 500, json: async () => ({ message: 'panne' }) } : real(u, o));
  await on(A, githubSync).catch(() => {}); globalThis.fetch = real;
  same('commit refusé : rien ne quitte l’ordinateur', A.store.convIndex.length, 310);
}
await sync(A);
same('301 gardées : les 300 plus récentes et l’épinglée', [A.store.convIndex.length, A.store.convIndex.includes('c303'), 'conv:c305' in A.store], [301, true, false]);
same('   9 anciennes dans l’historique, sans leurs messages', (await cards(A)).sort(), ['c300', 'c301', 'c302', 'c304', 'c305', 'c306', 'c307', 'c308', 'c309']);
same('   fichier complet dans le dépôt, images et pages comprises', [file('old-conversations/c305.json').messages[0].images, file('old-conversations/c305.json').messages[0].api], [['data:img'], '[page] contenu']);
verify('   plus dans conversations/', !file('conversations/c305.json') && !!file('conversations/c299.json'));
verify('   fiche : titre et contexte, pas de message', file('old-conversations.json').find((x) => x.id === 'c305').contexts[0].ref === 'https://exemple.test/spec' && !JSON.stringify(file('old-conversations.json')).includes('budget'));
let commits = stat.commits; await sync(A, A);
same('   ensuite : plus aucun commit', stat.commits, commits);

// Autre ordinateur : fiches reçues, contenu relu à la demande.
const B = device({ full: true, private: true }); await sync(B);
same('second ordinateur : 301 conversations et 9 fiches', [(await ids(B)).length, (await cards(B)).length], [301, 9]);
const back = await on(B, () => old.recallConversation('c305'));
same('   rouverte : entière', [back.messages[1].text, back.messages[0].images], ['le budget est de 40 k€', ['data:img']]);
commits = stat.commits; await sync(B, A, B);
same('   seulement relue : ni commit, ni retour chez les autres, encore là quelques jours', [stat.commits, 'conv:c305' in A.store, 'conv:c305' in B.store], [commits, false, true]);

// Continuée : elle redevient une conversation comme les autres, partout.
await on(B, async () => { const c = await st.getConversation('c305'); st.seenConversation(c); c.messages.push({ role: 'user', text: 'et cette année ?' }, { role: 'assistant', text: '50 k€' }); await st.saveConversation(c); });
await wait(); await sync(B, A);
same('continuée : revient partout, entière', [A.store['conv:c305'].messages.length, !!file('conversations/c305.json'), paths().includes('old-conversations/c305.json'), (await cards(A)).includes('c305')], [4, true, false, false]);
verify('   la plus ancienne des autres a pris sa place', !('conv:c299' in A.store) && !!file('old-conversations/c299.json'));

// Retouche sans l'ouvrir (renommer depuis l'historique) : relue d'abord, rien de perdu.
await on(A, () => st.renameConversation('c301', 'Nouveau nom')); await wait(); await sync(A, B);
same('renommée depuis l’historique', [B.store['conv:c301']?.title, B.store['conv:c301']?.messages.length], ['Nouveau nom', 2]);

// Supprimée sans être ici.
await on(B, () => st.deleteConversation('c302'));
verify('supprimée : disparaît aussitôt de l’historique', !(await cards(B)).includes('c302'));
await wait(); await sync(B, A);
verify('   du dépôt et des autres ordinateurs', !paths().includes('old-conversations/c302.json') && !file('old-conversations.json').some((x) => x.id === 'c302') && !(await cards(A)).includes('c302'));

// Ordinateur à une version d'avant : il remet la sienne dans conversations/ ; ni reprise, ni retirée en boucle.
handCommit({ 'conversations/c306.json': `${JSON.stringify(talk(306), null, 1)}\n` });
commits = stat.commits; await sync(A, B, A);
same('version d’avant : ni va-et-vient, ni retour ici', [stat.commits, 'conv:c306' in A.store, !!file('conversations/c306.json')], [commits, false, true]);

// Liste des fiches perdue dans le dépôt : refaite d'après celles d'ici.
handCommit({ 'old-conversations.json': null }); await sync(A);
verify('fiches perdues dans le dépôt : refaites', file('old-conversations.json').some((x) => x.id === 'c307'));
handCommit({ 'old-conversations.json': '<<<<<<' });
const bad = await on(A, githubSync).then(() => '', (e) => e.message);
verify('   illisibles : synchronisation arrêtée', /old-conversations\.json/.test(bad));
handCommit({ 'old-conversations.json': null }); await sync(A);

// Une ancienne arrivée après coup.
A.store.conversations = [...A.store.conversations, talk(400)];
await sync(A); // déposée dans conversations/ et rangée
verify('nouvelle ancienne rangée', !('conv:c400' in A.store) && !!file('old-conversations/c400.json'));

// ---------- Options : jamais de copie incomplète, 1 to 1 respectés, chats jamais envoyés ----------
{
  for (const p of paths()) if (p !== 'README.md') handCommit({ [p]: null });
  const S = device({ full: false, private: false, chatDays: 0 });
  S.store.conversations = many(306, (i) => (i === 301 ? { messages: [{ role: 'user', text: 'q', images: ['x'] }, { role: 'assistant', text: 'r' }] } : i === 302 ? { private: true } : {}));
  await sync(S);
  same('sans « conversations complètes » : celle qui a des images reste, le 1 to 1 aussi', ['c300', 'c301', 'c302', 'c303'].map((i) => `conv:${i}` in S.store), [false, true, true, false]);
  verify('   rien du 1 to 1 dans le dépôt', !paths().some((p) => p.includes('c302')) && !JSON.stringify(file('old-conversations.json')).includes('c302'));
  for (const p of paths()) if (p !== 'README.md') handCommit({ [p]: null });
  const D = device({ full: true, chatDays: 60 }); D.store.conversations = many(310); await sync(D);
  same('chats trop anciens pour être envoyés : gardés sur l’ordinateur', D.store.convIndex.length, 310);
}

// ---------- Chercher et lister par période ----------
for (const p of paths()) if (p !== 'README.md') handCommit({ [p]: null });
const P = device({ full: true, private: true });
const Y = new Date().getFullYear() - 1; const at = (m, d) => new Date(Y, m - 1, d, 12).getTime();
P.store.conversations = [...many(300).map((c) => ({ ...c, createdAt: NOW - 1000, updatedAt: NOW - 1000 })),
  talk(1, { id: 'mars', title: 'Cadrage', createdAt: at(3, 2), updatedAt: at(3, 5), messages: [{ role: 'user', text: 'budget du projet Orion' }, { role: 'assistant', text: 'Le budget Orion est de 40 k€.' }] }),
  talk(2, { id: 'juin', title: 'Recette', createdAt: at(6, 1), updatedAt: at(6, 1) }),
  talk(3, { id: 'secret', title: 'Tête à tête', private: true, createdAt: at(6, 2), updatedAt: at(6, 2) })];
await sync(P);
same('anciennes de l’an dernier rangées', (await cards(P)).sort(), ['juin', 'mars', 'secret']);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const T = conversationTools((name) => name, { norm, clip });
const steps = []; const ctx = { progress: (t) => steps.push(t) };
const list = await on(P, () => T.list_conversations.run({ from: String(Y), to: String(Y) }, ctx));
verify('« l’an dernier » : contenu relu dans le dépôt', list.includes('Cadrage') && list.includes('budget du projet Orion') && list.includes('40 k€') && list.includes('Recette'));
verify('   avec l’avancement, sans les 1 to 1', steps.at(-1).includes('2 sur 2') && !list.includes('Tête à tête'));
verify('   sans les remettre sur l’ordinateur', !('conv:mars' in P.store));
verify('recherche dans le contenu, sur la période', (await on(P, () => T.search_conversations.run({ query: 'Orion', from: `${Y}-01`, to: `${Y}-03` }, ctx))).includes('40 k€'));
verify('   hors période : rien', (await on(P, () => T.search_conversations.run({ query: 'Orion', from: `${Y}-05`, to: `${Y}-07` }, ctx))).startsWith('Aucune'));
const free = await on(P, () => T.search_conversations.run({ query: 'Orion' }, ctx));
verify('   sans période : le dit, au lieu de laisser croire qu’il n’y a rien', /2 ancienne\(s\).*titre seulement/.test(free));
verify('   par leur titre', (await on(P, () => T.search_conversations.run({ query: 'cadrage' }, ctx))).includes('id mars'));
verify('lecture entière', (await on(P, () => T.read_conversation.run({ id: 'mars' }))).includes('Le budget Orion est de 40 k€.'));
verify('   avec le lien exact à citer', (await on(P, () => T.read_conversation.run({ id: 'mars' }))).includes('sidepanel/sidepanel.html?conv=mars)'));
verify('   la liste donne la forme du lien', list.includes('sidepanel/sidepanel.html?conv=ID)'));
verify('   jamais un 1 to 1', (await on(P, () => T.read_conversation.run({ id: 'secret' }))) === 'Conversation introuvable.');
const paged = await on(P, () => T.list_conversations.run({ days: 5, page: 2 }, ctx));
verify('longue liste : par pages', /300 conversations, page 2 sur 8\. Suite : page 3/.test(paged));
{ // hors ligne : dit, jamais passé sous silence
  const real = globalThis.fetch; globalThis.fetch = async () => { throw new Error('réseau coupé'); };
  const Q = conversationTools((name) => name, { norm, clip });
  P.store.oldConvs.items.push({ ...P.store.oldConvs.items[0], id: 'jamais-lue', title: 'Autre', private: false });
  verify('hors ligne : l’échec est signalé', /non relue\(s\).*réseau coupé/.test(await on(P, () => Q.list_conversations.run({ from: String(Y), to: String(Y) }, ctx))));
  const e = await on(P, () => old.recallConversation('juin')).then(() => '', (x) => x.message);
  verify('   réouverture : erreur, rien d’écrit', e === 'réseau coupé' && !('conv:juin' in P.store));
  globalThis.fetch = real;
}
P.store.settings.sync.github.repo = 'me/autre';
verify('autre dépôt relié : explique où elle est', /me\/mia-data.*reliez-le/.test(await on(P, () => old.recallConversation('juin')).then(() => '', (x) => x.message)));
same('périodes', [period({ from: '2025', to: '2025' }), period({ from: '2025-02', to: '2025-02' }), period({})], [{ start: new Date(2025, 0, 1).getTime(), end: new Date(2026, 0, 1).getTime() - 1 }, { start: new Date(2025, 1, 1).getTime(), end: new Date(2025, 2, 1).getTime() - 1 }, null]);
