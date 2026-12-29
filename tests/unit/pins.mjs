// Réponses épinglées : titre, avancement des cases, conversations gardées au-delà de la limite, synchronisation.
import assert from 'node:assert/strict';
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } }, runtime: {} };
const { pinTitle, taskProgress, beyondLimit, pinnedMessages } = await import('../../lib/pins.js');
const { mergeState } = await import('../../lib/sync.js');

assert.equal(pinTitle('Voici les tests **iOS** de [la page](https://x.test/a).\n\n**Tests de l\'application (13)**\n- [ ] Login'), "Tests de l'application (13)");
assert.equal(pinTitle('## Plan `v2` :\ntexte'), 'Plan v2');
assert.equal(pinTitle('```md\n# dans du code\n```\n- [x] Relire la **PR** avec [la doc](https://d.test)'), 'Relire la PR avec la doc');
assert.equal(pinTitle('Le champ snake_case_ici et *ceci*'), 'Le champ snake_case_ici et ceci');
assert.equal(pinTitle(''), 'Réponse de Mia');
assert.equal(pinTitle(undefined), 'Réponse de Mia');

assert.equal(taskProgress('Bonjour'), null);
assert.deepEqual(taskProgress('```\n- [ ] code\n```\n- [x] a\n- [ ] b\n> 1. [ ] c'), { done: 1, total: 3, ko: 0 });
assert.deepEqual(taskProgress('<input type="checkbox" data-line="1" checked>\n- [ ] vrai'), { done: 0, total: 1, ko: 0 });

const conv = (i, pinned) => ({ id: `c${i}`, updatedAt: 10000 - i, messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'r', ...(pinned ? { pinned } : {}) }] });
const many = Array.from({ length: 310 }, (_, i) => conv(i, i === 305 && 5));
assert.equal(beyondLimit(many).length, 9);
assert.equal(pinnedMessages({}).length, 0);
const m = mergeState({ conversations: many }, {}, 20000);
assert.equal(m.local.conversations.length, 310, 'plus de limite à la fusion : lib/oldchats.js range les anciennes');
assert.equal(m.remote.conversations.find((c) => c.id === 'c305').messages[1].pinned, 5); // allégée, épingle comprise
// Épinglée ici, plus récente que la copie du dépôt : elle gagne ; désépinglée ailleurs ensuite : elle part.
assert.equal(mergeState({ conversations: [{ ...conv(1, 7), updatedAt: 20000 }] }, { conversations: [conv(1)] }, 30000).local.conversations[0].messages[1].pinned, 7);
assert.equal(mergeState({ conversations: [conv(1, 7)] }, { conversations: [{ ...conv(1), updatedAt: 20000 }] }, 30000).local.conversations[0].messages[1].pinned, undefined);
console.log('épingles : tout est bon', true);
