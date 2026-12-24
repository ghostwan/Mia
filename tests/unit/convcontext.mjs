// Tout en conversation : adresses comparées et repérées, conversation d'un élément, demandes au modèle, lecture en échec,
// réglages d'avant la fonction, synchronisation des contextes.
import assert from 'node:assert/strict';
const store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, structuredClone(store[x])]).filter(([, v]) => v !== undefined)) : { [k]: structuredClone(store[k]) }),
    set: async (o) => { Object.assign(store, structuredClone(o)); },
  } },
  runtime: { getURL: (p) => `chrome-extension://mia/${p}` },
  tabs: { query: async () => [] },
};
const { cleanLink, contextKey, contextConv, contextConvFields, isHomePage, linksIn, splitLinks, linkContext, todoContext, meetingContext, askedContext, convFirst, loadContext, changesRequest, wantsLogin, saveSnap } = await import('../../lib/convcontext.js');
const { getSettings } = await import('../../lib/storage.js');
const { slimConversation } = await import('../../lib/sync.js');

// Réglages : désactivé par défaut, et pour des réglages enregistrés avant la fonction.
store.settings = { features: { todo: true }, experimental: { openUrl: true } };
let s = await getSettings();
assert.equal(convFirst(s), false); assert.equal(convFirst(s, 'links'), false);
store.settings.experimental.convFirst = true;
s = await getSettings();
assert.deepEqual(['links', 'todos', 'meetings', 'replies'].map((k) => convFirst(s, k)), [true, true, true, false]);
// Mode Normal choisi dans l'en-tête ; réglages enregistrés avant ce choix (sans `on`) : mode Conversation.
store.settings.convFirst = { links: true };
assert.equal(convFirst(await getSettings(), 'links'), true);
store.settings.convFirst = { on: false };
s = await getSettings();
assert.deepEqual([convFirst(s), convFirst(s, 'links'), s.convFirst.links], [false, false, true]);
delete store.settings.convFirst;

// Adresses.
assert.equal(cleanLink('https://a.test/spec/?utm_source=mail&v=2#titre'), 'https://a.test/spec/?v=2');
assert.equal(cleanLink('https://a.test/spec/#titre'), 'https://a.test/spec');
assert.notEqual(cleanLink('https://a.test/#/un'), cleanLink('https://a.test/#/deux'));
assert.ok(isHomePage('https://github.com/') && !isHomePage('https://github.com/ghostwan') && !isHomePage('https://x.test/?q=1'));
assert.deepEqual(linksIn('Compare https://a.test/x, et (https://b.test/y_(z)) stp. https://a.test/x#h'), ['https://a.test/x#h', 'https://b.test/y_(z)']);
assert.deepEqual(linksIn('regarde storage.js et a.test/x'), []);
assert.deepEqual(splitLinks('Lis (https://a.test/x_(y)).\nPuis http://b.test/?q=1&r=<b>, merci'), [
  { text: 'Lis (' }, { text: 'https://a.test/x_(y)', url: 'https://a.test/x_(y)' }, { text: ').\nPuis ' },
  { text: 'http://b.test/?q=1&r=', url: 'http://b.test/?q=1&r=' }, { text: '<b>, merci' }]);
assert.deepEqual(splitLinks('javascript:alert(1) https:// rien'), [{ text: 'javascript:alert(1) https:// rien' }]);
assert.deepEqual(splitLinks(''), []);
assert.ok(wantsLogin('https://a.test/spec', 'https://login.microsoftonline.com/x') && wantsLogin('https://a.test/spec', 'https://a.test/login?next=spec'));
assert.ok(!wantsLogin('https://a.test/login', 'https://a.test/login') && !wantsLogin('https://a.test/spec', 'https://a.test/spec/v2') && !wantsLogin('https://a.test/spec', undefined));

// Un élément, une conversation : la plus récente, hors archivées ; celle de « Discuter de cette réunion » reconnue.
const m = [{ role: 'user', text: 'q' }];
const convs = [
  { id: 'vieille', updatedAt: 1, messages: m, contexts: [linkContext('https://a.test/spec#x')] },
  { id: 'bonne', updatedAt: 5, messages: m, contexts: [linkContext('https://a.test/spec/')] },
  { id: 'archivee', updatedAt: 9, archived: 9, messages: m, contexts: [linkContext('https://a.test/spec')] },
  { id: 'reunion-r1', updatedAt: 3, messages: m }, // d'avant la fonction : pas de contexts
  { id: 'sans', updatedAt: 9, messages: m },
];
assert.equal(contextConv(linkContext('https://a.test/spec'), convs).id, 'bonne');
assert.equal(contextConv(meetingContext({ id: 'r1' }), convs).id, 'reunion-r1');
assert.equal(contextConv(todoContext({ id: 't', title: 'T' }), convs), null);
assert.equal(contextConvFields(meetingContext({ id: 'r2', title: 'Rétro' }), convs).id, 'reunion-r2');
assert.equal(contextConvFields(meetingContext({ id: 'r1' }), convs).id, undefined);
assert.equal(contextKey(todoContext({ id: 't' })), 'todo:t');

// Adresse d'un onglet de Mia : seulement un contexte connu, un lien seulement en http(s).
assert.equal(askedContext('?ctx=link&ref=https%3A%2F%2Fa.test%2Fspec&maj=1').refresh, true);
assert.equal(askedContext('?ctx=link&ref=javascript%3Aalert(1)'), null);
assert.equal(askedContext('?ctx=toString&ref=1'), null);
assert.equal(askedContext('?conv=1'), null);

// Lecture : la tâche, ses faits et sa source ; un échec devient une consigne, sans bloquer.
store.todos = [{ id: 't1', title: 'Relire', details: 'Avant lundi', source: 'chat', convId: 'bonne', due: '2026-12-28' }, { id: 't2', title: 'Privée', private: true }];
store.conversations = convs;
const t = await loadContext(todoContext(store.todos[0]), s);
assert.ok(!t.error && t.blocks.includes('Avant lundi') && t.blocks.includes('2026-12-28') && t.blocks.includes("Conversation d'origine"));
assert.equal((await loadContext(todoContext(store.todos[1]), s)).private, true);
const gone = await loadContext(todoContext({ id: 'x', title: 'Partie' }), s);
assert.ok(gone.error && gone.blocks.includes("n'est plus dans la to-do"));
store.recMeetings = [{ id: 'r1', title: 'Rétro', startedAt: 1, status: 'done', segments: [{ t: 0, speaker: 'Alice', text: 'MARQUEUR' }] }];
assert.ok((await loadContext(meetingContext(store.recMeetings[0]), s)).blocks.includes('MARQUEUR'));

// Ce qui a changé.
assert.ok(/rien n'a changé/.test(changesRequest({ at: 1, text: 'a\nb' }, 'b\na')));
const diff = changesRequest({ at: 1, text: 'Statut : à faire\nb' }, 'Statut : validé\nb');
assert.ok(diff.includes('<retire>\nStatut : à faire') && diff.includes('<ajoute>\nStatut : validé'));
assert.ok(!changesRequest(undefined, 'x').includes('<ajoute>'));
for (let i = 0; i < 70; i++) await saveSnap(linkContext(`https://a.test/${i}`), 'x');
assert.equal(Object.keys(store.contextSnaps).length, 60);

// Synchronisation : le contexte suit la conversation allégée, pas le contenu lu.
const slim = slimConversation({ id: 'c', messages: [{ role: 'user', text: 'q', api: 'CONTENU' }], contexts: [linkContext('https://a.test/spec')] });
assert.equal(slim.contexts[0].ref, 'https://a.test/spec'); assert.ok(!JSON.stringify(slim).includes('CONTENU'));
console.log('tout en conversation : tout est bon', true);
