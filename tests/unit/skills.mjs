// Skills « Mes réunions » et « Archiver » : proposés seulement avec Confluence ou Notion connecté ;
// périmètre CQL tiré des réglages Confluence, page Notion, et prompt complété.
import assert from 'node:assert';

globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
const { meetingsScope, skillPrompt, skillAvailable, BUILTIN_SKILLS } = await import('../../lib/skills.js');

assert.strictEqual(meetingsScope({ meetings: 'https://wiki.exemple.test/wiki/spaces/EQ/pages/123456/Comptes+rendus' }), 'ancestor = 123456');
assert.strictEqual(meetingsScope({ meetings: 'https://wiki.exemple.test/pages/viewpage.action?pageId=987' }), 'ancestor = 987');
assert.strictEqual(meetingsScope({ meetings: 'https://wiki.exemple.test/wiki/spaces/EQ/overview' }), 'space = "EQ"');
assert.strictEqual(meetingsScope({ meetings: 'EQ', meetingsLabel: 'compte-rendu' }), 'space = "EQ" AND label = "compte-rendu"');
assert.strictEqual(meetingsScope({ meetingsLabel: 'cr' }), 'label = "cr"');
assert.strictEqual(meetingsScope({}), '');
assert.strictEqual(meetingsScope(undefined), '');

const skill = BUILTIN_SKILLS.find((s) => s.id === 'reunions');
assert.ok(skill, 'skill présent');
const wiki = (extra = {}) => ({ services: { confluence: { enabled: true, baseUrl: 'https://wiki.exemple.test', ...extra } } });
// Mode CLI : tous les connecteurs sont actifs, ceux présents dans la CLI (mcpSeen, posé par getSettings) font foi.
const cli = (names, extra = {}) => Object.defineProperty({ provider: 'copilot-cli', copilotCli: {}, ...extra }, 'mcpSeen', { value: names.map((name) => ({ name, status: 'connected' })) });
const notion = (page = '') => cli(['notion'], { publish: { notion: { page } } });
const scoped = skillPrompt(skill, wiki({ meetings: 'EQ', meetingsLabel: 'cr' }));
assert.ok(scoped.includes('type = page AND space = "EQ" AND label = "cr"') && !scoped.includes('{{') && !/connecteur Notion/.test(scoped), 'périmètre injecté, Confluence seul');
const open = skillPrompt(skill, wiki());
assert.ok(/compte rendu/.test(open) && /réglages/.test(open) && !open.includes('{{'), 'repli par mots-clés');
const n = skillPrompt(skill, notion('https://www.notion.so/Mes-reunions-abc'));
assert.ok(/connecteur Notion/.test(n) && n.includes('Mes-reunions-abc') && !/confluence_search/.test(n), 'Notion seul, sous sa page');
const both = skillPrompt(skill, cli(['atlassian', 'notion'], wiki({ meetings: 'EQ' })));
assert.ok(/confluence_search/.test(both) && /connecteur Notion/.test(both) && /les deux/.test(both), 'les deux services');
// Disponibles seulement avec un service de documents connecté.
for (const [label, settings, expected] of [
  ['aucun service', {}, false],
  ['Confluence renseigné mais désactivé', { services: { confluence: { baseUrl: 'https://wiki.exemple.test' } } }, false],
  ['Confluence activé', wiki(), true],
  ['connecteur Atlassian', cli(['atlassian']), true],
  ['connecteur Notion', notion(), true],
  ['connecteurs hors CLI', { provider: 'custom', copilotCli: {} }, false],
]) {
  assert.strictEqual(skillAvailable(skill, settings), expected, `/reunions : ${label}`);
}
assert.ok(skillAvailable(BUILTIN_SKILLS.find((s) => s.id === 'resumer'), {}), 'les autres skills restent proposés');
// Les autres skills sont inchangés.
const resumer = BUILTIN_SKILLS.find((s) => s.id === 'resumer');
assert.strictEqual(skillPrompt(resumer, {}), resumer.prompt);

// Création et modification d'un skill perso depuis le chat.
const { upsertCustomSkill } = await import('../../lib/skills.js');
let r = upsertCustomSkill([], { id: 'Stand Up', name: 'Standup', prompt: 'Prépare mon standup.' });
assert.deepStrictEqual([r.replaces, r.skill.id, r.list.length], [null, 'stand-up', 1]);
r = upsertCustomSkill(r.list, { id: 'stand-up', name: 'Standup', prompt: 'Version 2', context: 'history' });
assert.deepStrictEqual([r.replaces, r.list.length, r.skill.prompt, r.skill.context], ['custom', 1, 'Version 2', 'history']);
// Un skill intégré modifié : skill perso du même identifiant, qui en garde le comportement (to-do local).
r = upsertCustomSkill(r.list, { id: 'tache', prompt: 'Ajoute la tâche en priorité haute.' });
assert.deepStrictEqual([r.replaces, r.skill.local, r.skill.icon, r.skill.name, r.list.length], ['builtin', 'todo', '➕', 'Tâche', 2]);
assert.throws(() => upsertCustomSkill([], { id: 'vide', prompt: ' ' }));
// /todo : réunions enregistrées par recorded_meeting_actions, sans recherche de comptes rendus.
{
  const { BUILTIN_SKILLS: B, skillPrompt: sp, todoSources: ts } = await import('../../lib/skills.js');
  const todo = B.find((k) => k.id === 'todo');
  const withCf = sp(todo, { features: { services: true }, services: { confluence: { enabled: true, baseUrl: 'https://wiki.exemple.test', meetings: 'https://wiki.exemple.test/wiki/spaces/EQ/pages/123/CR' } } });
  assert.ok(/recorded_meeting_actions/.test(withCf) && !/recorded_meeting_transcript/.test(withCf) && !withCf.includes('ancestor = 123') && !withCf.includes('{{'), '/todo : réunions enregistrées, pas de comptes rendus');
  assert.ok(/ne réessaie pas/.test(withCf), '/todo : pas de nouvel essai après une expiration');
  assert.ok(!ts({ features: { services: true } }, { recorded: 2 }).some((x) => /Comptes rendus/.test(x)), 'sources sans comptes rendus');
}
// Import depuis le disque : SKILL.md dans son dossier, .md isolé, README ignoré dans un dossier, doublons écartés.
{
  const { skillsFromFiles } = await import('../../lib/skills.js');
  const found = skillsFromFiles([
    { path: 'mes-skills/retro/SKILL.md', text: '---\nname: Rétro\ndescription: Prépare la rétro\nmia-context: history\n---\nListe ce qui a marché.' },
    { path: 'mes-skills/retro/README.md', text: 'Descriptif, pas un skill' },
    { path: 'mes-skills/vide/SKILL.md', text: '---\nname: Vide\n---\n' },
    { path: 'mes-skills/Point Hebdo/SKILL.md', text: 'Fais le point de la semaine.' },
    { path: 'mes-skills/retro2/../retro/SKILL.md', text: 'doublon' },
  ]);
  assert.deepStrictEqual(found.map((s) => [s.id, s.name, s.context || '']), [['retro', 'Rétro', 'history'], ['point-hebdo', 'Point Hebdo', '']]);
  assert.strictEqual(found[0].prompt, 'Liste ce qui a marché.');
  const single = skillsFromFiles([{ path: 'standup.md', text: '---\ndescription: Point du matin\n---\nHier, aujourd’hui.' }]);
  assert.deepStrictEqual(single.map((s) => [s.id, s.description]), [['standup', 'Point du matin']]);
  assert.deepStrictEqual(skillsFromFiles([{ path: 'SKILL.md', text: '---\nname: Mon Skill\n---\nOK' }]).map((s) => s.id), ['mon-skill']);
}
console.log('skills : OK');
