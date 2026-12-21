// Variables d'environnement des skills : déclaration « mia-env » (SKILL.md de la synchronisation, du catalogue, du
// disque), skills à l'ancien format sans variables, valeurs traitées comme des secrets par la synchronisation, et
// environnement de l'agent (ordinateur, puis shell de connexion, puis Mia).
import assert from 'node:assert';

globalThis.chrome = { identity: { getRedirectURL: () => '' }, storage: { local: { get: async () => ({}), set: async () => {} } } };
const { envNames, toFiles, fromFiles } = await import('../../lib/catalogdata.js');
const { skillToMd, skillFromMd } = await import('../../lib/githubsync.js');
const { skillsFromFiles, upsertCustomSkill } = await import('../../lib/skills.js');
const { mergeState } = await import('../../lib/sync.js');
const { agentEnv, parseShellEnv, shellEnvCommand } = await import('../../native/platform.mjs');

// Noms : séparateurs variés, « $ » retiré, invalides et doublons écartés.
assert.deepEqual(envNames('CROWDIN_TOKEN, $PROJECT_ID;  CROWDIN_TOKEN 9BAD bad-name'), ['CROWDIN_TOKEN', 'PROJECT_ID']);
assert.deepEqual(envNames(['A', '', null, 'B']), ['A', 'B']);
assert.deepEqual(envNames(undefined), []);

// Synchronisation (mia-data) : aller-retour ; un skill sans variables reste sans en-tête ni champ.
const s = { id: 'crowdin', name: 'Crowdin', description: 'Strings', prompt: 'Pousse les strings.', env: ['CROWDIN_TOKEN', 'PROJECT_ID'] };
const md = skillToMd(s);
assert.ok(md.includes('mia-env: "CROWDIN_TOKEN, PROJECT_ID"'), md);
assert.deepEqual(skillFromMd('crowdin', md).env, ['CROWDIN_TOKEN', 'PROJECT_ID']);
const old = { id: 'standup', name: 'Standup', description: '', prompt: 'Point du matin.' };
assert.ok(!skillToMd(old).includes('mia-env'));
assert.ok(!('env' in skillFromMd('standup', skillToMd(old))), 'ancien format : pas de champ env');

// Catalogue : écrit dans SKILL.md, relu à l'installation.
const files = toFiles('skill', s, { version: '1.0.0' });
assert.ok(files[0].content.includes('mia-env: "CROWDIN_TOKEN, PROJECT_ID"'));
assert.deepEqual(fromFiles('skill', 'crowdin', files).data.env, ['CROWDIN_TOKEN', 'PROJECT_ID']);
assert.ok(!('env' in fromFiles('skill', 'standup', toFiles('skill', old)).data));

// Import depuis le disque.
assert.deepEqual(skillsFromFiles([{ path: 'crowdin/SKILL.md', text: '---\nname: Crowdin\nmia-env: CROWDIN_TOKEN\n---\n\nPousse.' }])[0].env, ['CROWDIN_TOKEN']);

// Création / modification : env donné → remplacé (vide → retiré) ; non donné → gardé.
let { list } = upsertCustomSkill([], s);
assert.deepEqual(list[0].env, ['CROWDIN_TOKEN', 'PROJECT_ID']);
({ list } = upsertCustomSkill(list, { id: 'crowdin', prompt: 'Nouvelles consignes.' }));
assert.deepEqual(list[0].env, ['CROWDIN_TOKEN', 'PROJECT_ID'], 'gardées sans env');
({ list } = upsertCustomSkill(list, { id: 'crowdin', prompt: 'x', env: 'CROWDIN_TOKEN' }));
assert.deepEqual(list[0].env, ['CROWDIN_TOKEN']);
({ list } = upsertCustomSkill(list, { id: 'crowdin', prompt: 'x', env: '' }));
assert.ok(!('env' in list[0]), 'vidées');

// Synchronisation des valeurs : secrets (retirées sans l'option « jetons et clés »), jamais perdues ici.
const mine = { provider: 'copilot-cli', sync: {}, skillEnv: { CROWDIN_TOKEN: 'tok-ici' } };
let m = mergeState({ settings: mine, syncStamps: { settings: 5000 } }, {}, 9000, { first: true });
assert.deepEqual(m.remote.settings.skillEnv, {}, 'non envoyées sans option');
m = mergeState({ settings: mine, syncStamps: { settings: 5000 } }, {}, 9000, { first: true, extras: { secrets: true } });
assert.deepEqual(m.remote.settings.skillEnv, { CROWDIN_TOKEN: 'tok-ici' }, 'envoyées avec l’option');
const theirs = { settings: { provider: 'copilot-cli', sync: {}, userName: 'Autre', skillEnv: { CROWDIN_TOKEN: 'tok-la' } }, stamps: { settings: 8000 } };
m = mergeState({ settings: mine, syncStamps: { settings: 1000 } }, theirs, 9000);
assert.equal(m.local.settings.userName, 'Autre');
assert.deepEqual(m.local.settings.skillEnv, { CROWDIN_TOKEN: 'tok-ici' }, 'sans option : celles d’ici restent');
m = mergeState({ settings: mine, syncStamps: { settings: 1000 } }, theirs, 9000, { extras: { secrets: true } });
assert.deepEqual(m.local.settings.skillEnv, { CROWDIN_TOKEN: 'tok-la' }, 'avec option : la version reçue');
m = mergeState({ settings: { provider: 'copilot-cli', sync: {} }, syncStamps: { settings: 1000 } }, { ...theirs, settings: { ...theirs.settings, skillEnv: {} } }, 9000, { extras: { secrets: true } });
assert.ok(!m.local.settings.skillEnv || !Object.keys(m.local.settings.skillEnv).length, 'ancien format sans skillEnv : rien inventé');

// Environnement de l'agent : l'ordinateur l'emporte, puis le shell de connexion, puis Mia ; noms invalides ignorés.
const r = agentEnv({ HOST_VAR: 'h', PATH: '/bin' }, { names: ['HOST_VAR', 'SHELL_VAR', 'CROWDIN_TOKEN', 'bad-name'], shell: { SHELL_VAR: 's', HOST_VAR: 'autre' }, mia: { CROWDIN_TOKEN: 'm', HOST_VAR: 'mia', SHELL_VAR: 'mia' } });
assert.deepEqual([r.env.HOST_VAR, r.env.SHELL_VAR, r.env.CROWDIN_TOKEN], ['h', 's', 'm']);
assert.deepEqual([r.fromShell, r.fromMia], [['SHELL_VAR'], ['CROWDIN_TOKEN']]);
assert.ok(!('bad-name' in r.env));
// Sortie du shell : ce que les fichiers de démarrage écrivent avant le repère est ignoré.
assert.deepEqual(parseShellEnv('Bienvenue !\n__MIA_ENV__{"A":"1"}'), { A: '1' });
assert.deepEqual(parseShellEnv('rien'), {});
assert.deepEqual(shellEnvCommand('/bin/zsh', "/opt/node's/node").args[0], '-ilc');
// Empreinte du contenu (catalogue) : les variables comptent, un skill sans variables garde son ancienne empreinte.
const { canonical } = await import('../../lib/catalogdata.js');
assert.equal(canonical('skill', old), JSON.stringify(['skill', 'Standup', '', 'Point du matin.', '']));
assert.notEqual(canonical('skill', s), canonical('skill', { ...s, env: [] }));
// Skill renommé : les anciens identifiants voyagent dans le SKILL.md du catalogue.
const renamed = toFiles('skill', s, { renamedFrom: ['crowdin-old'] });
assert.ok(renamed[0].content.includes('mia-renamed-from: "crowdin-old"'));
assert.deepEqual(fromFiles('skill', 'crowdin', renamed).meta.renamedFrom, ['crowdin-old']);
console.log('skill-env : ok');
