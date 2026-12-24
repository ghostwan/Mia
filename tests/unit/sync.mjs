import lib from '../lib.js';

const { verify } = lib;
globalThis.chrome = { identity: { getRedirectURL: () => '' }, storage: { local: {} } };
const { mergeState } = await import('../../lib/sync.js');
const arc = { provider: 'copilot', userName: 'Erwan', sync: {}, services: { jira: { baseUrl: 'https://jira' }, gitlab: { token: '' } } };
const chromeNew = { provider: 'copilot', userName: '', sync: {}, services: { jira: { baseUrl: '' }, gitlab: { token: 'local-tok' } } };
const remote = { settings: arc, memories: [{ id: 'a', text: 'A' }], stamps: { settings: 1000, memories: 1000 } };
const local = { settings: chromeNew, memories: [{ id: 'b', text: 'B' }], syncStamps: { settings: 5000 } }; // saisi après
let m = mergeState(local, remote, 9000, { first: true });
verify('1. nouvel ordinateur : reçoit les réglages:', m.local.settings.services.jira.baseUrl === 'https://jira', m.local.settings.userName === 'Erwan', '| garde son jeton:', m.local.settings.services.gitlab.token === 'local-tok', '| distant intact:', m.remote.settings.services.jira.baseUrl === 'https://jira', '| mémoire réunie:', m.local.memories.map((x) => x.id).join() === 'a,b', m.remote.stamps.memories === 9000);
m = mergeState(local, remote, 9000);
verify('2. ordinateur déjà synchronisé, modification locale plus récente → locale gagne:', m.remote.settings.services.jira.baseUrl === '' && !m.local.settings);
m = mergeState(local, {}, 9000, { first: true });
verify('3. premier ordinateur, distant vide → envoie les siens:', m.remote.settings.userName === '', '| jeton retiré:', m.remote.settings.services.gitlab.token === '');
// Combinaisons modèle + langue (1.26) : un appareil plus ancien, qui n'en a pas, ne les efface pas ici.
const combos = [{ id: 'nemo-canary-1b-v2|fr', name: 'Français imposé', model: 'nemo-canary-1b-v2', language: 'fr' }];
const withCombos = { ...chromeNew, transcription: { model: 'nemo-canary-1b-v2', language: 'fr', combos, comboId: combos[0].id } };
const older = { settings: { ...arc, transcription: { model: 'nemo-canary-1b-v2', language: 'fr', deferred: true } }, stamps: { settings: 9000 } };
m = mergeState({ settings: withCombos, syncStamps: { settings: 1000 } }, older, 9500);
const t = m.local.settings.transcription;
verify('4. appareil sans combinaisons : celles d\'ici gardées:', t.combos.length === 1 && t.comboId === combos[0].id, '| autres réglages reçus:', t.deferred === true);

// Destination GitHub privée (1.28) : ce qu'elle reçoit en plus, case par case.
const { mergeVoices } = await import('../../lib/sync.js');
const ok = (label, cond) => { console.log(label, cond); if (!cond) process.exitCode = 1; };
const gh = { repo: 'me/mia-data', token: 'ghp_local', voices: true };
const dev = { settings: { ...chromeNew, sync: { github: gh } }, voices: { Sarah: { at: 10 } },
  conversations: [{ id: 'c1', updatedAt: 5, messages: [{ role: 'user', content: 'x', api: 'page brute', images: ['i'] }] }],
  meetings: [{ id: 'm1', updatedAt: 5, private: true }, { id: 'm2', updatedAt: 5 }] };
m = mergeState(dev, {}, 9000, { first: true });
ok('5. sans option : jeton de service et jeton GitHub retirés:', m.remote.settings.services.gitlab.token === '' && m.remote.settings.sync.github.token === '');
ok('   conversation allégée, 1 to 1 gardé ici:', !m.remote.conversations[0].messages[0].api && m.remote.meetings.map((x) => x.id).join() === 'm2');
ok('   voix absentes (Google):', !('voices' in m.remote));
m = mergeState(dev, {}, 9000, { first: true, extras: { voices: true, private: true, full: true, secrets: true } });
ok('6. avec options : jeton de service envoyé, jamais le jeton GitHub:', m.remote.settings.services.gitlab.token === 'local-tok' && m.remote.settings.sync.github.token === '');
ok('   conversation complète, 1 to 1 et voix envoyés:', m.remote.conversations[0].messages[0].api === 'page brute' && m.remote.meetings.length === 2 && !!m.remote.voices.Sarah);
const sent = { settings: { ...arc, services: { ...arc.services, gitlab: { token: 'remote-tok' } } }, stamps: { settings: 9999 } };
m = mergeState({ settings: chromeNew, syncStamps: { settings: 1 } }, sent, 10000, { extras: { secrets: true } });
ok('7. jeton reçu ne remplace pas celui de l\'appareil:', m.local.settings.services.gitlab.token === 'local-tok');
m = mergeState({ settings: { ...chromeNew, services: { gitlab: { token: '' } } }, syncStamps: { settings: 1 } }, sent, 10000, { extras: { secrets: true } });
ok('   mais comble un vide:', m.local.settings.services.gitlab.token === 'remote-tok');
ok('8. voix : la plus récente gagne, un oubli est respecté:', JSON.stringify(mergeVoices({ A: { at: 5 }, B: { at: 1 } }, { A: { at: 3 }, B: { at: 2 }, C: { at: 1 } }, { 'voice:C': 4 })) === JSON.stringify({ A: { at: 5 }, B: { at: 2 } }));

// Favoris de Mia (1.159) : fusion par favori, ancien format sans updatedAt, suppression respectée, même adresse gardée une fois.
const { mergeFavorites } = await import('../../lib/sync.js');
const favA = { id: 'f1', title: 'Jira', url: 'https://jira/', addedAt: 100 }; // ancien format
const favB = { id: 'f2', title: 'Wiki', url: 'https://wiki/', addedAt: 200, updatedAt: 200 };
const favC = { id: 'f3', title: 'Wiki (autre ordinateur)', url: 'https://wiki', addedAt: 150, updatedAt: 150 };
const favD = { id: 'f4', title: 'Grafana', url: 'https://graf/', addedAt: 50, updatedAt: 50 };
const favs = mergeFavorites([favA, favB, { ...favD, title: 'Grafana renommé', updatedAt: 300 }], [favC, favD, { id: 'f5', title: 'Supprimé', url: 'https://x/', addedAt: 10, updatedAt: 10 }], { f5: 400 });
ok('9. favoris : réunis, plus récent gagne, suppression respectée, une seule fois par adresse:', JSON.stringify(favs.map((f) => f.title)) === JSON.stringify(['Wiki', 'Jira', 'Grafana renommé']));
m = mergeState({ settings: chromeNew, favorites: [favA], syncStamps: { settings: 1 } }, { favorites: [favB], stamps: {} }, 9000);
ok('   via mergeState : des deux côtés', m.local.favorites.length === 2 && m.remote.favorites.length === 2);
m = mergeState({ settings: chromeNew, syncStamps: { settings: 1 } }, { stamps: {} }, 9000);
ok('   aucun favori nulle part : rien d\'écrit', !('favorites' in m.local) && !('favorites' in m.remote));
const { toFiles, fromFiles } = await import('../../lib/githubsync.js').catch(() => ({}));
if (toFiles) {
  const files = toFiles({ favorites: [favB], stamps: {} });
  ok('   dépôt : favorites.json, relu à l\'identique', !!files['favorites.json'] && !JSON.parse(files['state.json']).favorites && fromFiles(files).favorites[0].id === 'f2');
}

// Page (réglages, accueil, panneau) : la synchronisation est demandée au service worker, jamais faite sur place.
{
  const { requestSync } = await import('../../lib/sync.js');
  const sent = [];
  globalThis.document = {};
  chrome.runtime = { sendMessage: async (m) => { sent.push(m.type); return m.type === 'mia:sync-now' ? { error: '', status: { settingsReceived: true } } : {}; } };
  const st = await requestSync();
  chrome.runtime.sendMessage = async () => ({ error: 'Jeton refusé' });
  const err = await requestSync().then(() => '', (e) => e.message);
  delete globalThis.document;
  ok('10. page : synchro confiée au service worker, état et erreur rendus', sent.join() === 'mia:sync-now' && st.settingsReceived === true && err === 'Jeton refusé');
}

// Réponses retouchées (cases cochées, cellules, corrections) : fusion réponse par réponse, la conversation la plus récente gagne pour le reste.
{
  const { mergeEdits } = await import('../../lib/sync.js');
  const { textKey } = await import('../../lib/lock.js');
  const A0 = '- [ ] Relire\n- [ ] Tester'; const B0 = '- [ ] Livrer';
  const conv = (updatedAt, a, b, more = {}) => ({ id: 'k1', updatedAt, messages: [{ role: 'user', text: 'Q1' }, { role: 'assistant', text: A0, api: A0, ...a }, { role: 'user', text: 'Q2' }, { role: 'assistant', text: B0, ...b }], ...more });
  const tickA = { text: '- [x] Relire\n- [ ] Tester', editedAt: 100, origin: textKey(A0) };
  const tickB = { text: '- [x] Livrer', editedAt: 200, origin: textKey(B0) };
  // Ici : case cochée dans la 1re réponse. Dépôt : plus récent, case cochée dans la 2e.
  const here = conv(100, tickA, {}, { ticks: [{ index: 1, line: 0, label: 'Relire', done: true }] });
  const there = conv(200, {}, tickB, { ticks: [{ index: 3, line: 0, label: 'Livrer', done: true }] });
  let s = mergeState({ conversations: [here] }, { conversations: [there] }, 9000);
  let c = s.local.conversations[0];
  verify('20. cases cochées sur deux ordinateurs, deux réponses : les deux gardées:', c.messages[1].text === tickA.text, c.messages[3].text === tickB.text,
    '| à signaler des deux côtés:', c.ticks.map((t) => t.index).sort().join() === '1,3', '| date avancée, envoyée au dépôt:', c.updatedAt === 201, s.remote.conversations[0].messages[1].text === tickA.text,
    '| contexte complet gardé ici, pas dans le dépôt:', c.messages[1].api === A0, !s.remote.conversations[0].messages[1].api);
  // L'autre ordinateur reçoit la copie fusionnée : même résultat, plus rien à fusionner.
  s = mergeState({ conversations: [there] }, { conversations: s.remote.conversations }, 9100);
  verify('   l\'autre ordinateur reçoit le tout, sans nouvelle date:', s.local.conversations[0].messages[1].text === tickA.text, s.local.conversations[0].messages[3].text === tickB.text, s.local.conversations[0].updatedAt === 201);
  // Même réponse retouchée des deux côtés : la retouche la plus récente, même dans la conversation la plus ancienne.
  const late = conv(100, { text: '- [ ] Relire\n- [x] Tester', editedAt: 300, origin: textKey(A0) }, {});
  c = mergeState({ conversations: [late] }, { conversations: [conv(250, tickA, {})] }, 9000).local.conversations[0];
  verify('21. même réponse des deux côtés : la retouche la plus récente:', c.messages[1].text === '- [ ] Relire\n- [x] Tester', c.messages[1].editedAt === 300);
  // Réponse régénérée depuis : ce n'est plus la même, la retouche de l'ancienne ne l'écrase pas.
  const redone = conv(400, { text: 'Autre réponse', api: 'Autre réponse' }, {});
  verify('22. réponse régénérée ailleurs : retouche de l\'ancienne ignorée:', mergeEdits(redone, here) === redone);
  // Conversations d'avant (ni editedAt ni origin) : la plus récente en entier, comme avant.
  const old = conv(500, { text: tickA.text }, {});
  c = mergeState({ conversations: [conv(100, {}, {})] }, { conversations: [old] }, 9000).local.conversations[0];
  verify('23. conversations sans date de retouche : la plus récente gagne en entier:', c.messages[1].text === tickA.text, c.updatedAt === 500);
  verify('    retouche plus ancienne que celle d\'en face : rien de repris:', mergeEdits(conv(600, { ...tickA, editedAt: 500 }, {}), late) .messages[1].editedAt === 500);
}
