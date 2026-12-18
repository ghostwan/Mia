// Chats inactifs : plus envoyés au dépôt au-delà de `chatDays` jours ; ceux déjà déposés y restent ; 0 = jamais.
import assert from 'node:assert';
globalThis.chrome = { storage: { local: {} } };
const { mergeState } = await import('../../lib/sync.js');
const DAY = 86400000, now = 1e12;
const chat = (id, days, extra = {}) => ({ id, title: id, messages: [{ role: 'user', content: 'x' }], updatedAt: now - days * DAY, ...extra });
const ids = (r) => r.remote.conversations.map((c) => c.id).sort().join(',');

const local = { conversations: [chat('recent', 5), chat('vieux', 90), chat('vieux-deja-la', 90), chat('sans-date', 0, { updatedAt: undefined })] };
const remote = { conversations: [chat('vieux-deja-la', 90, { title: 'copie du dépôt' })], stamps: {} };

let m = mergeState(local, remote, now, { extras: { chatDays: 60 } });
assert.strictEqual(ids(m), 'recent,sans-date,vieux-deja-la', 'le vieux chat absent du dépôt n\'est pas envoyé');
assert.strictEqual(m.remote.conversations.find((c) => c.id === 'vieux-deja-la').title, 'copie du dépôt', 'copie déjà déposée conservée telle quelle');
assert.strictEqual(m.local.conversations.length, 4, 'rien n\'est perdu en local');

m = mergeState(local, remote, now, { extras: { chatDays: 0 } });
assert.strictEqual(ids(m), 'recent,sans-date,vieux,vieux-deja-la', '0 : tout est envoyé');
m = mergeState(local, remote, now, { extras: {} });
assert.strictEqual(ids(m), 'recent,sans-date,vieux,vieux-deja-la', 'sans réglage : comportement d\'avant');
m = mergeState(local, remote, now, { extras: { chatDays: 120 } });
assert.ok(ids(m).includes('vieux,'), 'délai plus long : le chat de 90 jours part');

// Un chat repris redevient synchronisé.
const resumed = { conversations: [chat('vieux', 90, { updatedAt: now - 1000 })] };
assert.ok(ids(mergeState(resumed, {}, now, { extras: { chatDays: 60 } })).includes('vieux'));

// Suppression d'un vieux chat déjà déposé : il disparaît du dépôt.
const deleted = mergeState({ conversations: [], tombstones: { 'vieux-deja-la': now - DAY } }, remote, now, { extras: { chatDays: 60 } });
assert.strictEqual(ids(deleted), '', 'supprimé ici : supprimé du dépôt');
console.log('chat-age : OK');
