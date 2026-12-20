// Catalogues partagés (lib/catalogdata.js) : adresses de pull request GitHub / GitLab, format des éléments,
// versions, état d'une copie installée, changelog, repérage des données personnelles, fichier .mia, fusion.
import assert from 'node:assert';
import { webBase, forgeOf, prUrl, catalogSlug, toFiles, fromFiles, canonical, compareVersions, nextVersion, changeKind,
  requiresOk, versionLabel, itemState, genericMessage, commitNotes, shareMessage, privacyFindings, exportFile, parseFile,
  planMerge, unfence, isExtraFile, itemWebUrl } from '../../lib/catalogdata.js';

// Forge et adresses.
assert.strictEqual(webBase('git@github.com:equipe/skills.git'), 'https://github.com/equipe/skills');
assert.strictEqual(webBase('ssh://git@gitlab.exemple.test:2222/pm/catalogue.git'), 'https://gitlab.exemple.test/pm/catalogue');
assert.strictEqual(webBase('https://jean@gitlab.com/groupe/sous/projet.git'), 'https://gitlab.com/groupe/sous/projet');
assert.strictEqual(webBase('/tmp/depot.git'), '');
assert.strictEqual(forgeOf({ url: 'https://github.entreprise.test/a/b' }), 'github');
assert.strictEqual(forgeOf({ url: 'git@gitlab.entreprise.test:a/b.git' }), 'gitlab');
assert.strictEqual(forgeOf({ url: 'https://git.perso.test/a/b', forge: 'gitlab' }), 'gitlab', 'forge choisie');
assert.strictEqual(forgeOf({ url: 'https://git.perso.test/a/b' }), '');
const gh = new URL(prUrl({ url: 'git@github.com:potes/mia.git' }, { base: 'main', branch: 'mia/skill-x-1', title: 'Ajout', body: 'Version 1.0.0.' }));
assert.strictEqual(gh.pathname, '/potes/mia/compare/main...mia/skill-x-1');
assert.strictEqual(gh.searchParams.get('quick_pull'), '1');
assert.strictEqual(gh.searchParams.get('title'), 'Ajout');
const gl = new URL(prUrl({ url: 'https://gitlab.com/equipe/cat.git' }, { base: 'main', branch: 'mia/page-y-1', title: 'T' }));
assert.strictEqual(gl.pathname, '/equipe/cat/-/merge_requests/new');
assert.strictEqual(gl.searchParams.get('merge_request[source_branch]'), 'mia/page-y-1');
assert.strictEqual(gl.searchParams.get('merge_request[target_branch]'), 'main');
assert.strictEqual(prUrl({ url: 'https://git.perso.test/a/b' }, { base: 'main', branch: 'x' }), '', 'forge inconnue');
assert.strictEqual(catalogSlug('Équipe Produit !'), 'equipe-produit');
// Lien vers l'élément sur la forge.
assert.strictEqual(itemWebUrl({ url: 'git@github.com:equipe/catalogue.git' }, 'main', 'skills/standup'), 'https://github.com/equipe/catalogue/tree/main/skills/standup');
assert.strictEqual(itemWebUrl({ url: 'https://gitlab.exemple.test/pm/cat.git', forge: 'gitlab' }, 'master', 'pages/menu du jour'), 'https://gitlab.exemple.test/pm/cat/-/tree/master/pages/menu%20du%20jour');
assert.strictEqual(itemWebUrl({ url: '/tmp/depot.git' }, 'main', 'skills/x'), '', 'dépôt local : pas de lien');

// Format : aller-retour skill, page, app.
const skill = { id: 'standup', name: 'Standup', description: 'Point du matin', prompt: 'Résume en 3 puces.', context: 'tabs' };
const sf = toFiles('skill', skill, { version: '1.2.0', roles: 'PM, Team lead', tags: 'réunions, #Jira, Réunions', requires: '2.1', forkedFrom: 'equipe/standup@1.1.0' });
assert.deepStrictEqual(sf.map((f) => f.path), ['SKILL.md']);
assert.ok(sf[0].content.includes('mia-version: "1.2.0"') && sf[0].content.includes('mia-roles: "PM, Team lead"') && sf[0].content.includes('mia-tags: "réunions, Jira"'), 'tags : # retiré, doublon fusionné');
const back = fromFiles('skill', 'standup', sf);
assert.deepStrictEqual(back.data, skill);
assert.deepStrictEqual(back.meta, { version: '1.2.0', roles: ['PM', 'Team lead'], tags: ['réunions', 'Jira'], requires: '2.1', forkedFrom: 'equipe/standup@1.1.0' });
const page = { title: 'Comparatif', summary: 'Trois offres', html: '<h1>x</h1>', external: true };
const pb = fromFiles('page', 'comparatif', toFiles('page', page, { recipe: 'Compare les offres', roles: ['PM'], tags: ['achats'] }));
assert.deepStrictEqual(pb.meta.tags, ['achats']);
assert.deepStrictEqual(fromFiles('page', 'x', toFiles('page', page, {})).meta.tags, [], 'sans tag : liste vide');
// Descriptif et captures : fichiers à part, hors du contenu (empreinte inchangée).
const withExtras = toFiles('page', page, { readme: '# Comparatif\n\nÀ quoi il sert.', shots: [{ path: 'screenshots/a.webp', base64: 'AAA' }, { path: '../x.png', base64: 'AAA' }] });
assert.deepStrictEqual(withExtras.map((f) => f.path), ['page.json', 'page.html', 'README.md', 'screenshots/a.webp'], 'capture hors du dossier écartée');
const reread = fromFiles('page', 'comparatif', withExtras.map((f) => (f.base64 ? { path: f.path, content: null } : f)));
assert.strictEqual(reread.meta.readme, '# Comparatif\n\nÀ quoi il sert.');
assert.strictEqual(canonical('page', reread.data), canonical('page', page), 'descriptif hors de l’empreinte');
assert.ok(isExtraFile('README.md') && isExtraFile('screenshots/a.png') && !isExtraFile('index.html'));
assert.deepStrictEqual(pb.data, page);
assert.strictEqual(pb.meta.recipe, 'Compare les offres');
const app = { id: 'suivi', name: 'Suivi', description: 'd', start: ['node', 'server.mjs'], url: 'http://localhost:4800', files: [{ path: 'server.mjs', content: 'x' }, { path: 'logo.png', content: null }] };
const af = toFiles('app', app, { version: '0.1.0' });
assert.ok(!af[0].content.includes('localhost'), "jamais l'adresse locale");
assert.deepStrictEqual(af.map((f) => f.path), ['app.json', 'server.mjs'], 'fichiers binaires non lus : non partagés');
assert.deepStrictEqual(fromFiles('app', 'suivi', af).data.start, ['node', 'server.mjs']);
// App : son README local (plus détaillé que celui du catalogue) ne la rend pas différente de la version fusionnée.
const appLocal = { ...app, files: [{ path: 'server.mjs', content: 'x' }, { path: 'README.md', content: '# Long descriptif local' }] };
const appMerged = fromFiles('app', 'suivi', [...toFiles('app', app, { readme: 'Court' })]).data;
assert.strictEqual(canonical('app', appLocal), canonical('app', appMerged), 'README de l’app hors de l’empreinte');
assert.notStrictEqual(canonical('app', appLocal, { extras: true }), canonical('app', appLocal), 'ancien calcul (empreintes enregistrées) disponible');
assert.strictEqual(canonical('skill', skill), canonical('skill', back.data), 'empreinte stable');
assert.notStrictEqual(canonical('skill', skill), canonical('skill', { ...skill, prompt: 'autre' }));
assert.throws(() => fromFiles('skill', 'x', []), /SKILL\.md/);

// Versions.
assert.ok(compareVersions('1.10.0', '1.9.3') > 0 && compareVersions('2.0', '2.0.0') === 0);
assert.strictEqual(nextVersion('1.2.3'), '1.2.4');
assert.strictEqual(nextVersion('1.2.3', 'major'), '2.0.0');
assert.strictEqual(nextVersion(''), '', 'version facultative : rien proposé si absente');
assert.strictEqual(changeKind('app', { start: ['node', 'a'] }, { start: ['node', 'b'] }), 'major');
assert.strictEqual(changeKind('skill', { name: 'a', context: '' }, { name: 'a', context: 'tabs' }), 'minor');
assert.ok(requiresOk('2.1', '2.1.0.3') && !requiresOk('2.2', '2.1.0.9') && requiresOk('', '1.0'));
assert.strictEqual(versionLabel({ version: '1.3.0' }), '1.3.0');
assert.strictEqual(versionLabel({ date: '2026-12-19T10:00:00Z' }), 'version du 19/12', 'sans numéro : la date');

// État d'une copie installée.
const src = { catalog: 'equipe', item: 'standup', type: 'skill', tree: 't1', commit: 'c1', hash: 'h1' };
assert.strictEqual(itemState(null, null, 'h'), 'local');
assert.strictEqual(itemState(src, { tree: 't1' }, 'h1'), 'uptodate');
assert.strictEqual(itemState(src, { tree: 't2' }, 'h1'), 'update', 'nouvelle version, même sans numéro');
assert.strictEqual(itemState(src, { tree: 't1' }, 'h9'), 'modified');
assert.strictEqual(itemState(src, { tree: 't2' }, 'h9'), 'conflict');
assert.strictEqual(itemState(src, { tree: 't2' }, 'h9', 'h9'), 'same', 'pull request fusionnée : même contenu');
assert.strictEqual(itemState({ ...src, pinned: true }, { tree: 't2' }, 'h1'), 'pinned');
assert.strictEqual(itemState({ ...src, ignore: 't2' }, { tree: 't2' }, 'h9'), 'modified', '« garder la mienne » écarte cette version');
assert.strictEqual(itemState({ ...src, ignore: 't2' }, { tree: 't3' }, 'h9'), 'conflict', 'mais pas la suivante');
assert.strictEqual(itemState(src, null, 'h1'), 'orphan');
assert.strictEqual(itemState({ ...src, pending: true, tree: '' }, null, 'h1'), 'pending');

// Changelog.
assert.ok(genericMessage('Update SKILL.md') && genericMessage('Merge pull request #3 from x') && genericMessage('fix'));
assert.ok(!genericMessage('Standup : ajoute les tickets bloqués'));
assert.deepStrictEqual(commitNotes('Ajoute les tickets bloqués\n\n- Trie par priorité\n* Lien Jira\nVersion 1.3.0.'), ['Ajoute les tickets bloqués', 'Trie par priorité', 'Lien Jira']);
assert.strictEqual(shareMessage('skill', 'Standup', { isNew: true }).split('\n')[0], 'Ajout du skill « Standup »');
assert.strictEqual(shareMessage('app', 'Suivi').split('\n')[0], "Mise à jour de l'app « Suivi »");
assert.ok(shareMessage('page', 'Menu', { changes: 'Ajoute le dessert', version: '1.1.0' }).startsWith('Ajoute le dessert\n\nVersion 1.1.0.'));

// Données personnelles.
const found = privacyFindings('Contact : jean.dupont@entreprise.test, 06 12 34 56 78, https://wiki.interne.test/x, https://github.com/a, jeton ghp_abcdefghijklmnopqrstuvwxyz0123');
assert.strictEqual(found[0].level, 'danger', 'jeton bloquant');
assert.ok(found.some((f) => f.text.includes('jean.dupont@entreprise.test')));
assert.ok(found.some((f) => f.text.includes('06 12 34 56 78')));
assert.ok(found.some((f) => f.text.includes('wiki.interne.test') && !f.text.includes('github.com')));
assert.deepStrictEqual(privacyFindings('Résume la page en 3 puces.'), []);

// Fichier .mia.
const f = parseFile(exportFile('skill', 'standup', sf));
assert.strictEqual(f.type, 'skill');
assert.deepStrictEqual(fromFiles(f.type, f.id, f.files).data, skill);
assert.throws(() => parseFile('{"format":"autre"}'), /pas un partage/);
assert.throws(() => parseFile(exportFile('skill', '../x', sf)), /pas un partage/);

// Fusion : un seul côté modifié → repris ; les deux → au modèle.
const plan = planMerge({ a: { base: '1', mine: '1', theirs: '2' }, b: { base: '1', mine: '3', theirs: '1' }, c: { base: '1', mine: '4', theirs: '5' }, d: { base: null, mine: null, theirs: 'n' } });
assert.deepStrictEqual(plan.take, { a: '2', b: '3', d: 'n' });
assert.deepStrictEqual(plan.conflicts, ['c']);
assert.strictEqual(unfence('```markdown\nTexte\n```'), 'Texte');
console.log('catalog : OK');
