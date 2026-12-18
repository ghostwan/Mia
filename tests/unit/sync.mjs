globalThis.chrome = { identity: { getRedirectURL: () => '' }, storage: { local: {} } };
const { mergeState } = await import('../../lib/sync.js');
const arc = { provider: 'copilot', userName: 'Erwan', sync: {}, services: { jira: { baseUrl: 'https://jira' }, gitlab: { token: '' } } };
const chromeNew = { provider: 'copilot', userName: '', sync: {}, services: { jira: { baseUrl: '' }, gitlab: { token: 'local-tok' } } };
const remote = { settings: arc, memories: [{ id: 'a', text: 'A' }], stamps: { settings: 1000, memories: 1000 } };
const local = { settings: chromeNew, memories: [{ id: 'b', text: 'B' }], syncStamps: { settings: 5000 } }; // saisi après
let m = mergeState(local, remote, 9000, { first: true });
console.log('1. nouvel ordinateur : reçoit les réglages:', m.local.settings.services.jira.baseUrl === 'https://jira', m.local.settings.userName === 'Erwan', '| garde son identifiant et son jeton:', m.local.settings.sync.googleClientId, m.local.settings.services.gitlab.token, '| distant intact:', m.remote.settings.services.jira.baseUrl, '| mémoire réunie:', m.local.memories.map((x) => x.id).join(), m.remote.stamps.memories);
m = mergeState(local, remote, 9000);
console.log('2. ordinateur déjà synchronisé, modification locale plus récente → locale gagne:', m.remote.settings.services.jira.baseUrl === '' && !m.local.settings);
m = mergeState(local, {}, 9000, { first: true });
console.log('3. premier ordinateur, distant vide → envoie les siens:', m.remote.settings.userName === '', '| jeton retiré:', m.remote.settings.services.gitlab.token === '');
// Combinaisons modèle + langue (1.26) : un appareil plus ancien, qui n'en a pas, ne les efface pas ici.
const combos = [{ id: 'nemo-canary-1b-v2|fr', name: 'Français imposé', model: 'nemo-canary-1b-v2', language: 'fr' }];
const withCombos = { ...chromeNew, transcription: { model: 'nemo-canary-1b-v2', language: 'fr', combos, comboId: combos[0].id } };
const older = { settings: { ...arc, transcription: { model: 'nemo-canary-1b-v2', language: 'fr', deferred: true } }, stamps: { settings: 9000 } };
m = mergeState({ settings: withCombos, syncStamps: { settings: 1000 } }, older, 9500);
const t = m.local.settings.transcription;
console.log('4. appareil sans combinaisons : celles d\'ici gardées:', t.combos.length === 1 && t.comboId === combos[0].id, '| autres réglages reçus:', t.deferred === true);
if (!(t.combos.length === 1 && t.deferred === true)) process.exitCode = 1;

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
