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
  const { BUILTIN_SKILLS: B, skillPrompt: sp } = await import('../../lib/skills.js');
  const { todoSources: ts, todoSourceIds: ids, suggestedSources, siteUrl, readableSources, sourcesPatch } = await import('../../lib/todosources.js');
  const todo = B.find((k) => k.id === 'todo');
  const withCf = sp(todo, { features: { services: true }, services: { m365: { enabled: true }, confluence: { enabled: true, baseUrl: 'https://wiki.exemple.test', meetings: 'https://wiki.exemple.test/wiki/spaces/EQ/pages/123/CR' } } });
  assert.ok(/recorded_meeting_actions/.test(withCf) && !/recorded_meeting_transcript/.test(withCf) && !withCf.includes('ancestor = 123') && !withCf.includes('{{'), '/todo : réunions enregistrées, pas de comptes rendus');
  assert.ok(/ne réessaie pas/.test(withCf), '/todo : pas de nouvel essai après une expiration');
  assert.ok(!ts({ features: { services: true } }, { recorded: 2 }).some((x) => /Comptes rendus/.test(x)), 'sources sans comptes rendus');
  // Réglages d'avant le choix des sources : Teams et Outlook si la fonction « Outlook et Teams » est active.
  const ms = { m365: { enabled: true, session: false } };
  assert.deepStrictEqual(ids({ provider: 'custom', services: ms }), ['outlook', 'teams', 'recordings', 'chats']);
  assert.deepStrictEqual(ids({ provider: 'custom' }), ['recordings', 'chats']);
  // Un seul interrupteur : choisir une source Microsoft l'active ; ni choisie ni vue dans ce profil, la question le coupe.
  const pick = (x) => ({ ids: x, sites: [] });
  assert.deepStrictEqual(sourcesPatch({}, pick(['outlook'])).services, { m365: { enabled: true } });
  assert.deepStrictEqual(sourcesPatch({ services: ms }, pick(['gmail']), new Set(['gmail'])).services, { m365: { enabled: false } });
  assert.strictEqual(sourcesPatch({ services: ms }, pick(['gmail']), new Set(['outlook'])).services, undefined, 'vue dans ce profil : laissée');
  assert.strictEqual(sourcesPatch({ services: ms }, pick(['gmail'])).services, undefined, 'réglages : laissée');
  // Profil perso : ses sources, et aucune mention des outils du travail, même version du skill modifiée avant ce réglage.
  const home = { provider: 'custom', todoSources: { ids: ['gmail', 'gtasks', 'whatsapp', 'notion', 'chats'], sites: ['https://forum.exemple.test/a'] } };
  const p = sp(todo, home);
  assert.ok(/Gmail/.test(p) && /« gtasks »/.test(p) && /forum\.exemple\.test/.test(p) && !/Outlook|Teams|Jira|Confluence|\{\{/.test(p), 'profil perso : outils du travail absents');
  assert.ok(/Notion : choisi, mais ni service ni connecteur/.test(p), 'source choisie sans accès : signalée');
  assert.ok(/Ma version[\s\S]*Sources de ce profil[\s\S]*Gmail/.test(sp({ ...todo, prompt: 'Ma version' }, home)), 'skill modifié : sources ajoutées');
  assert.deepStrictEqual(readableSources(home), ['gmail', 'gtasks', 'whatsapp', 'https://forum.exemple.test/a']);
  // Cochées d'avance : outils vus, services activés ; jamais les messages privés.
  assert.deepStrictEqual(suggestedSources({ services: { jira: { enabled: true } } }, new Set(['gmail', 'whatsapp', 'claude'])), ['jira', 'gmail', 'recordings', 'chats']);
  assert.deepStrictEqual([siteUrl('trello.com/b/1'), siteUrl('http://x.fr'), siteUrl('javascript:alert(1)'), siteUrl('mot')], ['https://trello.com/b/1', '', '', '']);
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
