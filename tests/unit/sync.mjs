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

// Réglages : fusion à trois, champ par champ, avec les réglages échangés à la dernière synchronisation (fieldsBase).
{
  const { mergeFields } = await import('../../lib/sync.js');
  const { same } = lib;
  const T = 1000000;
  const common = { userName: 'U', model: { anthropic: 'opus' }, transcription: { language: 'fr', lexicon: { enabled: true, entries: [] } },
    services: { jira: { baseUrl: 'https://jira' }, gitlab: { token: '' } }, sync: { github: { repo: 'me/d', token: '' } } };
  const lex = { enabled: true, entries: [{ term: 'Oryon', variants: ['Orion'] }, { term: 'Kotlin', variants: ['cotline'] }] };
  const secretsOf = (x) => ({ ...x, services: { ...x.services, gitlab: { token: 'tok-local' } }, sync: { github: { repo: 'me/d', token: 'ghp_local' } } });
  const noSecret = (x) => !JSON.stringify(x).includes('tok-local') && !JSON.stringify(x).includes('ghp_local');
  // Départ : A et B synchronisés à T, même contenu.
  let repo = mergeState({ settings: secretsOf(common), syncStamps: { settings: T } }, {}, T, { first: true });
  const base = repo.fieldsBase;
  verify('30. base rendue par la fusion, sans secret:', !!base.settings, noSecret(base), base.settings.services.gitlab.token === '');
  // A complète le lexique (T+10) et synchronise.
  const A = { settings: secretsOf({ ...common, transcription: { ...common.transcription, lexicon: lex } }), syncStamps: { settings: T + 10 } };
  let a = mergeState(A, repo.remote, T + 11, { fieldsBase: base });
  verify('31. A seul a changé : envoyé, rien reçu:', a.remote.settings.transcription.lexicon.entries.length === 2, a.local.settings === undefined, a.remote.stamps.settings === T + 10);
  // B, pas encore à jour, choisit un modèle dans le chat (T+20, plus récent) puis synchronise.
  const B = { settings: secretsOf({ ...common, model: { anthropic: 'sonnet' } }), syncStamps: { settings: T + 20 } };
  let b = mergeState(B, a.remote, T + 21, { fieldsBase: base });
  verify('32. lexique sur A + modèle sur B (B plus récent) : les deux dans le dépôt:', b.remote.settings.transcription.lexicon.entries.length === 2, b.remote.settings.model.anthropic === 'sonnet',
    '| B reçoit le lexique, garde son modèle et ses secrets:', b.local.settings.transcription.lexicon.entries.length === 2, b.local.settings.model.anthropic === 'sonnet', b.local.settings.services.gitlab.token === 'tok-local', b.local.settings.sync.github.token === 'ghp_local',
    '| aucun secret dans le dépôt ni dans la base:', noSecret(b.remote), noSecret(b.fieldsBase), '| date : celle de B:', b.remote.stamps.settings === T + 20);
  // A resynchronise : reçoit le modèle, garde son lexique, ne réécrit pas le dépôt.
  let a2 = mergeState({ ...A, settings: A.settings }, b.remote, T + 30, { fieldsBase: a.fieldsBase });
  verify('    A ensuite : modèle reçu, lexique gardé, dépôt inchangé:', a2.local.settings.model.anthropic === 'sonnet', a2.local.settings.transcription.lexicon.entries.length === 2,
    JSON.stringify(a2.remote.settings) === JSON.stringify(b.remote.settings), a2.remote.stamps.settings === T + 20);
  // Stabilité : chacun à jour, tour à tour, plus rien ne bouge.
  const Aup = { settings: a2.local.settings, syncStamps: a2.local.syncStamps }; const Bup = { settings: b.local.settings, syncStamps: b.local.syncStamps };
  let r = a2.remote; let stableOk = true;
  for (const [d, fb] of [[Bup, b.fieldsBase], [Aup, a2.fieldsBase], [Bup, b.fieldsBase], [Aup, a2.fieldsBase]]) {
    const s = mergeState(d, r, T + 40, { fieldsBase: fb });
    stableOk &&= s.local.settings === undefined && JSON.stringify(s.remote.settings) === JSON.stringify(r.settings) && s.remote.stamps.settings === r.stamps.settings;
    r = s.remote;
  }
  verify('33. deux ordinateurs à jour, tour à tour : rien de réécrit:', stableOk);
  // Ordre inverse : B (modèle, T+20) synchronise d'abord, A (lexique, T+10, plus ancien) ensuite.
  b = mergeState(B, repo.remote, T + 21, { fieldsBase: base });
  a = mergeState(A, b.remote, T + 30, { fieldsBase: base });
  verify('34. dépôt plus récent, champ changé ici seulement : reporté dans le dépôt:', a.remote.settings.transcription.lexicon.entries.length === 2, a.remote.settings.model.anthropic === 'sonnet',
    '| reçu ici:', a.local.settings.model.anthropic === 'sonnet', a.local.settings.transcription.lexicon.entries.length === 2, a.local.settings.services.gitlab.token === 'tok-local',
    '| date avancée (les autres ordinateurs le reprennent):', a.remote.stamps.settings > T + 20, a.local.syncStamps.settings === a.remote.stamps.settings, noSecret(a.remote));
  const b2 = mergeState({ settings: B.settings, syncStamps: b.local.syncStamps }, a.remote, T + 40, { fieldsBase: b.fieldsBase });
  verify('    B ensuite : lexique reçu, dépôt inchangé:', b2.local.settings.transcription.lexicon.entries.length === 2, JSON.stringify(b2.remote.settings) === JSON.stringify(a.remote.settings), b2.remote.stamps.settings === a.remote.stamps.settings);
  // Même champ changé des deux côtés : le côté le plus récent, dans les deux ordres.
  const nameA = { settings: secretsOf({ ...common, userName: 'De A', services: { ...common.services, jira: { baseUrl: 'https://jira-a' } } }), syncStamps: { settings: T + 10 } };
  const nameB = { settings: secretsOf({ ...common, userName: 'De B' }), syncStamps: { settings: T + 20 } };
  a = mergeState(nameA, repo.remote, T + 11, { fieldsBase: base });
  b = mergeState(nameB, a.remote, T + 21, { fieldsBase: base });
  verify('35. même champ des deux côtés : le plus récent (ici), l\'autre champ gardé:', b.remote.settings.userName === 'De B', b.local.settings.userName === 'De B', b.remote.settings.services.jira.baseUrl === 'https://jira-a', b.local.settings.services.jira.baseUrl === 'https://jira-a');
  b = mergeState(nameB, repo.remote, T + 21, { fieldsBase: base });
  a = mergeState(nameA, b.remote, T + 30, { fieldsBase: base });
  verify('    le plus récent (dépôt):', a.local.settings.userName === 'De B', a.remote.settings.userName === 'De B', a.remote.settings.services.jira.baseUrl === 'https://jira-a');
  // Champ retiré d'un côté, inchangé de l'autre : retiré. Retiré d'un côté, changé de l'autre : gardé.
  const { userName: _, ...noName } = common;
  a = mergeState({ settings: secretsOf(noName), syncStamps: { settings: T + 10 } }, repo.remote, T + 11, { fieldsBase: base });
  b = mergeState(B, a.remote, T + 21, { fieldsBase: base });
  verify('36. champ retiré ailleurs, inchangé ici : retiré:', !('userName' in b.remote.settings), !('userName' in b.local.settings), b.local.settings.model.anthropic === 'sonnet');
  b = mergeState(nameB, a.remote, T + 21, { fieldsBase: base });
  verify('    retiré ailleurs, changé ici : gardé:', b.remote.settings.userName === 'De B');
  // Sans base (première synchronisation après la mise à jour) : en bloc, comme avant.
  a = mergeState(A, repo.remote, T + 11);
  b = mergeState(B, a.remote, T + 21);
  verify('37. base absente : la section la plus récente gagne en bloc (comme avant):', b.remote.settings.transcription.lexicon.entries.length === 0, b.local.settings === undefined, !!b.fieldsBase.settings);
  // Ordinateur qui rejoint : reçoit les réglages du dépôt, même avec une base.
  b = mergeState(B, a.remote, T + 21, { first: true, fieldsBase: base });
  verify('38. ordinateur qui rejoint : réglages du dépôt, en bloc:', b.local.settings.model.anthropic === 'opus', b.local.settings.transcription.lexicon.entries.length === 2, b.local.settings.services.gitlab.token === 'tok-local');
  // Même tableau modifié des deux côtés : valeur entière, le plus récent gagne (limite assumée).
  const lexB = { settings: secretsOf({ ...common, transcription: { ...common.transcription, lexicon: { enabled: true, entries: [{ term: 'Jira', variants: [] }] } } }), syncStamps: { settings: T + 20 } };
  a = mergeState(A, repo.remote, T + 11, { fieldsBase: base });
  b = mergeState(lexB, a.remote, T + 21, { fieldsBase: base });
  same('39. même tableau des deux côtés : celui du plus récent, en entier', b.remote.settings.transcription.lexicon.entries.map((e) => e.term), ['Jira']);
  // Option « jetons et clés » : jeton d'ici envoyé, jamais le jeton GitHub ; chemins locaux jamais reportés.
  const Bloc = { settings: { ...B.settings, copilotCli: { workdir: '/home/b' }, code: { dir: '/home/b/projets' }, experimental: { terminal: true, code: true } }, syncStamps: { settings: T + 20 } };
  b = mergeState(Bloc, a.remote, T + 21, { fieldsBase: base, extras: { secrets: true } });
  verify('40. option jetons : jeton de service envoyé, jamais le jeton GitHub:', b.remote.settings.services.gitlab.token === 'tok-local', b.remote.settings.sync.github.token === '', !JSON.stringify(b.remote).includes('ghp_local'), !JSON.stringify(b.fieldsBase).includes('tok-local'),
    '| chemins locaux ni envoyés ni perdus:', !JSON.stringify(b.remote).includes('/home/b'), b.remote.settings.experimental.terminal === '', b.remote.settings.experimental.code === '', b.local.settings.experimental.code === true, b.local.settings.code.dir === '/home/b/projets', b.local.settings.copilotCli.workdir === '/home/b', b.local.settings.experimental.terminal === true);
  a2 = mergeState({ settings: { ...A.settings, copilotCli: { workdir: '/home/a' } }, syncStamps: a.local.syncStamps }, b.remote, T + 30, { fieldsBase: a.fieldsBase });
  verify('    reçu ailleurs : dossier et jeton d\'ici gardés:', a2.local.settings.copilotCli.workdir === '/home/a', a2.local.settings.services.gitlab.token === 'tok-local', a2.local.settings.model.anthropic === 'sonnet');
  // Autorisations de l'agent et apps approuvées : ni envoyées ni reçues, même déposées par une version d'avant ; gardées ici.
  const rights = { copilotCli: { allowAll: true, shellWrite: true }, apps: { approved: { suivi: 'h1' } }, topicsCadre: 'perso' };
  const sent = mergeState({ settings: { ...A.settings, ...rights }, syncStamps: { settings: T + 40 } }, { stamps: {} }, T + 40);
  verify('    autorisations : pas envoyées:', !sent.remote.settings.copilotCli.allowAll, !sent.remote.settings.copilotCli.shellWrite, !sent.remote.settings.apps.approved.suivi, '| usage du profil (sujets) non plus:', sent.remote.settings.topicsCadre !== 'perso');
  const got = mergeState({ settings: { ...A.settings, copilotCli: { allowAll: false }, apps: { approved: { ici: 'h2' } } }, syncStamps: { settings: T } }, { settings: { ...A.settings, ...rights }, stamps: { settings: T + 50 } }, T + 51);
  verify('    pas reçues d\'une version d\'avant, celles d\'ici gardées:', !got.local.settings.copilotCli.allowAll, !got.local.settings.copilotCli.shellWrite, JSON.stringify(got.local.settings.apps.approved) === '{"ici":"h2"}', got.local.settings.topicsCadre !== 'perso');
  {
  // Clé et adresse du service : une adresse venue d'ailleurs n'emporte pas la clé d'ici.
  const { lostKeys, stillMissing } = await import('../../lib/sync.js');
  const mine = { custom: { baseUrl: 'https://a.test/v1', apiKey: 'CLE-ICI' }, services: { gitlab: { baseUrl: 'https://git.test/', token: 'tok' }, datadog: { site: 'app.datadoghq.eu', apiKey: 'dd', appKey: 'da' } }, images: { service: 'gemini', apiKey: 'img' } };
  const take = (theirs, extras) => mergeState({ settings: mine, syncStamps: { settings: T } }, { settings: theirs, stamps: { settings: T + 5 } }, T + 6, { extras }).local.settings;
  let r = take({ custom: { baseUrl: 'https://b.test/v1', apiKey: '' }, services: { gitlab: { baseUrl: 'https://git.test' }, datadog: { site: 'https://app.datadoghq.eu/' } }, images: { service: 'openai' } });
  verify('44. adresse changée ailleurs : clé pas reprise:', r.custom.apiKey === '', r.images.apiKey === '', '| même serveur, écrit autrement : clé gardée:', r.services.gitlab.token === 'tok', r.services.datadog.apiKey === 'dd', r.services.datadog.appKey === 'da');
  same('    services à ressaisir', lostKeys(mine, r), ['Compatible OpenAI', 'génération d’images']);
  same('    encore manquants après ressaisie', stillMissing(['Compatible OpenAI', 'génération d’images'], { ...r, custom: { apiKey: 'x' } }), ['génération d’images']);
  verify('    adresse vide ailleurs : clé gardée:', take({ custom: { baseUrl: '' } }).custom.apiKey === 'CLE-ICI', '| passage en http : clé pas reprise:', take({ custom: { baseUrl: 'http://a.test/v1' } }).custom.apiKey === '');
  verify('    option jetons : clé déposée avec la nouvelle adresse reprise:', take({ custom: { baseUrl: 'https://b.test/v1', apiKey: 'CLE-B' } }, { secrets: true }).custom.apiKey === 'CLE-B', take({ custom: { baseUrl: 'https://a.test/v1', apiKey: 'CLE-B' } }, { secrets: true }).custom.apiKey === 'CLE-ICI');
  }
  // Valeur par défaut ajoutée par une nouvelle version (jamais échangée) : pas un changement fait ici.
  const { DEFAULT_SETTINGS } = await import('../../lib/storage.js');
  const filled = { settings: { ...DEFAULT_SETTINGS, ...A.settings }, syncStamps: { settings: T + 5 } };
  const there = mergeState(nameB, repo.remote, T + 21, { fieldsBase: base });
  a = mergeState(filled, there.remote, T + 30, { fieldsBase: base });
  verify('41. réglages par défaut d\'ici : pas reportés dans le dépôt, seul le vrai changement l\'est:', a.remote.settings.transcription.lexicon.entries.length === 2, a.remote.settings.userName === 'De B',
    Object.keys(a.remote.settings).sort().join() === Object.keys(there.remote.settings).sort().join());
  // mergeFields : rien à reporter → même référence ; groupe qui contient un secret jamais remplacé d'un bloc.
  const w = { a: 1, custom: { baseUrl: 'x', apiKey: 'k' } };
  verify('42. mergeFields : rien à reporter → même objet:', mergeFields({ a: 1 }, w, { a: 1 }) === w,
    '| ordre des clés ignoré:', mergeFields({ o: { x: 1, y: 2 } }, w, { o: { y: 2, x: 1 } }).o === undefined);
  // Raccourcis appris : même fusion, par adresse.
  const sc = (n) => ({ title: 'T', keys: { ama: n }, at: n });
  const sb = { shortcuts: { 'https://a/': sc(1) } };
  const s1 = mergeState({ shortcuts: { 'https://a/': sc(1), 'https://b/': sc(2) }, syncStamps: { shortcuts: T + 20 } }, { shortcuts: { 'https://a/': sc(1), 'https://c/': sc(3) }, stamps: { shortcuts: T + 10 } }, T + 21, { fieldsBase: sb });
  same('43. raccourcis appris sur deux ordinateurs : réunis', Object.keys(s1.remote.shortcuts).sort(), ['https://a/', 'https://b/', 'https://c/']);
  same('    reçus ici aussi', Object.keys(s1.local.shortcuts).sort(), ['https://a/', 'https://b/', 'https://c/']);
}
