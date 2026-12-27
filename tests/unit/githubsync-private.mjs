// Option « 1 to 1 » décochée après coup : ce qui est déjà déposé reste, ce qui est écrit ensuite ne part plus. Réglages
// d'avant les modules : envoyés migrés, pour ne pas éteindre les modules des autres ordinateurs.
import { device, on, wait, file } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same } = lib;
const A = device({}, {}); const B = device({}, {});
const only = (d, extra) => { Object.assign(d.store.settings.sync.github, { chatDays: 0, ...extra }); };
only(A, { private: true }); only(B, { private: false });
A.store.conversations = [{ id: 'c1', private: true, updatedAt: 10, messages: [{ role: 'user', text: 'ancien' }] }, { id: 'c2', updatedAt: 10, messages: [{ role: 'user', text: 'ordinaire' }] }];
globalThis.chrome = A;
const { githubSync } = await import('../../lib/githubsync.js');
await on(A, githubSync);
const texts = (id) => file(`conversations/${id}.json`)?.messages.map((m) => m.text);
same('option cochée : déposée', texts('c1'), ['ancien']);
only(A, { private: false });
await on(A, githubSync); await wait();
for (const c of A.store.conversations) { c.messages.push({ role: 'user', text: 'suite' }); c.updatedAt = Date.now(); }
await on(A, githubSync);
same('option décochée : la suite ne part pas, la version déposée reste', texts('c1'), ['ancien']);
same('conversation ordinaire : la suite part', texts('c2'), ['ordinaire', 'suite']);
same('ici : rien de perdu', A.store.conversations.find((c) => c.id === 'c1').messages.length, 2);
await on(B, githubSync);
await on(A, githubSync);
same('après un autre ordinateur : toujours pareil', [texts('c1'), A.store.conversations.find((c) => c.id === 'c1').messages.length], [['ancien'], 2]);

// Réglages jamais réenregistrés depuis l'arrivée des modules (sans « features »).
const { mergeState } = await import('../../lib/sync.js');
verify('ancien format : modules envoyés actifs', !A.store.settings.features && file('state.json').settings.features?.todo === true, typeof mergeState === 'function');
