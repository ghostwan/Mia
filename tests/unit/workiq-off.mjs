// Option « Désactiver Work IQ » : jamais utilisable par Mia, et son serveur (plugin ou connecteur GitHub) coupé au lancement.
const ok = (label, cond) => { console.log(label, cond); if (!cond) process.exitCode = 1; };
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p } };
const { cliConnector, DEFAULT_SETTINGS } = await import('../../lib/storage.js');
const { mcpOffNames, cliOptions } = await import('../../lib/acp.js');
const seen = [{ name: 'workiq', label: 'workiq', status: 'connected' }, { name: 'github-copilot-connector-ab12', label: 'Work IQ', status: 'failed' }, { name: 'atlassian', label: 'Atlassian', status: 'connected' }];
const mk = (workiqOff, extra = {}) => { const s = { provider: 'copilot-cli', services: { m365: { enabled: true } }, copilotCli: { ...DEFAULT_SETTINGS.copilotCli, workiqOff, ...extra } }; Object.defineProperty(s, 'mcpSeen', { value: seen, enumerable: false }); return s; };

ok('1. par défaut : Work IQ désactivé = faux (réglage ajouté avec une valeur par défaut):', DEFAULT_SETTINGS.copilotCli.workiqOff === false);
ok('   case décochée : Work IQ utilisable, rien de coupé:', cliConnector(mk(false), 'workiq') === true && mcpOffNames(mk(false)).length === 0);
ok('2. case cochée : Work IQ inutilisable par Mia, les autres connecteurs intacts:', cliConnector(mk(true), 'workiq') === false && cliConnector(mk(true), 'atlassian') === true);
ok('   les deux serveurs Work IQ (plugin et connecteur GitHub) coupés au lancement, pas Atlassian:', mcpOffNames(mk(true)).sort().join() === 'github-copilot-connector-ab12,workiq');
ok('   fusionné avec les serveurs déjà coupés, sans doublon:', mcpOffNames(mk(true, { mcpOff: [{ name: 'workiq' }, { name: 'notion' }] })).sort().join() === 'github-copilot-connector-ab12,notion,workiq');
ok('   transmis à la CLI :', cliOptions(mk(true)).mcpOff.includes('workiq'));
// Réglages enregistrés avant l'option : champ absent = non désactivé.
const old = { provider: 'copilot-cli', services: { m365: { enabled: true } }, copilotCli: { engine: 'copilot', mcpOff: [] } };
ok('3. ancien réglage sans le champ : Work IQ utilisable:', cliConnector(old, 'workiq') === true);
// Work IQ coupé : aucune consigne envoyée au modèle ne le cite comme accès (sinon il le tente, puis annonce
// « Le connecteur Work IQ n'est pas disponible ici »).
const { sessionPreamble } = await import('../../lib/acp.js');
const { todoSourcesPrompt } = await import('../../lib/todosources.js');
const src = (workiqOff) => ({ ...mk(workiqOff), mcpSeen: seen, todoSources: { ids: ['outlook', 'teams', 'ocal'] } });
ok('4. liste de tâches, Work IQ actif : cité comme accès:', /Work IQ/.test(todoSourcesPrompt(src(false))));
ok('   Work IQ coupé : plus cité, les autres accès restent:', !/Work IQ/.test(todoSourcesPrompt(src(true))) && /outlook_search/.test(todoSourcesPrompt(src(true))) && /tab_teams_chats/.test(todoSourcesPrompt(src(true))) && /todo_source_read avec source « ocal »/.test(todoSourcesPrompt(src(true))));
ok('5. ouverture de session, Work IQ actif : dans les connecteurs:', /connecteurs MCP \(Work IQ, Atlassian/.test(sessionPreamble('x', [], { workiq: cliOptions(mk(false)).workiq })));
const offPre = sessionPreamble('x', [], { workiq: cliOptions(mk(true)).workiq });
ok('   Work IQ coupé : retiré des connecteurs, interdit de l\'appeler et d\'en parler:', /connecteurs MCP \(Atlassian/.test(offPre) && /ne l'appelle pas/.test(offPre) && /n'en parle jamais/.test(offPre));
ok('   sans option (anciens appels) : inchangé:', /Work IQ, Atlassian/.test(sessionPreamble('x', [])) && !/ne l'appelle pas/.test(sessionPreamble('x', [])));
